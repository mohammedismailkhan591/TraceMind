-- TraceMind product upgrade
-- Additive migration: calendar, tasks, opportunities, achievements, and assistant history.

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid references public.memories(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  category text not null default 'Personal' check (category in ('Personal','Education','Career','Hackathons','Events','Deadlines')),
  all_day boolean not null default false,
  reminder_minutes integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.action_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid references public.memories(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text,
  status text not null default 'Pending' check (status in ('Pending','In Progress','Completed')),
  priority text not null default 'Medium' check (priority in ('High','Medium','Low')),
  category text not null default 'General',
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid references public.memories(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 180),
  organization text,
  description text,
  source_url text,
  category text not null default 'Events' check (category in ('Scholarships','Internships','Jobs','Hackathons','Competitions','Courses','Events')),
  status text not null default 'Interested' check (status in ('Interested','Planning to Apply','Applied','Accepted','Rejected','Expired')),
  priority text not null default 'Medium' check (priority in ('High','Medium','Low')),
  deadline timestamptz,
  personal_notes text,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_id uuid references public.memories(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 180),
  description text,
  organization text,
  achieved_at date not null,
  category text not null default 'Personal Milestone' check (category in ('Certificate','Course','Project','Hackathon','Award','Recognition','Personal Milestone')),
  attachment_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  "references" jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists theme text default 'system' check (theme in ('light','dark','system'));

create index if not exists calendar_events_user_starts_idx on public.calendar_events(user_id, starts_at);
create index if not exists action_items_user_status_idx on public.action_items(user_id, status);
create index if not exists action_items_user_due_idx on public.action_items(user_id, due_at);
create index if not exists opportunities_user_status_idx on public.opportunities(user_id, status);
create index if not exists opportunities_user_deadline_idx on public.opportunities(user_id, deadline);
create index if not exists achievements_user_date_idx on public.achievements(user_id, achieved_at desc);
create index if not exists assistant_conversations_user_updated_idx on public.assistant_conversations(user_id, updated_at desc);
create index if not exists assistant_messages_conversation_created_idx on public.assistant_messages(conversation_id, created_at);
create index if not exists calendar_events_memory_idx on public.calendar_events(memory_id);
create index if not exists action_items_memory_idx on public.action_items(memory_id);
create index if not exists opportunities_memory_idx on public.opportunities(memory_id);
create index if not exists achievements_memory_idx on public.achievements(memory_id);

alter table public.calendar_events enable row level security;
alter table public.action_items enable row level security;
alter table public.opportunities enable row level security;
alter table public.achievements enable row level security;
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

create policy "Users manage own calendar events" on public.calendar_events for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own action items" on public.action_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own opportunities" on public.opportunities for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own achievements" on public.achievements for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own conversations" on public.assistant_conversations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own assistant messages" on public.assistant_messages for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Follow-up ownership hardening and profile theme support.
-- These statements are additive and safe to rerun.

alter table public.profiles add column if not exists theme text;
update public.profiles set theme = 'system' where theme is null;
alter table public.profiles alter column theme set default 'system';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_theme_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_theme_check
      CHECK (theme IN ('light', 'dark', 'system'));
  END IF;
END;
$$;
create index if not exists calendar_events_memory_idx on public.calendar_events(memory_id);
create index if not exists action_items_memory_idx on public.action_items(memory_id);
create index if not exists opportunities_memory_idx on public.opportunities(memory_id);
create index if not exists achievements_memory_idx on public.achievements(memory_id);

-- Prevent direct inserts or updates from linking a record to another user's memory.
create or replace function public.tracemind_validate_memory_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
 IF NEW.memory_id IS NOT NULL THEN
  IF NOT EXISTS (
    SELECT 1
    FROM public.memories
    WHERE id = NEW.memory_id
      AND user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'memory_id must belong to the current user';
  END IF;
END IF;

drop trigger if exists validate_calendar_memory_owner on public.calendar_events;
create trigger validate_calendar_memory_owner before insert or update of memory_id, user_id on public.calendar_events
for each row execute function public.tracemind_validate_memory_owner();

drop trigger if exists validate_action_memory_owner on public.action_items;
create trigger validate_action_memory_owner before insert or update of memory_id, user_id on public.action_items
for each row execute function public.tracemind_validate_memory_owner();

drop trigger if exists validate_opportunity_memory_owner on public.opportunities;
create trigger validate_opportunity_memory_owner before insert or update of memory_id, user_id on public.opportunities
for each row execute function public.tracemind_validate_memory_owner();

drop trigger if exists validate_achievement_memory_owner on public.achievements;
create trigger validate_achievement_memory_owner before insert or update of memory_id, user_id on public.achievements
for each row execute function public.tracemind_validate_memory_owner();

-- Assistant messages must belong to both the authenticated user and their conversation.
drop policy if exists "Users manage own assistant messages" on public.assistant_messages;
create policy "Users manage own assistant messages"
on public.assistant_messages for all
using (
  auth.uid() = user_id
  and exists (
    select 1 from public.assistant_conversations c
    where c.id = assistant_messages.conversation_id
      and c.user_id = auth.uid()
  )
)
with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.assistant_conversations c
    where c.id = assistant_messages.conversation_id
      and c.user_id = auth.uid()
  )
);
