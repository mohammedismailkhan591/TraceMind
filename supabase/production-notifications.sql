-- Repeatable additions for Web Push and multi-channel reminder preferences.
-- Apply after the existing schema.sql and deadline-email-reminders.sql.
create extension if not exists pgcrypto;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  expiration_time timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
create policy "Users manage own push subscriptions" on public.push_subscriptions
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table public.notification_preferences
  add column if not exists push_notifications boolean not null default true,
  add column if not exists in_app_notifications boolean not null default true,
  add column if not exists timezone text not null default 'Asia/Kolkata';

alter table public.reminders
  add column if not exists notification_claimed_at timestamptz;

-- Delivery log gives each channel a stable idempotency key and independent status.
create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  channel text not null check (channel in ('in_app','push','email')),
  status text not null default 'pending' check (status in ('pending','processing','sent','skipped','failed')),
  attempts integer not null default 0,
  idempotency_key text not null unique,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique(reminder_id, channel)
);
create index if not exists notification_deliveries_status_idx on public.notification_deliveries(status, updated_at);
alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from anon, authenticated;
grant all on public.notification_deliveries to service_role;

-- Keep all five windows synchronized when a memory deadline or title changes.
create or replace function public.sync_memory_deadline_reminders()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare w record;
begin
  if tg_op = 'UPDATE' and new.deadline is not distinct from old.deadline
     and new.title is not distinct from old.title and new.user_id is not distinct from old.user_id then return new; end if;
  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    delete from public.reminders where memory_id = old.id and user_id = old.user_id
      and reminder_kind in ('5_days','24_hours','7_hours','1_hour','at_deadline')
      and completed = false and notification_status in ('pending','skipped');
  end if;
  delete from public.reminders where memory_id = new.id and user_id = new.user_id
    and reminder_kind in ('5_days','24_hours','7_hours','1_hour','at_deadline')
    and completed = false and notification_status in ('pending','skipped');
  if new.deadline is null or new.deadline <= now() then return new; end if;
  for w in select * from (values
    ('5_days'::text, '5 days before'::text, interval '5 days'),
    ('24_hours'::text, '24 hours before'::text, interval '24 hours'),
    ('7_hours'::text, '7 hours before'::text, interval '7 hours'),
    ('1_hour'::text, '1 hour before'::text, interval '1 hour'),
    ('at_deadline'::text, 'at deadline'::text, interval '0 seconds')
  ) as windows(kind,label,offset_time)
  loop
    if new.deadline - w.offset_time > now() then
      insert into public.reminders(user_id,memory_id,title,reminder_at,completed,reminder_kind,deadline_at,notification_status)
      values(new.user_id,new.id,new.title || ' · ' || w.label,new.deadline - w.offset_time,false,w.kind,new.deadline,'pending')
      on conflict (user_id,memory_id,reminder_kind) where memory_id is not null do update set
        title=excluded.title, reminder_at=excluded.reminder_at, deadline_at=excluded.deadline_at,
        notification_status='pending', notification_error=null, notification_claimed_at=null
      where public.reminders.completed=false and public.reminders.notification_status <> 'sent';
    end if;
  end loop;
  return new;
end $$;

-- Existing reminders are preserved. Add only missing future schedule rows.
insert into public.reminders(user_id,memory_id,title,reminder_at,completed,reminder_kind,deadline_at,notification_status)
select m.user_id,m.id,m.title || ' · ' || w.label,m.deadline-w.offset_time,false,w.kind,m.deadline,'pending'
from public.memories m cross join (values
  ('5_days'::text,'5 days before'::text,interval '5 days'),
  ('24_hours'::text,'24 hours before'::text,interval '24 hours'),
  ('7_hours'::text,'7 hours before'::text,interval '7 hours'),
  ('1_hour'::text,'1 hour before'::text,interval '1 hour'),
  ('at_deadline'::text,'at deadline'::text,interval '0 seconds')
) w(kind,label,offset_time)
where m.deadline > now() and m.deadline-w.offset_time > now()
  and not exists(select 1 from public.reminders r where r.memory_id=m.id and r.user_id=m.user_id and r.reminder_kind=w.kind and r.completed=false);

