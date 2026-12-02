-- TraceMind automatic deadline email reminders.
-- Run after schema.sql. Existing reminder and preference tables are reused.

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email_notifications boolean not null default true,
  deadline_reminders boolean not null default true,
  weekly_summary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;
grant select, insert, update on public.notification_preferences to authenticated;
drop policy if exists "Users can read own notification preferences" on public.notification_preferences;
create policy "Users can read own notification preferences"
  on public.notification_preferences for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists "Users can insert own notification preferences" on public.notification_preferences;
create policy "Users can insert own notification preferences"
  on public.notification_preferences for insert to authenticated
  with check (auth.uid() = user_id);
drop policy if exists "Users can update own notification preferences" on public.notification_preferences;
create policy "Users can update own notification preferences"
  on public.notification_preferences for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.reminders
  add column if not exists reminder_kind text not null default 'custom',
  add column if not exists deadline_at timestamptz,
  add column if not exists notification_status text not null default 'pending',
  add column if not exists notification_sent_at timestamptz,
  add column if not exists notification_error text,
  add column if not exists notification_claimed_at timestamptz;

-- Normalize names written by previous TraceMind versions before enforcing
-- one automatic reminder of each interval per memory.
drop index if exists public.reminders_user_memory_kind_unique;
update public.reminders set reminder_kind = '24_hours' where reminder_kind in ('24h', '24_hours', '24hours', '24_hours_before');
update public.reminders set reminder_kind = '7_hours' where reminder_kind in ('7h', '7_hours', '7hours', '7_hours_before');
update public.reminders set reminder_kind = '1_hour' where reminder_kind in ('1h', '1_hour', '1hour', '1_hour_before');

with ranked as (
  select id,
         row_number() over (
           partition by user_id, memory_id, reminder_kind
           order by (notification_status = 'sent') desc, created_at asc, id asc
         ) as position
  from public.reminders
  where memory_id is not null
)
delete from public.reminders r
using ranked d
where r.id = d.id and d.position > 1;

create unique index if not exists reminders_user_memory_kind_unique
  on public.reminders(user_id, memory_id, reminder_kind)
  where memory_id is not null;

create index if not exists reminders_pending_notification_idx
  on public.reminders(reminder_at)
  where completed = false and notification_status = 'pending';

-- AppShell already reads this table. Create it only when the project does not
-- already have it, then add the reminder link used for notification dedupe.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid references public.reminders(id) on delete cascade,
  type text not null default 'info',
  title text not null,
  message text not null,
  link text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications
  add column if not exists reminder_id uuid references public.reminders(id) on delete cascade;

delete from public.notifications n
where n.reminder_id is not null
  and not exists (select 1 from public.reminders r where r.id = n.reminder_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and conname = 'notifications_reminder_id_fkey'
  ) then
    alter table public.notifications
      add constraint notifications_reminder_id_fkey
      foreign key (reminder_id) references public.reminders(id) on delete cascade;
  end if;
end;
$$;

with ranked as (
  select id,
         row_number() over (
           partition by reminder_id
           order by created_at asc, id asc
         ) as position
  from public.notifications
  where reminder_id is not null
)
delete from public.notifications n
using ranked d
where n.id = d.id and d.position > 1;

create unique index if not exists notifications_reminder_id_unique
  on public.notifications(reminder_id);
create index if not exists notifications_user_created_at_idx
  on public.notifications(user_id, created_at desc);

alter table public.notifications enable row level security;
grant select, update on public.notifications to authenticated;
grant all on public.notifications to service_role;
drop policy if exists "TraceMind users read own notifications" on public.notifications;
create policy "TraceMind users read own notifications"
  on public.notifications for select to authenticated
  using (auth.uid() = user_id);
drop policy if exists "TraceMind users update own notifications" on public.notifications;
create policy "TraceMind users update own notifications"
  on public.notifications for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

-- Keep automatic schedules in sync for all database writers, not only the
-- current Capture screen. Manual reminders are not touched by this trigger.
create or replace function public.sync_memory_deadline_reminders()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  reminder_window record;
  deadline_value timestamptz;
begin
  if tg_op = 'UPDATE'
     and new.deadline is not distinct from old.deadline
     and new.title is not distinct from old.title
     and new.user_id is not distinct from old.user_id then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    delete from public.reminders
    where memory_id = old.id and user_id = old.user_id
      and reminder_kind in ('24_hours', '7_hours', '1_hour')
      and completed = false and notification_status <> 'sent';
  end if;

  delete from public.reminders
  where memory_id = new.id and user_id = new.user_id
    and reminder_kind in ('24_hours', '7_hours', '1_hour')
    and completed = false and notification_status <> 'sent';

  deadline_value := new.deadline;
  if deadline_value is null or deadline_value <= now() then
    return new;
  end if;

  for reminder_window in
    select * from (values
      ('24_hours'::text, '24 hours before'::text, interval '24 hours'),
      ('7_hours'::text, '7 hours before'::text, interval '7 hours'),
      ('1_hour'::text, '1 hour before'::text, interval '1 hour')
    ) as windows(kind, label, offset_time)
  loop
    if deadline_value - reminder_window.offset_time > now() then
      insert into public.reminders (
        user_id, memory_id, title, reminder_at, completed,
        reminder_kind, deadline_at, notification_status
      ) values (
        new.user_id, new.id,
        new.title || ' · ' || reminder_window.label,
        deadline_value - reminder_window.offset_time,
        false, reminder_window.kind, deadline_value, 'pending'
      )
      on conflict (user_id, memory_id, reminder_kind)
        where memory_id is not null
      do update set
        title = excluded.title,
        reminder_at = excluded.reminder_at,
        deadline_at = excluded.deadline_at,
        notification_status = 'pending',
        notification_error = null,
        notification_claimed_at = null
      where public.reminders.completed = false
        and public.reminders.notification_status <> 'sent';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists memories_sync_deadline_reminders on public.memories;
create trigger memories_sync_deadline_reminders
  after insert or update of deadline, title, user_id on public.memories
  for each row execute function public.sync_memory_deadline_reminders();

-- Backfill schedules for existing future deadlines. Past reminder windows and
-- expired deadlines are intentionally omitted.
insert into public.reminders (
  user_id, memory_id, title, reminder_at, completed,
  reminder_kind, deadline_at, notification_status
)
select m.user_id, m.id,
       m.title || ' · ' || w.label,
       m.deadline - w.offset_time,
       false, w.kind, m.deadline, 'pending'
from public.memories m
cross join (values
  ('24_hours'::text, '24 hours before'::text, interval '24 hours'),
  ('7_hours'::text, '7 hours before'::text, interval '7 hours'),
  ('1_hour'::text, '1 hour before'::text, interval '1 hour')
) as w(kind, label, offset_time)
where m.deadline > now()
  and m.deadline - w.offset_time > now()
on conflict (user_id, memory_id, reminder_kind)
  where memory_id is not null
do nothing;
