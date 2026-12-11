-- TraceMind memory search RPC for AI Assistant citations
-- Phase 1A-1: Keyword-based memory retrieval
-- Run this in Supabase SQL Editor after existing schema.

create or replace function public.search_user_memories(
  p_user_id uuid,
  p_query text,
  p_limit int default 5
)
returns setof public.memories
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_query text;
  v_limit int;
  v_tsquery text;
begin
  -- Handle empty or whitespace-only queries
  v_query := trim(coalesce(p_query, ''));
  if v_query = '' then
    return query select * from public.memories where false;
  end if;

  -- Clamp limit to reasonable bounds (1-20)
  v_limit := greatest(1, least(20, coalesce(p_limit, 5)));

  -- Build a safe tsquery from the user input
  -- plainto_tsquery handles quoting/escaping and treats input as plain text
  v_tsquery := plainto_tsquery('english', v_query);

  -- Search memories owned by the specified user
  return query
  select m.*
  from public.memories m
  where m.user_id = p_user_id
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

-- Grant execute to authenticated users
grant execute on function public.search_user_memories(uuid, text, int) to authenticated;

-- Optional: Create a GIN index for faster full-text search if not exists
create index if not exists memories_fts_idx on public.memories
using gin (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(content, ''))
);