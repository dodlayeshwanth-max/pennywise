-- PennyWise v5 Additive Database Migration (Supabase Postgres)
-- Safe to run on top of existing v4 tables (preserves all existing user data).
-- Run once in Supabase Dashboard -> SQL Editor -> New Query -> Run.

-- 1. Additive versioning & soft-delete timestamp columns on existing tables
alter table public.pw_loans add column if not exists version integer not null default 1;
alter table public.pw_loans add column if not exists deleted_at timestamptz;

alter table public.pw_payments add column if not exists version integer not null default 1;
alter table public.pw_payments add column if not exists deleted_at timestamptz;

alter table public.pw_reminders add column if not exists version integer not null default 1;
alter table public.pw_reminders add column if not exists deleted_at timestamptz;

-- 2. Cloud Audit Log (owner-only RLS)
create table if not exists public.pw_audit_logs (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  entity_type text not null default 'system',
  entity_id text not null default '',
  summary text not null default '',
  details jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- 3. Optional Borrower Portal Links (owner-only RLS; public reads ONLY via locked RPC below)
create table if not exists public.pw_portal_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  loan_id text not null,
  token text not null unique check (char_length(token) >= 32),
  snapshot jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);

-- 4. PWA Web Push Subscriptions (owner-only RLS)
create table if not exists public.pw_push_subscriptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  subscription jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);

-- 5. Notification Preferences for Scheduled Edge Functions (owner-only RLS)
create table if not exists public.pw_notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_reminder_time text not null default '09:00',
  timezone text not null default 'Asia/Kolkata',
  push_enabled boolean not null default true,
  email_enabled boolean not null default false,
  whatsapp_enabled boolean not null default false,
  sms_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_pw_audit_user_created on public.pw_audit_logs (user_id, created_at desc);
create index if not exists idx_pw_portal_user_loan on public.pw_portal_links (user_id, loan_id, created_at desc);
create index if not exists idx_pw_portal_token_active on public.pw_portal_links (token) where revoked = false;
create index if not exists idx_pw_push_user on public.pw_push_subscriptions (user_id);

-- Strict privileges: revoke anon/public, grant only authenticated
revoke all on table public.pw_audit_logs from anon, public;
revoke all on table public.pw_portal_links from anon, public;
revoke all on table public.pw_push_subscriptions from anon, public;
revoke all on table public.pw_notification_prefs from anon, public;

grant select, insert, update, delete on table public.pw_audit_logs to authenticated;
grant select, insert, update, delete on table public.pw_portal_links to authenticated;
grant select, insert, update, delete on table public.pw_push_subscriptions to authenticated;
grant select, insert, update, delete on table public.pw_notification_prefs to authenticated;

-- Enable Row-Level Security
alter table public.pw_audit_logs enable row level security;
alter table public.pw_portal_links enable row level security;
alter table public.pw_push_subscriptions enable row level security;
alter table public.pw_notification_prefs enable row level security;

-- Drop existing policies safely for idempotent re-runs
drop policy if exists "pw_audit_select_own" on public.pw_audit_logs;
drop policy if exists "pw_audit_insert_own" on public.pw_audit_logs;
drop policy if exists "pw_audit_delete_own" on public.pw_audit_logs;

drop policy if exists "pw_portal_select_own" on public.pw_portal_links;
drop policy if exists "pw_portal_insert_own" on public.pw_portal_links;
drop policy if exists "pw_portal_update_own" on public.pw_portal_links;
drop policy if exists "pw_portal_delete_own" on public.pw_portal_links;

drop policy if exists "pw_push_select_own" on public.pw_push_subscriptions;
drop policy if exists "pw_push_insert_own" on public.pw_push_subscriptions;
drop policy if exists "pw_push_update_own" on public.pw_push_subscriptions;
drop policy if exists "pw_push_delete_own" on public.pw_push_subscriptions;

drop policy if exists "pw_notif_select_own" on public.pw_notification_prefs;
drop policy if exists "pw_notif_insert_own" on public.pw_notification_prefs;
drop policy if exists "pw_notif_update_own" on public.pw_notification_prefs;
drop policy if exists "pw_notif_delete_own" on public.pw_notification_prefs;

-- RLS policies (cached (select auth.uid()) per Supabase best practices)
create policy "pw_audit_select_own" on public.pw_audit_logs for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_audit_insert_own" on public.pw_audit_logs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_audit_delete_own" on public.pw_audit_logs for delete to authenticated using ((select auth.uid()) = user_id);

create policy "pw_portal_select_own" on public.pw_portal_links for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_portal_insert_own" on public.pw_portal_links for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_portal_update_own" on public.pw_portal_links for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_portal_delete_own" on public.pw_portal_links for delete to authenticated using ((select auth.uid()) = user_id);

create policy "pw_push_select_own" on public.pw_push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_push_insert_own" on public.pw_push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_push_update_own" on public.pw_push_subscriptions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_push_delete_own" on public.pw_push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);

create policy "pw_notif_select_own" on public.pw_notification_prefs for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_notif_insert_own" on public.pw_notification_prefs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_notif_update_own" on public.pw_notification_prefs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_notif_delete_own" on public.pw_notification_prefs for delete to authenticated using ((select auth.uid()) = user_id);

-- 6. Locked SECURITY DEFINER RPC for Read-Only Borrower Portal
-- Returns ONLY the single non-revoked, unexpired sanitized snapshot for the exact token.
-- Never exposes lender email, lender notes, settings, user_id, or any other borrower.
create or replace function public.get_borrower_statement(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.pw_portal_links%rowtype;
begin
  if p_token is null or char_length(p_token) < 32 then
    return null;
  end if;

  select *
  into v_row
  from public.pw_portal_links
  where token = p_token
    and revoked = false
    and (expires_at is null or expires_at > now())
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'snapshot', v_row.snapshot,
    'expiresAt', v_row.expires_at,
    'createdAt', v_row.created_at
  );
end;
$$;

revoke all on function public.get_borrower_statement(text) from public;
grant execute on function public.get_borrower_statement(text) to anon, authenticated;

-- Reload PostgREST schema cache
notify pgrst, 'reload schema';
