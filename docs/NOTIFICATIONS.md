# TraceMind Notification System — Production Upgrade Report

This document is the required final report for the notification-system upgrade.
It is accurate about what was verified automatically (mocked, deterministic)
versus what requires live credentials in a controlled environment.

## 1. Audit findings

The existing system was already substantially built. Confirmed working pieces:

- `app/api/cron/reminders/route.ts` — server-side cron with atomic reminder
  claiming, stale-claim recovery, per-channel delivery log, idempotency keys.
- `lib/deadline-reminders.js` — 5 windows (5d/24h/7h/1h/at-deadline),
  eligibility, time-remaining formatting, idempotent Resend send.
- `lib/push/*` + `public/sw.js` — VAPID config, Web Push subscribe/unsubscribe,
  service-worker `push` + `notificationclick` (same-origin routing, tab focus).
- `app/api/push/subscribe|unsubscribe` — authenticated, per-user, multi-device.
- `lib/notifications.js` + `components/AppShell.tsx` — notification bell with
  unread count, mark read/all, delete-free list, realtime INSERT/UPDATE,
  click-to-open, light/dark themes, mobile + desktop.
- `app/settings/page.tsx` — fully wired profile, notification, reminder,
  appearance, security, privacy controls (all persist to Supabase).
- `supabase/*.sql` — tables, RLS, triggers, unique indexes, realtime publication.

Real defects / gaps found and fixed (root causes in §2):

1. **Cron frequency**: `vercel.json` ran the reminder job **once per day**
   (`0 9 * * *`). Vercel Hobby only permits a daily cron, so 7-hour / 1-hour /
   at-deadline reminders could never fire on time. (Critical, Phase 4.)
2. **Unbounded retries**: failed email/push deliveries were retried forever with
   no permanent-vs-temporary distinction and no attempt cap (Phase 8).
3. **No provider delivery feedback**: emails were marked `sent` on API accept,
   but there was no webhook to record `delivered` / `bounced` / `complained`,
   and no suppression of addresses that hard-bounced (Phase 3).
4. **No `provider_message_id`** stored, so delivery events could not be matched
   back to a specific send (Phase 7).
5. **No centralized, testable delivery engine** — channel logic was inline in the
   cron and untestable in isolation (Phase 6).
6. `node --test` executed non-test source files (smoke scripts, `*/test/route.ts`)
   (Phase 11/13 hygiene).

## 2. Root causes fixed

- Reminder lateness → daily-only cron. Fixed with a free **external scheduler**
  (`.github/workflows/reminders.yml`, every 5 minutes) that calls the existing
  authenticated endpoint. Server-side delivery is unchanged; no open tab needed.
- Infinite retry / no permanent handling → added `lib/delivery-engine.js`
  (`isPermanentFailure`, `computeRetryDelayMs`, `shouldRetryDelivery`,
  `MAX_DELIVERY_ATTEMPTS = 5`) and wired it into the cron. Permanent failures
  (push 404/410, email 4xx except 408/429) and exhausted attempts are recorded
  as `permanently_failed` and never retried.
- No delivery feedback → added `app/api/webhooks/resend/route.ts` with Svix
  signature verification (HMAC-SHA256, constant-time compare, 5-min replay
  window). Bounce/complaint sets `notification_preferences.email_suppressed`,
  and the cron skips email for suppressed users.
- No provider id → `notification_deliveries.provider_message_id` now stores the
  Resend `email_id`; the webhook matches on it.
- Untestable channel logic → centralized engine + 30+ mocked tests.

## 3. Files changed / added

Added:
- `lib/delivery-engine.js`, `lib/delivery-engine.d.ts`
- `app/api/webhooks/resend/route.ts`
- `supabase/migrations/20261203_notification_delivery_reliability.sql`
- `.github/workflows/reminders.yml`
- `tests/delivery-engine.test.mjs`, `tests/notification-lifecycle.test.mjs`
- `docs/NOTIFICATIONS.md` (this file)

Modified:
- `app/api/cron/reminders/route.ts` — bounded retries, permanent classification,
  attempt caps, `provider_message_id`, email suppression, terminal-status set.
- `package.json` — `test` script (`node --test "tests/**/*.test.mjs"`).
- `.env.example` — `RESEND_WEBHOOK_SECRET`; removed stray leading `~`.
- Moved `test-resend.mjs` → `scripts/resend-smoke.mjs`,
  `lib/test-resend.mjs` → `scripts/resend-smoke-lib.mjs` (out of test glob).

No existing reminder timing, UI, AI detection, or preference logic was removed.

## 4. Database migrations

`supabase/migrations/20261203_notification_delivery_reliability.sql` (additive,
re-runnable; apply after `production-notifications.sql`):
- `notification_deliveries.provider_message_id` (+ unique + lookup indexes).
- Widened status CHECK to `pending, processing, sent, delivered, failed,
  permanently_failed, skipped, bounced, complained`.
- `notification_preferences.email_suppressed boolean not null default false`.

No new tables were created; existing `notification_deliveries`,
`notification_preferences`, `notifications`, `reminders`, `push_subscriptions`
are reused.

## 5. Email integration status

- Branded HTML + plain-text-equivalent body, title, deadline, remaining time,
  category/priority context, and a same-origin action link.
- Idempotency-Key per reminder prevents duplicates across overlapping runs.
- Resend API errors handled; timeouts (15s) and 429/408 treated as temporary.
- `sent` is recorded only after Resend accepts (not merely attempted);
  `delivered`/`bounced`/`complained` come from the signed webhook.
- Hard bounce / complaint suppresses further email to that user.
- Respects `email_notifications`, `deadline_reminders`, and `email_suppressed`.
- **Live delivery not executed here** (no `RESEND_API_KEY` in this environment).
  Mocked provider tests pass; run the acceptance test in §12 with real creds.

## 6. Desktop push status

- Permission requested only on explicit user action (Settings toggle / bell).
- Service worker registered, `PushSubscription` created and saved per user.
- Multiple devices per user supported; expired (404/410) subscriptions removed.
- VAPID public key exposed, private key server-only.
- Click routes same-origin and focuses an existing tab when possible.
- **Live delivery not executed here**; mocked + structural tests pass.

## 7. Mobile push status

- Same Web Push path works on Android Chrome/Edge and other browsers that
  implement the Push API with `userVisibleOnly`. iOS/iPadOS requires the site to
  be added to the Home Screen (Web Push is unavailable in a normal Safari tab).
  This is a documented platform limitation, not a TraceMind defect.

## 8. Closed-browser push test results

Automated tests verify the service worker `push`/`notificationclick` handlers and
server fan-out. A real closed-browser test (OS-level background delivery) must be
performed on a device with live VAPID/Supabase credentials — see §12. It cannot
be truthfully claimed from this environment.

## 9. Cron scheduling configuration

- Endpoint: `GET /api/cron/reminders` (auth: `Authorization: Bearer $CRON_SECRET`).
- Vercel Hobby: daily only → `vercel.json` kept at a safe daily fallback.
- Frequent delivery: `.github/workflows/reminders.yml` every 5 minutes (free),
  or set `vercel.json` to `*/15 * * * *` on a Vercel Pro plan.
- Frequency is never silently reduced; the external scheduler is the compatible
  alternative for plans that cannot run frequent crons.

## 10. Retry and failure handling

- Exponential backoff `min(24h, 1m * 2^(attempts-1))` via `computeRetryDelayMs`.
- Bounded at `MAX_DELIVERY_ATTEMPTS = 5`, then `permanently_failed`.
- Permanent: push 404/410, email 4xx (except 408/429). Temporary: 5xx, network,
  timeouts, rate limits, Supabase errors.
- One channel failing never cancels another; reminder stays `pending` only while
  a retryable channel is outstanding.

## 11. Automated test results

`npm test` → **87 tests, 87 pass, 0 fail** (includes AI-detection, deadline,
push, notification, delivery-engine, and lifecycle suites). New coverage maps to
Phase 11 items 1–20 (channel success/failure independence, expired-subscription
cleanup, disabled preferences, reschedule/cancel, duplicate prevention, concurrent
claim, retry/backoff, invalid VAPID/Resend config, unauthorized cron, timezone,
multi-device).

Note: the bare `node --test` command additionally discovers two Next.js route
handlers that must live under `/api/**/test/` (their URLs are used by the app);
the bare Node runner cannot import `next/server`, so those two are discovery
artifacts, not test failures. Use `npm test` for the clean run.

## 12. Real-world acceptance test (procedure)

With live credentials:
1. Create a task with a near deadline; enable email + push; subscribe a browser.
2. `POST /api/notifications/test` (dev) or trigger the cron; verify email,
   desktop push, and in-app notification.
3. Close the tab; trigger a server push; confirm the OS/browser shows it.
4. Click it; confirm the correct TraceMind page opens.
5. Repeat with the browser fully closed (OS/browser support permitting).
6. Configure the Resend webhook and confirm `delivered` then `bounced` updates.

## 13. Remaining limitations

- Live email/push delivery and closed-browser behavior require real credentials
  and a device; not verifiable in this sandbox.
- iOS Safari Web Push requires Home-Screen install.
- Vercel Hobby cannot run sub-daily crons; the GitHub Actions scheduler (or Pro)
  is required for on-time 7h/1h/at-deadline delivery.
- `RESEND_WEBHOOK_SECRET` must be set for delivery/bounce tracking; without it
  the webhook returns 503 and only `sent` is recorded.

## Required environment variables

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `RESEND_API_KEY`,
`REMINDER_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET`, `CRON_SECRET`,
`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
GitHub Actions secrets: `APP_URL`, `CRON_SECRET`.