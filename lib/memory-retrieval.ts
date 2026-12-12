import type { SupabaseClient } from "@supabase/supabase-js";

export type RetrievedMemory = {
  id: string;
  title: string;
  summary: string | null;
  content: string | null;
  category: string | null;
  created_at: string;
};

export type MemoryCitation = {
  id: string;
  title: string;
  url: string;
};

const MAX_CONTEXT_CHARS = 8000;
const MAX_MEMORY_CONTENT_CHARS = 2000;
const DEFAULT_LIMIT = 5;

export async function retrieveRelevantMemories(
  supabase: SupabaseClient,
  query: string,
  limit: number = DEFAULT_LIMIT
): Promise<RetrievedMemory[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const clampedLimit = Math.max(1, Math.min(20, limit));

  try {
    // No user-id parameter: the RPC derives the owner from auth.uid()
    // (the authenticated session behind this server client), so a caller
    // can never name another user.
    const { data, error } = await supabase.rpc("search_user_memories", {
      p_query: trimmed,
      p_limit: clampedLimit,
    });

    if (error) {
      console.error("Memory retrieval RPC error:", error.message);
      return [];
    }

    return (data as RetrievedMemory[]) || [];
  } catch (err) {
    console.error("Memory retrieval failed:", err instanceof Error ? err.message : String(err));
    return [];
  }
}

export function buildMemoryContext(memories: RetrievedMemory[]): { contextText: string; citations: MemoryCitation[] } {
  if (!memories.length) return { contextText: "", citations: [] };

  const citations: MemoryCitation[] = memories.map((m) => ({
    id: m.id,
    title: m.title,
    url: `/memories/${m.id}`,
  }));

  const parts = memories.map((m, index) => {
    const citationMarker = `[^${index + 1}]`;
    const title = m.title;
    const summary = m.summary ? ` — ${m.summary}` : "";
    const content = m.content ? ` ${m.content.slice(0, MAX_MEMORY_CONTENT_CHARS)}` : "";
    return `${citationMarker} ${title}${summary}${content}`;
  });

  const contextText = parts.join("\n\n").slice(0, MAX_CONTEXT_CHARS);
  return { contextText, citations };
}

export function stripCitationMarkers(text: string): string {
  return text.replace(/\[\^\d+\]/g, "").trim();
}

export function validateCitationIds(citations: MemoryCitation[], allowedIds: string[]): MemoryCitation[] {
  const allowedSet = new Set(allowedIds);
  return citations.filter((c) => allowedSet.has(c.id));
}