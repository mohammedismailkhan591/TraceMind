-- TraceMind workspace organization migration
-- Safe to re-run: uses IF NOT EXISTS and IF NOT EXISTS guards.
-- Adds calendar_events, action_items, opportunities, achievements tables
-- plus organization status tracking and idempotency constraints.

-- 1. Workspace tables (additive to existing 20261129_tracemind_product_upgrade.sql)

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

-- 2. Indexes

create index if not exists calendar_events_user_starts_idx on public.calendar_events(user_id, starts_at);
create index if not exists calendar_events_memory_idx on public.calendar_events(memory_id);
create index if not exists action_items_user_status_idx on public.action_items(user_id, status);
create index if not exists action_items_user_due_idx on public.action_items(user_id, due_at);
create index if not exists action_items_memory_idx on public.action_items(memory_id);
create index if not exists opportunities_user_status_idx on public.opportunities(user_id, status);
create index if not exists opportunities_user_deadline_idx on public.opportunities(user_id, deadline);
create index if not exists opportunities_memory_idx on public.opportunities(memory_id);
create index if not exists achievements_user_date_idx on public.achievements(user_id, achieved_at desc);
create index if not exists achievements_memory_idx on public.achievements(memory_id);

-- 3. RLS

alter table public.calendar_events enable row level security;
alter table public.action_items enable row level security;
alter table public.opportunities enable row level security;
alter table public.achievements enable row level security;

drop policy if exists "Users manage own calendar events" on public.calendar_events;
create policy "Users manage own calendar events" on public.calendar_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own action items" on public.action_items;
create policy "Users manage own action items" on public.action_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own opportunities" on public.opportunities;
create policy "Users manage own opportunities" on public.opportunities
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own achievements" on public.achievements;
create policy "Users manage own achievements" on public.achievements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 4. Memory ownership validation trigger (reuse existing function if present, else create)

do $$
begin
  if not exists (
    select 1 from pg_proc where proname = 'tracemind_validate_memory_owner'
  ) then
    create function public.tracemind_validate_memory_owner()
    returns trigger
    language plpgsql
    security definer
    set search_path = public
    as $$
    begin
      if new.memory_id is not null then
        if not exists (
          select 1 from public.memories
          where id = new.memory_id and user_id = new.user_id
        ) then
          raise exception 'memory_id must belong to the current user';
        end if;
      end if;
      return new;
    end;
    $$;
  end if;
end $$;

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

-- 5. Idempotency: partial unique indexes prevent duplicate records per memory+title/key

create unique index if not exists calendar_events_user_memory_title_starts_unique
  on public.calendar_events(user_id, memory_id, title, starts_at)
  where memory_id is not null;

create unique index if not exists action_items_user_memory_title_due_unique
  on public.action_items(user_id, memory_id, title, due_at)
  where memory_id is not null;

create unique index if not exists opportunities_user_memory_title_unique
  on public.opportunities(user_id, memory_id, title)
  where memory_id is not null;

create unique index if not exists achievements_user_memory_title_unique
  on public.achievements(user_id, memory_id, title)
  where memory_id is not null;

-- 6. Organization status tracking for recovery and retry

create table if not exists public.memory_organization_log (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.memories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  table_name text not null,
  record_id uuid,
  status text not null default 'pending' check (status in ('pending','completed','failed')),
  error text,
  attempt integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.memory_organization_log enable row level security;

drop policy if exists "Users manage own memory organization log" on public.memory_organization_log;
create policy "Users manage own memory organization log" on public.memory_organization_log
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists memory_organization_log_memory_idx on public.memory_organization_log(memory_id, user_id);
create index if not exists memory_organization_log_status_idx on public.memory_organization_log(user_id, status);
