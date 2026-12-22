-- PennyWise Cloud Sync Schema (Supabase Postgres + Hardened Row-Level Security)
-- Run this once in your Supabase Dashboard -> SQL Editor -> New Query -> Run

-- 1. Loans table
create table if not exists public.pw_loans (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (user_id, id)
);

-- 2. Payments table
create table if not exists public.pw_payments (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  loan_id text not null default '',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (user_id, id)
);

-- 3. Reminder approval / send log table
create table if not exists public.pw_reminders (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  loan_id text not null default '',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (user_id, id)
);

-- 4. Per-user settings table (never stores device PIN hash in cloud)
create table if not exists public.pw_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Helpful indexes for fast sync queries
create index if not exists idx_pw_loans_user_updated on public.pw_loans (user_id, updated_at desc);
create index if not exists idx_pw_payments_user_updated on public.pw_payments (user_id, updated_at desc);
create index if not exists idx_pw_reminders_user_updated on public.pw_reminders (user_id, updated_at desc);

-- Lock down privileges explicitly (authenticated only; anon/public blocked)
revoke all on table public.pw_loans from anon, public;
revoke all on table public.pw_payments from anon, public;
revoke all on table public.pw_reminders from anon, public;
revoke all on table public.pw_settings from anon, public;

grant select, insert, update, delete on table public.pw_loans to authenticated;
grant select, insert, update, delete on table public.pw_payments to authenticated;
grant select, insert, update, delete on table public.pw_reminders to authenticated;
grant select, insert, update, delete on table public.pw_settings to authenticated;

-- Enable Row-Level Security (RLS) so ONLY the signed-in email owner accesses their own rows
alter table public.pw_loans enable row level security;
alter table public.pw_payments enable row level security;
alter table public.pw_reminders enable row level security;
alter table public.pw_settings enable row level security;

-- Drop old policies safely if re-running
drop policy if exists "pw_loans_owner_all" on public.pw_loans;
drop policy if exists "pw_loans_select_own" on public.pw_loans;
drop policy if exists "pw_loans_insert_own" on public.pw_loans;
drop policy if exists "pw_loans_update_own" on public.pw_loans;
drop policy if exists "pw_loans_delete_own" on public.pw_loans;

drop policy if exists "pw_payments_owner_all" on public.pw_payments;
drop policy if exists "pw_payments_select_own" on public.pw_payments;
drop policy if exists "pw_payments_insert_own" on public.pw_payments;
drop policy if exists "pw_payments_update_own" on public.pw_payments;
drop policy if exists "pw_payments_delete_own" on public.pw_payments;

drop policy if exists "pw_reminders_owner_all" on public.pw_reminders;
drop policy if exists "pw_reminders_select_own" on public.pw_reminders;
drop policy if exists "pw_reminders_insert_own" on public.pw_reminders;
drop policy if exists "pw_reminders_update_own" on public.pw_reminders;
drop policy if exists "pw_reminders_delete_own" on public.pw_reminders;

drop policy if exists "pw_settings_owner_all" on public.pw_settings;
drop policy if exists "pw_settings_select_own" on public.pw_settings;
drop policy if exists "pw_settings_insert_own" on public.pw_settings;
drop policy if exists "pw_settings_update_own" on public.pw_settings;
drop policy if exists "pw_settings_delete_own" on public.pw_settings;

-- pw_loans policies (cached (select auth.uid()) per Supabase best practices)
create policy "pw_loans_select_own" on public.pw_loans for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_loans_insert_own" on public.pw_loans for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_loans_update_own" on public.pw_loans for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_loans_delete_own" on public.pw_loans for delete to authenticated using ((select auth.uid()) = user_id);

-- pw_payments policies
create policy "pw_payments_select_own" on public.pw_payments for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_payments_insert_own" on public.pw_payments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_payments_update_own" on public.pw_payments for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_payments_delete_own" on public.pw_payments for delete to authenticated using ((select auth.uid()) = user_id);

-- pw_reminders policies
create policy "pw_reminders_select_own" on public.pw_reminders for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_reminders_insert_own" on public.pw_reminders for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_reminders_update_own" on public.pw_reminders for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_reminders_delete_own" on public.pw_reminders for delete to authenticated using ((select auth.uid()) = user_id);

-- pw_settings policies
create policy "pw_settings_select_own" on public.pw_settings for select to authenticated using ((select auth.uid()) = user_id);
create policy "pw_settings_insert_own" on public.pw_settings for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "pw_settings_update_own" on public.pw_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "pw_settings_delete_own" on public.pw_settings for delete to authenticated using ((select auth.uid()) = user_id);

-- Enable Realtime updates for live Phone <-> Laptop sync
do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pw_loans'
  ) then
    alter publication supabase_realtime add table public.pw_loans;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pw_payments'
  ) then
    alter publication supabase_realtime add table public.pw_payments;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pw_reminders'
  ) then
    alter publication supabase_realtime add table public.pw_reminders;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pw_settings'
  ) then
    alter publication supabase_realtime add table public.pw_settings;
  end if;
end $$;
