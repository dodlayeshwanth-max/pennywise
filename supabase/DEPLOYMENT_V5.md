# PennyWise v5 — Supabase Deployment & Recovery Runbook

Everything in the PennyWise frontend (advanced interest math, minor-unit precision, late penalties, reversals, Recycle Bin, Audit Log, duplicate detection, yearly reports, field-level sync conflict merge, backups) works **immediately** with zero extra setup.

Follow the steps below to enable the optional **server-side v5 features**.

## 1. Run the v5 Database Migration (Required for Borrower Portal & Cloud Audit/Push)
1. Open your Supabase Dashboard → **SQL Editor** → **New Query**.
2. Paste the entire contents of `supabase/migrations/v5_upgrade.sql` and click **Run**.
3. This is strictly additive and preserves all existing v4 user data (`pw_loans`, `pw_payments`, `pw_reminders`, `pw_settings`).
4. Enables:
   - `version` & `deleted_at` columns
   - `pw_audit_logs` (owner-only RLS)
   - `pw_portal_links` (owner-only RLS) + locked `get_borrower_statement(p_token)` RPC
   - `pw_push_subscriptions` & `pw_notification_prefs` (owner-only RLS)

## 2. Fix Supabase Auth Email Rate Limits (Recommended)
Free built-in Supabase Auth emails cap at ~2–4/hour.
- **Quick dev option:** Auth → Providers → Email → turn **Confirm email** OFF.
- **Production option:** Auth → SMTP Settings → connect **Resend** SMTP (`smtp.resend.com`, port `465`, user `resend`, password = your `RESEND_API_KEY`).

## 3. Deploy Edge Functions (Email, WhatsApp Cloud API & SMS)
Keep **all secret keys** out of frontend JavaScript and git — store them ONLY as Supabase secrets:

```bash
supabase login
supabase link --project-ref obiwbblxedkapmdkmfzy

supabase secrets set \
  CRON_SECRET="your-random-secret" \
  RESEND_API_KEY="re_xxxxxxxxx" \
  RESEND_FROM="PennyWise <no-reply@yourdomain.com>" \
  WHATSAPP_TOKEN="EAAxxxxxxxxx" \
  WHATSAPP_PHONE_ID="1234567890" \
  SMS_PROVIDER="twilio" \
  SMS_ACCOUNT_SID="ACxxxxxxxxx" \
  SMS_API_KEY="your-twilio-auth-token" \
  SMS_FROM="+1234567890"

supabase functions deploy send-reminders
supabase functions deploy send-receipt
```

## 4. Schedule Daily 9:00 AM IST Reminders (`pg_cron` + `pg_net`)
In Supabase SQL Editor (after enabling `pg_cron` and `pg_net` in **Database → Extensions**):

```sql
select cron.schedule(
  'pennywise-daily-reminders',
  '30 3 * * *', -- 03:30 UTC = 09:00 IST
  $$
  select net.http_post(
    url := 'https://obiwbblxedkapmdkmfzy.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','YOUR_CRON_SECRET'),
    body := '{}'::jsonb
  );
  $$
);
```

## 5. Closed-App PWA Web Push (Optional)
1. Generate a VAPID key pair (`npx web-push generate-vapid-keys`).
2. Add **only the public key** (`vapidPublicKey`) to `window.PW.cloudConfig` in `js/config.js` (never add the private key to frontend files!).
3. Store the **private key** in Supabase Edge Function secrets (`VAPID_PRIVATE_KEY`).
4. Click **Settings → Enable PWA Push** on your phone/laptop.

## 6. Database Backups & Disaster Recovery
- **Supabase automated backups:** Dashboard → **Database → Backups** (daily snapshots; Point-in-Time Recovery available on Pro plan).
- **Manual Postgres dump:**
  ```bash
  pg_dump "$SUPABASE_DB_URL" --schema=public -Fc -f pennywise-backup.dump
  ```
- **Restore from dump:**
  ```bash
  pg_restore --clean --if-exists -d "$SUPABASE_DB_URL" pennywise-backup.dump
  ```
- **In-app user backups:** **Settings → Export Backup (JSON)** includes loans, payments, reminders, Recycle Bin, and Audit Log (`schemaVersion: 5`), and every import automatically stores a local pre-import safety snapshot (`Undo Last Import`).
