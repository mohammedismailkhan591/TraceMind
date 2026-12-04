-- TraceMind notification reliability upgrade (additive, safe to re-run).
-- Apply after production-notifications.sql.
--
-- Adds:
--   * provider_message_id on notification_deliveries (Resend message id)
--   * delivered / permanently_failed / bounced / complained delivery statuses
--   * email_suppressed flag on notification_preferences (bounce/complaint guard)

alter table public.notification_deliveries
  add column if not exists provider_message_id text;

create index if not exists notification_deliveries_provider_message_idx
  on public.notification_deliveries(provider_message_id)
  where provider_message_id is not null;

-- Widen the status check constraint to cover the full delivery lifecycle.
alter table public.notification_deliveries
  drop constraint if exists notification_deliveries_status_check;
alter table public.notification_deliveries
  add constraint notification_deliveries_status_check
  check (status in ('pending','processing','sent','delivered','failed','permanently_failed','skipped','bounced','complained'));

-- Email suppression: set by the Resend webhook on a hard bounce or complaint so
-- the cron never keeps mailing an address that has rejected our mail.
alter table public.notification_preferences
  add column if not exists email_suppressed boolean not null default false;

-- A delivery row is unique per (reminder, channel); provider_message_id is
-- unique per send so a webhook can locate exactly one row.
create unique index if not exists notification_deliveries_provider_message_unique
  on public.notification_deliveries(provider_message_id)
  where provider_message_id is not null;