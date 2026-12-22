// Supabase Edge Function: send-reminders (Deno / TypeScript)
// Scheduled daily via pg_cron or invoked manually with CRON_SECRET header.
// Secret keys are ONLY read from Deno.env — NEVER placed in frontend JavaScript.
//
// Required secrets (set via `supabase secrets set ...`):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET
// Optional channel secrets:
//   RESEND_API_KEY, RESEND_FROM
//   WHATSAPP_TOKEN, WHATSAPP_PHONE_ID
//   SMS_PROVIDER ('twilio' | 'msg91'), SMS_API_KEY, SMS_ACCOUNT_SID, SMS_FROM

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ReminderPayload {
  channel: 'email' | 'whatsapp' | 'sms';
  to: string;
  subject?: string;
  text: string;
}

async function sendEmailResend(p: ReminderPayload): Promise<{ ok: boolean; error?: string }> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('RESEND_FROM') || 'PennyWise <onboarding@resend.dev>';
  if (!apiKey) return { ok: false, error: 'RESEND_API_KEY not configured' };

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [p.to],
      subject: p.subject || 'PennyWise Payment Reminder',
      text: p.text,
    }),
  });
  if (!res.ok) return { ok: false, error: await res.text() };
  return { ok: true };
}

async function sendWhatsAppCloud(p: ReminderPayload): Promise<{ ok: boolean; error?: string }> {
  const token = Deno.env.get('WHATSAPP_TOKEN');
  const phoneId = Deno.env.get('WHATSAPP_PHONE_ID');
  if (!token || !phoneId) return { ok: false, error: 'WHATSAPP_TOKEN or WHATSAPP_PHONE_ID not configured' };

  const digits = p.to.replace(/[^\d]/g, '');
  const to = digits.length === 10 ? `91${digits}` : digits;

  const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: p.text },
    }),
  });
  if (!res.ok) return { ok: false, error: await res.text() };
  return { ok: true };
}

async function sendSmsModular(p: ReminderPayload): Promise<{ ok: boolean; error?: string }> {
  const provider = (Deno.env.get('SMS_PROVIDER') || '').toLowerCase();
  const apiKey = Deno.env.get('SMS_API_KEY');
  const from = Deno.env.get('SMS_FROM');
  if (!provider || !apiKey || !from) return { ok: false, error: 'SMS provider secrets not configured' };

  if (provider === 'twilio') {
    const sid = Deno.env.get('SMS_ACCOUNT_SID') || '';
    const auth = btoa(`${sid}:${apiKey}`);
    const body = new URLSearchParams({ To: p.to, From: from, Body: p.text });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) return { ok: false, error: await res.text() };
    return { ok: true };
  }

  return { ok: false, error: `Unsupported SMS_PROVIDER: ${provider}` };
}

Deno.serve(async (req) => {
  try {
    const cronSecret = Deno.env.get('CRON_SECRET');
    const supplied = req.headers.get('x-cron-secret') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!cronSecret || supplied !== cronSecret) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: prefs, error: prefsErr } = await admin.from('pw_notification_prefs').select('*');
    if (prefsErr) throw prefsErr;

    const results: Array<{ userId: string; loanId: string; channel: string; ok: boolean; error?: string }> = [];
    const today = new Date().toISOString().slice(0, 10);

    for (const pref of prefs || []) {
      const { data: loans } = await admin
        .from('pw_loans')
        .select('id,data')
        .eq('user_id', pref.user_id)
        .eq('deleted', false);

      for (const row of loans || []) {
        const loan = row.data;
        if (!loan || !loan.autoRemind || !loan.autoRemind.enabled) continue;

        const message = `Hi ${loan.friendName}, friendly reminder regarding your PennyWise loan (${loan.rate}%/mo). Check your statement or reply to confirm payment.`;
        if (pref.email_enabled && loan.email) {
          const r = await sendEmailResend({ channel: 'email', to: loan.email, subject: 'Payment Reminder — PennyWise', text: message });
          results.push({ userId: pref.user_id, loanId: row.id, channel: 'email', ...r });
        }
        if (pref.whatsapp_enabled && loan.phone) {
          const r = await sendWhatsAppCloud({ channel: 'whatsapp', to: loan.phone, text: message });
          results.push({ userId: pref.user_id, loanId: row.id, channel: 'whatsapp', ...r });
        }
        if (pref.sms_enabled && loan.phone) {
          const r = await sendSmsModular({ channel: 'sms', to: loan.phone, text: message });
          results.push({ userId: pref.user_id, loanId: row.id, channel: 'sms', ...r });
        }

        // Record audit entry server-side
        await admin.from('pw_audit_logs').upsert({
          id: `rem_cron_${today}_${row.id}`,
          user_id: pref.user_id,
          action: 'scheduled_reminder_run',
          entity_type: 'loan',
          entity_id: row.id,
          summary: `Scheduled reminder processed for ${loan.friendName}`,
        });
      }
    }

    return new Response(JSON.stringify({ ok: true, date: today, processed: results.length, results }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
