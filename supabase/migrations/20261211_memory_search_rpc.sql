-- TraceMind memory search RPC for AI Assistant citations
-- Phase 1A-1: Keyword-based memory retrieval
-- Run this in Supabase SQL Editor after existing schema.
--
-- Security model:
-- - SECURITY INVOKER: executes with the caller's privileges, so the
--   memories RLS policy (auth.uid() = user_id) also applies.
-- - No user-id parameter: the owner is derived from auth.uid() (the
--   caller's JWT), so a caller cannot name another user.
-- - Explicit column list only (no m.*): returns exactly the fields the
--   Assistant needs; user_id, embedding, metadata, etc. are not exposed.
-- - EXECUTE is revoked from PUBLIC and anon, granted to authenticated.

-- Remove the earlier 3-argument SECURITY DEFINER draft if it was ever applied.
drop function if exists public.search_user_memories(uuid, text, int);

create or replace function public.search_user_memories(
  p_query text,
  p_limit int default 5
)
returns table (
  id uuid,
  title text,
  summary text,
  content text,
  category text,
  created_at timestamptz
)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
  v_query text;
  v_limit int;
  v_tsquery text;
begin
  -- Owner comes from the caller's JWT, never from a parameter.
  v_user_id := auth.uid();
  if v_user_id is null then
    return query
    select m.id, m.title, m.summary, m.content, m.category, m.created_at
    from public.memories as m
    where false;
  end if;

  -- Handle empty or whitespace-only queries
  v_query := trim(coalesce(p_query, ''));
  if v_query = '' then
    return query
    select m.id, m.title, m.summary, m.content, m.category, m.created_at
    from public.memories as m
    where false;
  end if;

  -- Clamp limit to reasonable bounds (1-20)
  v_limit := greatest(1, least(20, coalesce(p_limit, 5)));

  -- Build a safe tsquery from the user input
  -- plainto_tsquery handles quoting/escaping and treats input as plain text
  v_tsquery := plainto_tsquery('english', v_query);

  -- Search only the authenticated caller's own memories.
  -- SECURITY INVOKER means the memories RLS policy enforces the same
  -- user_id = auth.uid() restriction a second time at the table level.
  return query
  select m.id, m.title, m.summary, m.content, m.category, m.created_at
  from public.memories as m
  where m.user_id = v_user_id
    and (
      to_tsvector('english', coalesce(m.title, '') || ' ' || coalesce(m.summary, '') || ' ' || coalesce(m.content, '')) @@ v_tsquery
      or m.title ilike '%' || v_query || '%'
      or m.summary ilike '%' || v_query || '%'
      or m.content ilike '%' || v_query || '%'
    )
  order by
    -- Rank by tsvector relevance first, then by recency
    ts_rank_cd(
      to_tsvector('english', coalesce(m.title, '') || ' ' || coalesce(m.summary, '') || ' ' || coalesce(m.content, '')),
      v_tsquery
    ) desc,
    m.created_at desc
  limit v_limit;
end;
$$;

-- Least-privilege execution: authenticated callers only.
revoke all on function public.search_user_memories(text, int) from public;
revoke all on function public.search_user_memories(text, int) from anon;
grant execute on function public.search_user_memories(text, int) to authenticated;

-- Optional: Create a GIN index for faster full-text search if not exists
create index if not exists memories_fts_idx on public.memories
using gin (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(content, ''))
);
