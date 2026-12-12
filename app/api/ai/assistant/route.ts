import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "../../../../lib/supabase/server";
import { retrieveRelevantMemories, buildMemoryContext, stripCitationMarkers, validateCitationIds } from "../../../../lib/memory-retrieval";

export const runtime = "nodejs";
export const maxDuration = 45;

type ChatMessage = { role: "user" | "assistant"; content: string };
type MemoryCitation = { id: string; title: string; url: string };

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return errorResponse("Supabase is not configured.", 503);
    }

    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return errorResponse("Please log in to use TraceMind AI.", 401);

    const body = await request.json().catch(() => null);
    const message = typeof body?.message === "string" ? body.message.trim().slice(0, 6000) : "";
    const requestedConversationId = typeof body?.conversationId === "string" ? body.conversationId : null;
    if (!message) return errorResponse("Enter a message to continue.", 400);
    if (requestedConversationId && !/^[0-9a-f-]{36}$/i.test(requestedConversationId)) {
      return errorResponse("That conversation could not be found.", 400);
    }

    let conversationId = requestedConversationId;
    let history: ChatMessage[] = [];

    if (conversationId) {
      const { data: conversation, error } = await supabase
        .from("assistant_conversations")
        .select("id")
        .eq("id", conversationId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (error || !conversation) return errorResponse("That conversation could not be found.", 404);

      const { data: previousMessages, error: historyError } = await supabase
        .from("assistant_messages")
        .select("role, content, references")
        .eq("conversation_id", conversationId)
        .eq("user_id", user.id)
        .in("role", ["user", "assistant"])
        .order("created_at", { ascending: false })
        .limit(20);

      if (historyError) return errorResponse("Could not load this conversation.", 500);
      history = (previousMessages || [])
        .reverse()
        .map((item) => ({ role: item.role as ChatMessage["role"], content: item.content }));
    }

    const now = new Date().toISOString();
    const [memoriesResult, remindersResult, eventsResult, tasksResult, opportunitiesResult, achievementsResult] = await Promise.all([
      supabase.from("memories").select("title,summary,content,category,deadline,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(8),
      supabase.from("reminders").select("title,reminder_at,completed,reminder_kind").eq("user_id", user.id).eq("completed", false).gte("reminder_at", now).order("reminder_at").limit(8),
      supabase.from("calendar_events").select("title,description,starts_at,ends_at,category,all_day").eq("user_id", user.id).gte("starts_at", now).order("starts_at").limit(8),
      supabase.from("action_items").select("title,description,status,priority,due_at,category").eq("user_id", user.id).neq("status", "Completed").order("due_at", { ascending: true, nullsFirst: false }).limit(8),
      supabase.from("opportunities").select("title,organization,description,category,status,priority,deadline,personal_notes").eq("user_id", user.id).order("deadline", { ascending: true, nullsFirst: false }).limit(6),
      supabase.from("achievements").select("title,description,organization,achieved_at,category").eq("user_id", user.id).order("achieved_at", { ascending: false }).limit(6),
    ]);

    const relevantMemories = await retrieveRelevantMemories(supabase, message);
    const { contextText: memoryContextText, citations: memoryCitations } = buildMemoryContext(relevantMemories);

    const context = {
      relevant_memories: relevantMemories,
      recent_memories: memoriesResult.data || [],
      upcoming_reminders: remindersResult.data || [],
      upcoming_calendar_events: eventsResult.data || [],
      open_action_items: tasksResult.data || [],
      opportunities: opportunitiesResult.data || [],
      recent_achievements: achievementsResult.data || [],
    };

    const contextText = JSON.stringify(context, (_key, value) =>
      typeof value === "string" ? value.slice(0, 700) : value
    ).slice(0, 14_000);

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return errorResponse("AI is not configured. Add OPENROUTER_API_KEY to the server environment.", 503);
    }

    const citationInstruction = memoryCitations.length > 0
      ? `\n\nRelevant memories (numbered for citation):\n${memoryContextText}\n\nWhen you use information from the relevant memories above, cite them using the marker [^N] where N is the memory number (1-${memoryCitations.length}). Only cite memories you actually reference.`
      : "";

    const messages = [
      {
        role: "system" as const,
        content: `You are TraceMind AI, a thoughtful assistant for organizing ideas and answering questions. Be clear, useful, and concise. The following private TraceMind data belongs only to the authenticated user. Use it when relevant, distinguish facts from suggestions, and say when the requested information is not present.${citationInstruction}\n\nUser's TraceMind context (JSON):\n${contextText}`,
      },
      ...history.map((item) => ({
        role: item.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: item.content,
      })),
      { role: "user" as const, content: message },
    ];

    const freeModels = ["openrouter/free"];

    let assistantReply = "";
    let lastStatus = 502;
    let lastMessage = "";
    let lastModel = "";

    for (const model of freeModels) {
      for (let attempt = 0; attempt < 2 && !assistantReply; attempt++) {
        lastModel = model;
        try {
          const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
              "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://tracemind.app",
              "X-OpenRouter-Title": "TraceMind",
              "X-Title": "TraceMind",
            },
            body: JSON.stringify({
              model,
              messages,
              temperature: 0.55,
              max_tokens: 1500,
              reasoning: { effort: "none" },
            }),
            signal: AbortSignal.timeout(25_000),
          });

          lastStatus = response.status;
          const payload = await response.json().catch(() => null);

          if (response.ok) {
            const choice = payload?.choices?.[0];
            const messageObj = choice?.message;
            const rawContent = messageObj?.content;
            const finishReason = choice?.finish_reason ?? "unknown";
            let extracted = "";
            if (typeof rawContent === "string") extracted = rawContent;
            else if (Array.isArray(rawContent)) {
              extracted = rawContent.map((b: any) => (typeof b?.text === "string" ? b.text : typeof b === "string" ? b : "")).join("");
            } else if (typeof choice?.text === "string") extracted = choice.text;
            assistantReply = extracted.trim();
            console.error("TraceMind assistant OpenRouter response:", "provider=openrouter", "model=" + (payload?.model || model), "status=" + lastStatus, "finish_reason=" + finishReason, "content_type=" + typeof rawContent, "content_length=" + extracted.length);
            if (assistantReply) break;
            lastMessage = `empty response (finish_reason=${finishReason})`;
            continue;
          } else {
            lastMessage = typeof payload?.error?.message === "string" ? payload.error.message : "provider error";
            break;
          }
        } catch (error) {
          lastStatus = 503;
          lastMessage = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "connection";
          continue;
        }
      }
      if (assistantReply) break;
    }

    if (!assistantReply) {
      const status = lastStatus === 429 ? 429 : [401, 403, 503].includes(lastStatus) ? 503 : 502;
      const messageForUser = lastStatus === 429
        ? "The AI service is busy. Please try again shortly."
        : [401, 403].includes(lastStatus)
          ? "TraceMind AI is not authorized. Check the server-side OpenRouter API key."
          : lastStatus === 503
            ? "TraceMind AI could not connect to the AI service. Please try again."
            : "TraceMind AI could not generate a reply. Please try again.";
      console.error("TraceMind assistant response failed:", "provider=openrouter", "model=openrouter/free", "status=" + lastStatus, "reason=" + lastMessage);
      return NextResponse.json({ error: messageForUser, conversationId }, { status });
    }

    const cleanReply = stripCitationMarkers(assistantReply);
    const allowedIds = relevantMemories.map((m) => m.id);
    const validatedCitations = validateCitationIds(memoryCitations, allowedIds);

    let createdConversation = false;
    if (!conversationId) {
      const title = message.length > 72 ? `${message.slice(0, 69)}…` : message;
      const { data: conversation, error } = await supabase
        .from("assistant_conversations")
        .insert({ user_id: user.id, title })
        .select("id")
        .single();
      if (error || !conversation) {
        console.error("TraceMind assistant: failed to create conversation:", {
          code: error?.code,
          message: error?.message,
          details: error?.details,
          hint: error?.hint,
        });
        return errorResponse("The reply was generated, but the conversation could not be saved.", 500);
      }
      conversationId = conversation.id;
      createdConversation = true;
    }

    const { data: insertedMessages, error: saveError } = await supabase
      .from("assistant_messages")
      .insert([
        { conversation_id: conversationId, user_id: user.id, role: "user", content: message, references: [] },
        { conversation_id: conversationId, user_id: user.id, role: "assistant", content: cleanReply, references: validatedCitations },
      ])
      .select("id, role");

    if (saveError) {
      console.error("TraceMind assistant: failed to save messages:", {
        code: saveError.code,
        message: saveError.message,
        details: saveError.details,
        hint: saveError.hint,
        conversationId,
        createdConversation,
      });
      if (createdConversation) {
        const { error: cleanupError } = await supabase
          .from("assistant_conversations")
          .delete()
          .eq("id", conversationId)
          .eq("user_id", user.id);
        if (cleanupError) {
          console.error("TraceMind assistant: failed to remove unsaved conversation:", {
            code: cleanupError.code,
            message: cleanupError.message,
            details: cleanupError.details,
            hint: cleanupError.hint,
            conversationId,
          });
        }
      }
      return errorResponse("The reply was generated, but the conversation could not be saved.", 500);
    }

    const assistantMessage = insertedMessages?.find((m) => m.role === "assistant");
    const assistantMessageId = assistantMessage?.id;

    const { error: updateError } = await supabase
      .from("assistant_conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("user_id", user.id);
    if (updateError) console.error("Could not update assistant conversation timestamp:", updateError.message);

    return NextResponse.json({
      conversationId,
      reply: cleanReply,
      references: validatedCitations,
      assistantMessageId,
    });
  } catch (error) {
    console.error("TraceMind assistant request failed:", error instanceof Error ? error.message : "Unknown error");
    return errorResponse("Could not send your message. Please try again.", 500);
  }
}