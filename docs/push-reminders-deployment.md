# TraceMind notifications deployment

## Install and configure

The application uses `web-push` for standards-based Web Push delivery:

```sh
npm install
npx web-push generate-vapid-keys
```

Copy the generated public/private pair into `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT` to a `mailto:` contact or HTTPS URL. Keep the private key server-only. Copy `.env.example` to `.env.local` and fill all placeholders from your Supabase and Resend projects.

## Supabase

Apply `supabase/production-notifications.sql` in the Supabase SQL Editor after the existing schema and reminder SQL. It adds push subscriptions, per-channel preferences, a private delivery log, and the five deadline schedule windows. It preserves existing notification, reminder, and memory rows. Existing RLS policies on `notifications` and `reminders` remain in place; push subscriptions have owner-scoped RLS. Delivery logs are service-role only.

## Vercel environment

Add every value from `.env.example` in Vercel Project Settings → Environment Variables. `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, `RESEND_API_KEY`, and `CRON_SECRET` must not have a `NEXT_PUBLIC_` prefix. Set the same values for Production and Preview only if reminders should operate there. Redeploy after changing them.

## Scheduler

The current `vercel.json` schedule is daily at 09:00 UTC. On Vercel Hobby, cron is limited to once per day, and execution may occur at any time during that hour. It cannot meet the five-day/hour reminder schedule with narrow timing. The endpoint catches up overdue rows; it sends the at-deadline notice if the scheduler arrives within 24 hours and skips older overdue notices. Other missed pre-deadline windows are skipped once the deadline passes. No exact-minute delivery is promised.

For better timing while retaining Hobby, use an external hourly scheduler (for example, Supabase Cron with `pg_cron` and `pg_net`) to make an authenticated HTTPS GET request to `https://YOUR_DEPLOYMENT_HOST/api/cron/reminders`. Store the site URL and cron secret in Supabase Vault, then schedule the request; never put the secret in client SQL or source control. A representative SQL pattern after saving Vault secrets named `tracemind_site_url` and `tracemind_cron_secret` is:

```sql
select cron.schedule(
  'tracemind-reminders-hourly',
  '5 * * * *',
  $$
    select net.http_get(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'tracemind_site_url') || '/api/cron/reminders',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'tracemind_cron_secret')
      )
    );
  $$
);
```

Enable the `pg_cron`, `pg_net`, and Vault extensions and verify the available `net.http_get` signature in your Supabase project before scheduling. Do not run both this and Vercel cron in production unless duplicate invocations are intended; reminder claims are atomic, so overlap is safe. Vercel Hobby does not retry failed cron invocations, so inspect function logs and the delivery log. An hourly scheduler means delivery can be delayed by up to roughly one hour plus scheduler/provider latency.

## Service worker and browser requirements

`public/sw.js` is served at `/sw.js` with root scope and intentionally has no caching logic. Serve TraceMind over HTTPS (localhost is accepted by browsers for development). Users enable push explicitly in Settings; permission is never requested automatically. On iOS/iPadOS, Web Push requires an installed Home Screen web app on iOS/iPadOS 16.4 or later. Delivery while a device is offline depends on the push service's retention behavior.

## Production verification

1. Apply the SQL migration and confirm `push_subscriptions` and `notification_deliveries` have RLS enabled.
2. Configure environment variables and deploy the HTTPS site.
3. Sign in on a supported browser, enable push in Settings, and send a test notification.
4. Verify clicking it returns to `/settings`; test a same-origin memory URL through an actual reminder.
5. Create a memory deadline more than five days away; confirm the five rows and their UTC trigger times, then exercise due rows in a staging project.
6. Check `notification_deliveries`, `notifications`, Supabase Realtime, Resend events, and Vercel/Supabase scheduler logs.
7. Confirm permission-denied, unsupported-browser, expired endpoint (404/410), completed reminder, deleted memory, and overdue paths.

## Commands

```sh
npm install
npx tsc --noEmit
node --test tests/*.test.mjs
npm run build
git add .
git commit -m "Add production web push reminders"
git push
```

Review staged changes before `git commit`. Deployment is not performed by these commands; deploy from your normal Vercel workflow after reviewing the migration, environment, and scheduler setup.
