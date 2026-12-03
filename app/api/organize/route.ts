import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import {
  organizeMemory,
  getOrganizationStatus,
  retryOrganization,
} from "../../../lib/organization";
import type { AnalysisResult } from "../../../lib/ai-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

async function getSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll() {
          // Cookie refresh handled by middleware; ignore here.
        },
      },
    }
  );
}

async function getAuthenticatedUser(supabase: Awaited<ReturnType<typeof getSupabase>>) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { user: null, error: "Please sign in to organize your memories." };
  }
  return { user, error: null };
}

function validateBody(body: unknown): {
  memoryId: string | null;
  analysis: AnalysisResult | null;
  error: string | null;
} {
  if (!body || typeof body !== "object") {
    return { memoryId: null, analysis: null, error: "Invalid request body." };
  }

  const b = body as Record<string, unknown>;
  const memoryId =
    typeof b.memoryId === "string" && b.memoryId.trim()
      ? b.memoryId.trim()
      : null;

  if (!memoryId) {
    return { memoryId: null, analysis: null, error: "memoryId is required." };
  }

  const analysis = b.analysis as AnalysisResult | undefined;
  if (!analysis || typeof analysis !== "object") {
    return { memoryId, analysis: null, error: "analysis is required." };
  }

  return { memoryId, analysis, error: null };
}

export async function POST(request: Request) {
  try {
    const supabase = await getSupabase();

    const auth = await getAuthenticatedUser(supabase);
    if (!auth.user) {
      return jsonError(auth.error!, 401);
    }

    const body = await request.json().catch(() => null);
    const { memoryId, analysis, error: bodyError } = validateBody(body);

    if (bodyError) {
      return jsonError(bodyError, 400);
    }

    const userId = auth.user.id;

    // Verify memory ownership before organizing.
    const { data: memory, error: memoryError } = await supabase
      .from("memories")
      .select("id, user_id")
      .eq("id", memoryId)
      .eq("user_id", userId)
      .maybeSingle();

    if (memoryError || !memory) {
      return jsonError("Memory not found or access denied.", 404);
    }

    // Check existing organization status (idempotency: skip if already completed).
    const existingStatus = await getOrganizationStatus(userId, memoryId!);
    if (existingStatus?.status === "completed") {
      return NextResponse.json({
        ok: true,
        memoryId,
        skipped: "already_organized",
        created: [],
        errors: [],
      });
    }

    const timeZone = "Asia/Kolkata";

    const result = await organizeMemory(
      userId,
      memoryId!,
      analysis!,
      timeZone,
    );

    return NextResponse.json({
      ok: true,
      memoryId,
      created: result.created,
      errors: result.errors,
      skipped: result.skipped,
    });
  } catch (error) {
    console.error("[organize API] unexpected error:", error);
    return jsonError(
      "Organization failed. Please try again.",
      500,
    );
  }
}

export async function GET(request: Request) {
  try {
    const supabase = await getSupabase();

    const auth = await getAuthenticatedUser(supabase);
    if (!auth.user) {
      return jsonError(auth.error!, 401);
    }

    const url = new URL(request.url);
    const memoryId = url.searchParams.get("memoryId");
    if (!memoryId) {
      return jsonError("memoryId is required.", 400);
    }

    const status = await getOrganizationStatus(auth.user.id, memoryId);
    return NextResponse.json({ ok: true, memoryId, status });
  } catch (error) {
    console.error("[organize GET] error:", error);
    return jsonError("Could not fetch organization status.", 500);
  }
}

export async function PATCH(request: Request) {
  try {
    const supabase = await getSupabase();

    const auth = await getAuthenticatedUser(supabase);
    if (!auth.user) {
      return jsonError(auth.error!, 401);
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonError("Invalid request body.", 400);
    }

    const b = body as Record<string, unknown>;
    const memoryId =
      typeof b.memoryId === "string" && b.memoryId.trim()
        ? b.memoryId.trim()
        : null;

    if (!memoryId) {
      return jsonError("memoryId is required.", 400);
    }

    // Verify memory ownership.
    const { data: memory, error: memoryError } = await supabase
      .from("memories")
      .select("id, user_id")
      .eq("id", memoryId)
      .eq("user_id", auth.user.id)
      .maybeSingle();

    if (memoryError || !memory) {
      return jsonError("Memory not found or access denied.", 404);
    }

    const analysis = b.analysis as AnalysisResult | undefined;
    const timeZone = "Asia/Kolkata";

    const result = await retryOrganization(
      auth.user.id,
      memoryId,
      analysis ?? ({} as AnalysisResult),
      timeZone,
    );

    return NextResponse.json({
      ok: true,
      memoryId,
      created: result.created,
      errors: result.errors,
      skipped: result.skipped,
    });
  } catch (error) {
    console.error("[organize PATCH] error:", error);
    return jsonError("Retry failed. Please try again.", 500);
  }
}
