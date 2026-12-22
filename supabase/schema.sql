-- PennyWise Cloud Sync Schema (Supabase Postgres + Row-Level Security)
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
  loan_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (user_id, id)
);

-- 3. Reminder approval / send log table
create table if not exists public.pw_reminders (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  loan_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (user_id, id)
);

-- 4. Per-user settings table (never stores PIN hash in cloud)
create table if not exists public.pw_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Helpful indexes for fast sync queries
create index if not exists idx_pw_loans_user_updated on public.pw_loans (user_id, updated_at desc);
create index if not exists idx_pw_payments_user_updated on public.pw_payments (user_id, updated_at desc);
create index if not exists idx_pw_reminders_user_updated on public.pw_reminders (user_id, updated_at desc);

-- Enable Row-Level Security (RLS) so ONLY the signed-in email owner sees their data
alter table public.pw_loans enable row level security;
alter table public.pw_payments enable row level security;
alter table public.pw_reminders enable row level security;
alter table public.pw_settings enable row level security;

-- Drop existing policies safely if re-running
drop policy if exists "pw_loans_owner_all" on public.pw_loans;
drop policy if exists "pw_payments_owner_all" on public.pw_payments;
drop policy if exists "pw_reminders_owner_all" on public.pw_reminders;
drop policy if exists "pw_settings_owner_all" on public.pw_settings;

create policy "pw_loans_owner_all" on public.pw_loans
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "pw_payments_owner_all" on public.pw_payments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "pw_reminders_owner_all" on public.pw_reminders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "pw_settings_owner_all" on public.pw_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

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
