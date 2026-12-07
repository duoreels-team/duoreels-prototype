-- 023 · Real payments with Stripe, hidden behind a switch (payments_enabled)
-- Run once in Supabase → SQL Editor, after 022. Safe to run again.
--
--  1. public.app_config: settings everyone can read, nobody can change from the app.
--     payments_enabled = false until you flip it in Table Editor → app_config (value: true).
--  2. public.payments: one row per project payment (creator → Duoreels → editor).
--     pending → paid (held by Duoreels) → released (sent to the editor) | refunded | disputed | failed.
--     Only Edge Functions (service role) write it; the payer and the editor can read it.
--  3. public.payout_accounts: the editor's Stripe Connect (Express) account.
--  4. public.stripe_customers, public.subscriptions, public.purchases: VIP / SVIP plans,
--     editor plans and AI credit packs bought with Stripe Checkout.
--  5. public.stripe_events: webhook events already handled (so each runs once).
--  6. Plan, AI credits and editor plan can no longer be changed from the app: only the
--     server (Stripe webhook, AI credit functions) changes them.
--  7. payments.delivered_at follows the newest version (the 7-day automatic release clock).
--  8. Automatic release: pg_cron calls the release-due Edge Function every hour (pg_net).
--     Needs the pg_cron and pg_net extensions (Database → Extensions; this file turns them on).
--  9. Realtime: app_config, payments, payout_accounts, subscriptions send changes live.

-- ── 1. app_config ─────────────────────────────────────────────────
create table if not exists public.app_config (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;
drop policy if exists "Anyone can read app config" on public.app_config;
create policy "Anyone can read app config" on public.app_config
  for select to anon, authenticated using (true);

insert into public.app_config (key, value) values ('payments_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- Used by the Edge Functions (service role) before taking money.
create or replace function public.payments_enabled()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.app_config where key = 'payments_enabled'), false);
$$;
grant execute on function public.payments_enabled() to anon, authenticated, service_role;


-- ── 2. payments ───────────────────────────────────────────────────
create table if not exists public.payments (
  id                     uuid primary key default gen_random_uuid(),
  project_id             uuid references public.projects (id) on delete set null,
  project_name           text not null default '',          -- kept for the receipt if the project goes
  user_id                uuid references public.profiles (id) on delete set null,   -- the payer (creator)
  editor_id              uuid references public.profiles (id) on delete set null,
  amount_cents           int not null check (amount_cents >= 0),   -- the project price: what the editor gets
  fee_cents              int not null default 0 check (fee_cents >= 0),  -- Duoreels service fee (paid on top)
  currency               text not null default 'usd',
  status                 text not null default 'pending'
                         check (status in ('pending', 'paid', 'released', 'refunded', 'disputed', 'failed')),
  release_error          text,                               -- 'editor_not_ready' while the editor sets up payouts
  stripe_checkout_id     text unique,
  stripe_payment_intent  text,
  stripe_charge_id       text,
  stripe_transfer_id     text,
  stripe_refund_id       text,
  delivered_at           timestamptz,                        -- newest version uploaded (auto release 7 days later)
  paid_at                timestamptz,
  released_at            timestamptz,
  refunded_at            timestamptz,
  disputed_at            timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists payments_project on public.payments (project_id, created_at desc);
create index if not exists payments_user on public.payments (user_id, created_at desc);
create index if not exists payments_editor on public.payments (editor_id, created_at desc);
create index if not exists payments_due on public.payments (status, delivered_at) where status = 'paid';
create index if not exists payments_intent on public.payments (stripe_payment_intent);
create index if not exists payments_charge on public.payments (stripe_charge_id);

alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
drop policy if exists "Payer and editor see the payment" on public.payments;
create policy "Payer and editor see the payment" on public.payments
  for select to authenticated
  using (user_id = (select auth.uid()) or editor_id = (select auth.uid()));


-- ── 3. payout accounts (Stripe Connect Express) ──────────────────
-- user_id is emptied (not deleted) when the account is deleted, so the Stripe account id
-- stays on record until it is closed.
create table if not exists public.payout_accounts (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid unique references public.profiles (id) on delete set null,
  stripe_account_id  text unique not null,
  charges_enabled    boolean not null default false,
  payouts_enabled    boolean not null default false,
  transfers_active   boolean not null default false,
  details_submitted  boolean not null default false,
  close_requested    boolean not null default false,
  closed_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.payout_accounts enable row level security;
revoke all on public.payout_accounts from anon, authenticated;
grant select on public.payout_accounts to authenticated;
drop policy if exists "Own payout account" on public.payout_accounts;
create policy "Own payout account" on public.payout_accounts
  for select to authenticated using (user_id = (select auth.uid()));


-- ── 4. plans and credit packs ─────────────────────────────────────
create table if not exists public.stripe_customers (
  user_id             uuid primary key references public.profiles (id) on delete cascade,
  stripe_customer_id  text unique not null,
  created_at          timestamptz not null default now()
);
alter table public.stripe_customers enable row level security;
revoke all on public.stripe_customers from anon, authenticated;   -- server only

-- product: vip / svip (creator plan, profiles.plan) · ed_vip / ed_svip (editor plan, editor_pages.plan)
create table if not exists public.subscriptions (
  id                    text primary key,                      -- Stripe subscription id
  user_id               uuid references public.profiles (id) on delete set null,
  product               text not null check (product in ('vip', 'svip', 'ed_vip', 'ed_svip')),
  status                text not null,                         -- Stripe status: active, trialing, past_due, canceled…
  cancel_at_period_end  boolean not null default false,
  current_period_end    timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists subscriptions_user on public.subscriptions (user_id);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
drop policy if exists "Own subscriptions" on public.subscriptions;
create policy "Own subscriptions" on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

-- product: credits_50 (50 AI credits) · ed_top (editor "Top for 7 days")
create table if not exists public.purchases (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid references public.profiles (id) on delete set null,
  product                text not null check (product in ('credits_50', 'ed_top')),
  amount_cents           int not null check (amount_cents >= 0),
  currency               text not null default 'usd',
  status                 text not null default 'pending' check (status in ('pending', 'paid', 'refunded', 'failed')),
  stripe_checkout_id     text unique,
  stripe_payment_intent  text,
  paid_at                timestamptz,
  created_at             timestamptz not null default now()
);
create index if not exists purchases_user on public.purchases (user_id, created_at desc);
alter table public.purchases enable row level security;
revoke all on public.purchases from anon, authenticated;
grant select on public.purchases to authenticated;
drop policy if exists "Own purchases" on public.purchases;
create policy "Own purchases" on public.purchases
  for select to authenticated using (user_id = (select auth.uid()));


-- ── 5. webhook events already handled ─────────────────────────────
create table if not exists public.stripe_events (
  id          text primary key,
  type        text not null,
  created_at  timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;   -- server only


-- ── 6. plan, credits and editor plan: server only ─────────────────
-- The app (role "authenticated") can still edit the rest of its profile / editor page;
-- these columns quietly keep their old value. Stripe's webhook and the AI credit functions
-- (security definer / service role) are not affected.
create schema if not exists private;

create or replace function private.guard_billing_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.plan := old.plan;
    new.ai_credits := old.ai_credits;
    new.trial_ends_at := old.trial_ends_at;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_billing on public.profiles;
create trigger profiles_guard_billing before update on public.profiles
  for each row execute function private.guard_billing_profile();

create or replace function private.guard_billing_editor_page()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.plan := 'free';
      new.top_until := null;
    else
      new.plan := old.plan;
      new.top_until := old.top_until;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists editor_pages_guard_billing on public.editor_pages;
create trigger editor_pages_guard_billing before insert or update on public.editor_pages
  for each row execute function private.guard_billing_editor_page();


-- Plans picked before payments were real ("trial started", nothing paid, never ending) go back
-- to Free, unless a real Stripe subscription backs them. Safe to run again.
update public.profiles p set plan = 'free', trial_ends_at = null
where p.plan <> 'free'
  and not exists (select 1 from public.subscriptions s
                  where s.user_id = p.id and s.product in ('vip', 'svip') and s.status in ('active', 'trialing', 'past_due'));
update public.editor_pages e set plan = 'free'
where e.plan <> 'free'
  and not exists (select 1 from public.subscriptions s
                  where s.user_id = e.owner_id and s.product in ('ed_vip', 'ed_svip') and s.status in ('active', 'trialing', 'past_due'));

-- The credits history is written by the server only (the app used to add "top up" rows).
revoke insert on public.ai_usage from authenticated;

-- Credits bought (50-pack) or the monthly VIP top-up, from the Stripe webhook only.
-- p_at_least: VIP's monthly credits (credits = greatest(credits, 30)); else adds p_add.
create or replace function public.grant_ai_credits(p_uid uuid, p_add int, p_at_least int default null)
returns int language plpgsql security definer set search_path = '' as $$
declare before int; after int;
begin
  select ai_credits into before from public.profiles where id = p_uid for update;
  if not found then return null; end if;
  after := case when p_at_least is not null then greatest(coalesce(before, 0), p_at_least)
                else coalesce(before, 0) + greatest(p_add, 0) end;
  update public.profiles set ai_credits = after where id = p_uid;
  if after > coalesce(before, 0) then
    insert into public.ai_usage (owner_id, action, credits) values (p_uid, 'top_up', after - coalesce(before, 0));
  end if;
  return after;
end $$;
revoke execute on function public.grant_ai_credits(uuid, int, int) from public, anon, authenticated;
grant execute on function public.grant_ai_credits(uuid, int, int) to service_role;


-- ── 7. delivered_at follows the newest version ────────────────────
create or replace function private.payments_delivered()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.payments set delivered_at = new.created_at, updated_at = now()
  where project_id = new.project_id and status = 'paid';
  return new;
end $$;
drop trigger if exists versions_payments_delivered on public.versions;
create trigger versions_payments_delivered after insert on public.versions
  for each row execute function private.payments_delivered();

-- Payments to release automatically: held, a version delivered 7+ days ago, the creator's
-- turn (no notes sent on it since), not disputed. Used by the release-due Edge Function.
create or replace function public.payments_due_for_release()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select pay.id
  from public.payments pay
  join public.projects p on p.id = pay.project_id
  where pay.status = 'paid'
    and pay.delivered_at is not null
    and pay.delivered_at <= now() - interval '7 days'
    and (p.status = 'done' or p.turn = 'me')
  order by pay.delivered_at
  limit 50;
$$;
revoke execute on function public.payments_due_for_release() from public, anon, authenticated;
grant execute on function public.payments_due_for_release() to service_role;


-- ── 8. automatic release every hour (pg_cron → pg_net → release-due) ──
-- A random token (made here, never leaves the database) proves the call comes from this job.
create table if not exists private.app_secrets (
  name   text primary key,
  value  text not null
);
revoke all on private.app_secrets from public, anon, authenticated;
insert into private.app_secrets (name, value)
values ('cron_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

create or replace function public.cron_token_ok(p_token text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.app_secrets where name = 'cron_token' and value = p_token);
$$;
revoke execute on function public.cron_token_ok(text) from public, anon, authenticated;
grant execute on function public.cron_token_ok(text) to service_role;

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  perform cron.unschedule('release-due-payments')
  where exists (select 1 from cron.job where jobname = 'release-due-payments');
  perform cron.schedule(
    'release-due-payments',
    '17 * * * *',
    $job$
      select net.http_post(
        url := 'https://tmdnakzbkwitdvxfjxpy.supabase.co/functions/v1/release-due',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-token', (select value from private.app_secrets where name = 'cron_token')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $job$
  );
end $$;


-- ── 9. Realtime ───────────────────────────────────────────────────
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['app_config', 'payments', 'payout_accounts', 'subscriptions'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
