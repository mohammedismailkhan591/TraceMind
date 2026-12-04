import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import {
  allowedMimeTypes,
  buildAnalysisPrompt,
  DEFAULT_TIME_ZONE,
  getGeminiModelCandidates,
  isAudioMimeType,
  normalizeAnalysisResult,
  normalizeMimeType,
  normalizeTimeZone,
  validateMediaNotMisclassified,
} from "../../../../lib/ai-analysis";
import { callGeminiWithFallback } from "../../../../lib/gemini.js";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BASE64_LENGTH = 12_000_000;
const MAX_TEXT_LENGTH = 30_000;
const MAX_LINK_TEXT_LENGTH = 15_000;

function isDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // Block private, loopback, and link-local IPv4 ranges.
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  // Block IPv6 ULA / link-local ranges.
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }

  return false;
}

function extractReadableHtmlText(html: string): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");

  const titleMatch = withoutScripts.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch = withoutScripts.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i
  );

  const bodyText = withoutScripts
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const headerParts = [
    titleMatch?.[1]?.replace(/<[^>]+>/g, "").trim(),
    descMatch?.[1]?.trim(),
  ].filter(Boolean);

  return [...headerParts, bodyText]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_LINK_TEXT_LENGTH);
}

async function fetchPublicLinkContent(rawUrl: string): Promise<string> {
  if (!rawUrl) return "";

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return "";
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    isDisallowedHost(parsed.hostname)
  ) {
    return "";
  }

  try {
    const response = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "text/html, text/plain, application/xhtml+xml;q=0.9",
        "User-Agent": "TraceMindBot/1.0 (+https://tracemind.app)",
      },
      signal: AbortSignal.timeout(4000),
    });

    if (!response.ok) return "";

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (
      !contentType.includes("text/") &&
      !contentType.includes("application/xhtml")
    ) {
      return "";
    }

    const rawBody = (await response.text()).slice(0, 250_000);
    if (contentType.includes("text/plain")) {
      return rawBody.slice(0, MAX_LINK_TEXT_LENGTH).trim();
    }
    return extractReadableHtmlText(rawBody);
  } catch {
    return "";
  }
}

function jsonError(
  error: string,
  status: number
) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  try {
    // 1. Validate Supabase configuration.
    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL;

    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonError(
        "Supabase is not configured. Check your environment variables.",
        503
      );
    }

    // 2. Authenticate the user.
    const cookieStore = await cookies();

    const supabase = createServerClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },

          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(
                ({ name, value, options }) => {
                  cookieStore.set(name, value, options);
                }
              );
            } catch {
              // Cookie refresh may be handled by middleware.
            }
          },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonError(
        "Please log in to use TraceMind AI.",
        401
      );
    }

    // 3. Parse request data & load user's configured IANA timezone.
    const body = await request.json();
    const scanOnly = body.scanOnly === true;

    const { data: preferences } = await supabase
      .from("notification_preferences")
      .select("timezone")
      .eq("user_id", user.id)
      .maybeSingle();

    const requestedTimeZone =
      typeof body.timeZone === "string" ? body.timeZone : undefined;
    const userTimeZone = normalizeTimeZone(
      preferences?.timezone || requestedTimeZone || DEFAULT_TIME_ZONE
    );
    const referenceNow = new Date();

    const captureType =
      typeof body.captureType === "string"
        ? body.captureType
        : "text";

    let text =
      typeof body.text === "string"
        ? body.text.slice(0, MAX_TEXT_LENGTH)
        : "";

    const link =
      typeof body.link === "string"
        ? body.link.slice(0, 2000).trim()
        : "";

    const fileBase64 =
      typeof body.fileBase64 === "string"
        ? body.fileBase64
        : "";

    const mimeType = normalizeMimeType(
      typeof body.mimeType === "string"
        ? body.mimeType
        : ""
    );

    const isAudioInput =
      captureType === "voice" ||
      isAudioMimeType(mimeType);

    // 5. Validate uploaded content.
    if (
      fileBase64 &&
      !(
        allowedMimeTypes.has(mimeType) ||
        isAudioMimeType(mimeType)
      )
    ) {
      return jsonError(
        "Unsupported file type. Use an image, PDF, TXT, supported audio file, or a supported document.",
        415
      );
    }

    if (fileBase64.length > MAX_BASE64_LENGTH) {
      return jsonError(
        "The uploaded file is too large. Choose a smaller file.",
        413
      );
    }

    if (fileBase64) {
      const validation =
        validateMediaNotMisclassified(
          fileBase64,
          mimeType
        );

      if (!validation.valid) {
        return jsonError(
          validation.error || "Invalid uploaded file.",
          400
        );
      }
    }

    // 6. Extract plain text files.
    if (fileBase64 && mimeType === "text/plain") {
      try {
        const buffer = Buffer.from(
          fileBase64,
          "base64"
        );

        text = buffer
          .toString("utf8")
          .slice(0, MAX_TEXT_LENGTH);
      } catch {
        return jsonError(
          "Could not read the uploaded text file.",
          400
        );
      }
    }

    if (!text.trim() && !link && !fileBase64) {
      return jsonError(
        "Add text, a link, PDF, screenshot, document, or voice recording before analyzing.",
        400
      );
    }

    const linkContent =
      captureType === "link" && link
        ? await fetchPublicLinkContent(link)
        : "";

    const apiKey = process.env.GEMINI_API_KEY;

    // If Gemini is not configured, background deadline scan can still run deterministic date extraction on text/link content.
    if (!apiKey) {
      if (scanOnly && (text.trim() || linkContent.trim())) {
        return NextResponse.json(
          normalizeAnalysisResult(
            {
              title: "",
              summary: "",
              extractedText: text || linkContent,
              deadlineISO: null,
              deadlines: [],
            },
            {
              timeZone: userTimeZone,
              referenceNow,
              sourceTexts: [text, linkContent],
            }
          )
        );
      }

      return jsonError(
        "AI is not configured. Add GEMINI_API_KEY to your environment variables.",
        503
      );
    }

    // 7. Build the analysis prompt.
    const prompt = buildAnalysisPrompt({
      captureType,
      text,
      link,
      linkContent,
      fileBase64,
      mimeType,
      timeZone: userTimeZone,
      referenceNow,
    });

    const parts: Array<Record<string, unknown>> = [
      { text: prompt },
    ];

    // Plain text has already been extracted.
    // Other supported media can be supplied directly to Gemini.
    if (
      fileBase64 &&
      mimeType !== "text/plain"
    ) {
      parts.push({
        inline_data: {
          mime_type: mimeType,
          data: fileBase64,
        },
      });
    }

    // 8. Try the configured Gemini models with reliable, testable fallback.
    const models = getGeminiModelCandidates();

    const outcome = await callGeminiWithFallback({
      models,
      apiKey,
      parts,
      generationConfig: {
        responseMimeType: "application/json",
        temperature: isAudioInput ? 0.1 : 0.2,
      },
    });

    const buildDeterministicResult = () =>
      normalizeAnalysisResult(
        {
          title: "",
          summary: "",
          extractedText: text || linkContent,
          deadlineISO: null,
          deadlines: [],
        },
        {
          timeZone: userTimeZone,
          referenceNow,
          sourceTexts: [text, linkContent],
        }
      );

    // 9. Primary/secondary success: normalize the model payload.
    if (outcome.ok) {
      return NextResponse.json(
        normalizeAnalysisResult(outcome.payload, {
          timeZone: userTimeZone,
          referenceNow,
          sourceTexts: [text, linkContent],
        })
      );
    }

    // Safe server-side log: model + status + failure kind only. Never the key.
    console.error(
      "Gemini analysis failed:",
      outcome.attempts
        .map((attempt) => `${attempt.model}:${attempt.status}:${attempt.kind}`)
        .join(", ")
    );

    const hasDeterministicSource = Boolean(text.trim() || linkContent.trim());

    // 10. Deterministic extraction fallback tier: degrade gracefully instead of
    // losing the captured memory when a text/link source is available. Config
    // and payload-size errors cannot be recovered deterministically.
    const canDegrade =
      hasDeterministicSource &&
      outcome.kind !== "config" &&
      outcome.kind !== "too_large";

    if (canDegrade || (scanOnly && hasDeterministicSource)) {
      return NextResponse.json({
        ...buildDeterministicResult(),
        degraded: true,
        degradedReason: outcome.kind,
      });
    }

    // 11. Map the final failure kind to a safe client message and status.
    let clientMessage =
      "AI analysis is temporarily unavailable. Please try again.";
    let status = 502;

    if (outcome.kind === "config") {
      clientMessage = "AI configuration error. Check your Gemini API key.";
      status = 503;
    } else if (outcome.kind === "rate_limit") {
      clientMessage =
        "The AI service is busy or rate-limited. Please try again shortly.";
      status = 429;
    } else if (outcome.kind === "too_large") {
      clientMessage = "The uploaded content is too large for AI analysis.";
      status = 413;
    } else if (outcome.kind === "bad_request") {
      clientMessage =
        "The AI service could not process this file or request. Check the file format and try again.";
      status = 400;
    } else if (outcome.kind === "timeout") {
      clientMessage = "The AI provider request timed out. Please try again.";
      status = 504;
    } else if (outcome.kind === "invalid_json") {
      clientMessage = "AI returned an unreadable result. Please try again.";
      status = 502;
    } else if (outcome.kind === "model_unavailable") {
      clientMessage =
        "No AI model is currently available. Please try again shortly.";
      status = 503;
    }

    return jsonError(clientMessage, status);
  } catch (error) {
    console.error(
      "TraceMind AI analysis failed:",
      error instanceof Error
        ? error.message
        : "Unknown error"
    );

    return jsonError(
      "Could not analyze this item. Check your connection and try again.",
      500
    );
  }
}