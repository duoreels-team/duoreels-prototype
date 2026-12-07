-- 025 · Real push notifications (Part 5)
-- Supabase → SQL Editor → New query → paste all of this → Run. Safe to run twice. Run after 024
-- (it uses 013's nudge job and 023's cron token / payments).
--
--  1. public.push_tokens: one row per phone that said yes (Expo push token). Only you see and
--     delete your own rows; the app saves them through save_push_token() (a phone that moves
--     to another account follows the new account). delete-account already clears them.
--  2. public.push_tickets: what Expo answered when we sent, so send-push can read the
--     receipts later and drop tokens of uninstalled apps. Server only.
--  3. profiles.notify_invites (new switch) and profiles.tz (the phone's time zone, for quiet
--     hours). The other switches (notify_on, notify_versions, …) are from 009.
--  4. private.push(): calls the send-push Edge Function in the background (pg_net), with
--     023's cron token, so only the database can ask it to send.
--  5. Triggers: new version / notes sent / asks for more time / approved (the shared activity
--     row, 020), a reply to a note, a new direct message, an invite (and the project it's
--     for going live), an invite accepted, payments held / released / refunded (only while
--     payments_enabled), and 013's hourly nudge also pings the creator.
--  6. Every hour: send-push reads Expo's receipts (job "duoreels-push-receipts").

create extension if not exists pg_net;
create extension if not exists pg_cron;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ── 1. push tokens ────────────────────────────────────────────────
create table if not exists public.push_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  token       text not null unique check (length(token) between 10 and 300),
  platform    text check (platform in ('ios', 'android', 'web')),
  updated_at  timestamptz not null default now()
);
create index if not exists push_tokens_user on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;

drop policy if exists "See your own push tokens" on public.push_tokens;
create policy "See your own push tokens" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Add your own push tokens" on public.push_tokens;
create policy "Add your own push tokens" on public.push_tokens
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Change your own push tokens" on public.push_tokens;
create policy "Change your own push tokens" on public.push_tokens
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Delete your own push tokens" on public.push_tokens;
create policy "Delete your own push tokens" on public.push_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

-- Upsert on the token: this phone now belongs to whoever is signed in on it.
create or replace function public.save_push_token(p_token text, p_platform text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'You need to be signed in'; end if;
  if p_token is null or p_token !~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$' then raise exception 'Not a push token'; end if;
  insert into public.push_tokens (user_id, token, platform, updated_at)
  values (uid, p_token, case when p_platform in ('ios', 'android', 'web') then p_platform end, now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;
revoke execute on function public.save_push_token(text, text) from public, anon;
grant execute on function public.save_push_token(text, text) to authenticated;

-- ── 2. tickets (server only: RLS on, no policies) ─────────────────
create table if not exists public.push_tickets (
  id          text primary key,             -- Expo's ticket id
  token       text not null,
  created_at  timestamptz not null default now()
);
create index if not exists push_tickets_time on public.push_tickets (created_at);
alter table public.push_tickets enable row level security;
revoke all on public.push_tickets from anon, authenticated;

-- ── 3. profile switches ───────────────────────────────────────────
alter table public.profiles
  add column if not exists notify_invites boolean not null default true,
  add column if not exists tz             text check (tz is null or length(tz) <= 64);

-- ── 4. calling send-push ──────────────────────────────────────────
-- 023 made the cron token; made here too if 023 hasn't run, so nothing breaks.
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

-- Pushes we've sent once (nudges, invites), so a job running again never repeats them.
create table if not exists private.push_log (
  key         text primary key,
  created_at  timestamptz not null default now()
);
revoke all on private.push_log from public, anon, authenticated;

-- One push to some people. Never blocks or breaks what the app is doing.
-- p_as: the view the tap should open in ('creator' / 'editor'), or null.
create or replace function private.push(p_users uuid[], p_title text, p_body text, p_url text, p_category text, p_as text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare tok text;
begin
  if p_users is null or cardinality(p_users) = 0 then return; end if;
  -- Nobody with a phone that said yes: nothing to call.
  if not exists (select 1 from public.push_tokens t where t.user_id = any (p_users)) then return; end if;
  select value into tok from private.app_secrets where name = 'cron_token';
  if tok is null then return; end if;
  perform net.http_post(
    url := 'https://tmdnakzbkwitdvxfjxpy.supabase.co/functions/v1/send-push',
    body := jsonb_build_object(
      'user_ids', to_jsonb(p_users),
      'title', left(coalesce(p_title, 'Duoreels'), 120),
      'body', left(coalesce(p_body, ''), 240),
      'category', p_category,
      'data', jsonb_build_object('url', p_url, 'as', p_as)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', tok),
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'push: %', sqlerrm;
end $$;

create or replace function private.is_uuid(t text) returns boolean
language sql immutable as $$
  select t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

-- "$75" / "$21.50"
create or replace function private.usd(c int) returns text
language sql immutable as $$
  select '$' || case when c % 100 = 0 then (c / 100)::text else to_char(c / 100.0, 'FM999999990.00') end
$$;

-- ── 5a. what the other person did on a project (020's shared activity) ──
-- "Emily uploaded v2" · "Gaby sent 3 notes" · "Emily asks for 1 more day" · "Gaby approved …"
create or replace function private.on_activity_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  actor uuid;
  cat text;
  tail text := '';
  r record;
begin
  if new.audience is distinct from 'members' or new.project_id is null then return new; end if;
  select * into p from public.projects where id = new.project_id;
  if not found or p.is_sample or p.is_draft then return new; end if;
  actor := case when private.is_uuid(new.by_key) then new.by_key::uuid else (select auth.uid()) end;

  if new.action = 'ask' or new.title ~* '(more day| kept )' then cat := 'more_time'; tail := ' · tap to answer';
  elsif upper(coalesce(new.tag, '')) like 'NEW V%' then cat := 'versions'; tail := ' · tap to review';
  elsif upper(coalesce(new.tag, '')) like '%NOTE%' then cat := 'notes'; tail := ' · tap to see them';
  else cat := 'versions';
  end if;

  for r in
    select distinct u.id from (
      select p.owner_id as id
      union select m.user_id from public.project_members m where m.project_id = p.id
    ) u
    where u.id is distinct from actor and u.id is distinct from (select auth.uid())
  loop
    -- The creator can mute one project (projects.notifications).
    if r.id = p.owner_id and not coalesce(p.notifications, true) then continue; end if;
    perform private.push(array[r.id], p.name, new.title || tail,
      case when r.id = p.owner_id then 'project/' || p.id else 'ed-project/' || p.id end, cat,
      case when r.id = p.owner_id then 'creator' else 'editor' end);
  end loop;
  return new;
end $$;
drop trigger if exists push_activity on public.activity;
create trigger push_activity after insert on public.activity
  for each row execute function private.on_activity_push();

-- ── 5b. a reply to a note ─────────────────────────────────────────
-- ("Fixed in v3." replies come with the new version, which already pinged.)
create or replace function private.on_note_reply_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  me uuid := (select auth.uid());
  who text;
  r record;
begin
  if new.reply_text is null or old.reply_text is not null or btrim(new.reply_text) = '' then return new; end if;
  if new.reply_text ~ '^Fixed in v[0-9]+\.$' then return new; end if;
  select pr.* into p from public.projects pr join public.versions v on v.project_id = pr.id where v.id = new.version_id;
  if not found or p.is_sample or me is null then return new; end if;
  -- One ping per version per 10 minutes, however many notes get answered.
  insert into private.push_log (key) values ('reply:' || new.version_id || ':' || (extract(epoch from now())::bigint / 600))
  on conflict do nothing;
  if not found then return new; end if;
  select coalesce(nullif(split_part(btrim(name), ' ', 1), ''), 'Your editor') into who from public.profiles where id = me;
  for r in
    select distinct u.id from (
      select p.owner_id as id union select m.user_id from public.project_members m where m.project_id = p.id
    ) u where u.id <> me
  loop
    if r.id = p.owner_id and not coalesce(p.notifications, true) then continue; end if;
    perform private.push(array[r.id], p.name, coalesce(who, 'Someone') || ' answered your note · tap to see',
      case when r.id = p.owner_id then 'project/' || p.id else 'ed-project/' || p.id end, 'notes',
      case when r.id = p.owner_id then 'creator' else 'editor' end);
  end loop;
  return new;
end $$;
drop trigger if exists push_note_reply on public.notes;
create trigger push_note_reply after update of reply_text on public.notes
  for each row execute function private.on_note_reply_push();

-- ── 5c. a new direct message (018) ────────────────────────────────
create or replace function private.on_dm_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  select coalesce(nullif(split_part(btrim(name), ' ', 1), ''), 'New message') into who from public.profiles where id = new.sender_id;
  perform private.push(array[new.recipient_id], coalesce(who, 'New message'),
    case when length(new.body) > 140 then left(new.body, 137) || '…' else new.body end,
    'thread/' || new.sender_id, 'messages', null);
  return new;
end $$;
drop trigger if exists push_dm on public.dms;
create trigger push_dm after insert on public.dms
  for each row execute function private.on_dm_push();

-- ── 5d. invites ───────────────────────────────────────────────────
-- To the invited editor, if they already have an account (by id, else by email).
create or replace function private.push_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  i public.invites;
  p public.projects;
  to_user uuid;
  who text;
begin
  select * into i from public.invites where id = p_invite;
  if not found or i.status <> 'pending' then return; end if;
  select * into p from public.projects where id = i.project_id;
  if not found or p.is_draft or p.is_sample then return; end if;
  if private.is_uuid(i.editor_key) then
    select id into to_user from public.profiles where id = i.editor_key::uuid;
  end if;
  if to_user is null and i.email is not null then
    select u.id into to_user from auth.users u where lower(u.email) = lower(i.email) limit 1;
  end if;
  if to_user is null or to_user = p.owner_id then return; end if;
  insert into private.push_log (key) values ('invite:' || i.id) on conflict do nothing;
  if not found then return; end if;
  select coalesce(nullif(split_part(btrim(name), ' ', 1), ''), 'A creator') into who
    from public.profiles where id = coalesce(i.invited_by, p.owner_id);
  perform private.push(array[to_user], coalesce(who, 'A creator') || ' invited you',
    p.name || ' · tap to see the brief', 'join/' || i.id, 'invites', 'editor');
end $$;

create or replace function private.on_invite_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  who text;
begin
  if tg_op = 'INSERT' then
    perform private.push_invite(new.id);
  elsif old.status = 'pending' and new.status = 'accepted' and private.is_uuid(new.editor_key) then
    -- A real person said yes: tell the creator.
    select * into p from public.projects where id = new.project_id;
    if found and not p.is_sample then
      select coalesce(nullif(split_part(btrim(name), ' ', 1), ''), 'Your editor') into who from public.profiles where id = new.editor_key::uuid;
      perform private.push(array[p.owner_id], p.name, coalesce(who, 'Your editor') || ' said yes · tap to open',
        'project/' || p.id, 'invites', 'creator');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists push_invite on public.invites;
create trigger push_invite after insert or update of status on public.invites
  for each row execute function private.on_invite_push();

-- A draft project goes live: its pending invites go out now.
create or replace function private.on_project_live_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i record;
begin
  if old.is_draft and not new.is_draft then
    for i in select id from public.invites where project_id = new.id and status = 'pending' loop
      perform private.push_invite(i.id);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists push_project_live on public.projects;
create trigger push_project_live after update of is_draft on public.projects
  for each row execute function private.on_project_live_push();

-- ── 5e. payments (023), only while payments are switched on ───────
create or replace function private.on_payment_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare amt text := private.usd(new.amount_cents);
        v_name text := coalesce(nullif(new.project_name, ''), 'Payment');
begin
  if new.status is not distinct from old.status or not public.payments_enabled() then return new; end if;
  if new.status = 'paid' and new.editor_id is not null then
    perform private.push(array[new.editor_id], v_name, amt || ' is held for you · paid out when it''s approved',
      'payment/' || new.id, 'payments', 'editor');
  elsif new.status = 'released' and new.editor_id is not null then
    perform private.push(array[new.editor_id], v_name, amt || ' is on its way to you', 'payment/' || new.id, 'payments', 'editor');
  elsif new.status = 'refunded' and new.user_id is not null then
    perform private.push(array[new.user_id], v_name, amt || ' refunded to you', 'payment/' || new.id, 'payments', 'creator');
  end if;
  return new;
end $$;
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'payments') then
    drop trigger if exists push_payment on public.payments;
    create trigger push_payment after update of status on public.payments
      for each row execute function private.on_payment_push();
  end if;
end $$;

-- ── 5f. nudge (013): a version waited 24 h with no notes → email + a push to the creator ──
create or replace function private.nudge_sweep() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select v.id, v.number, p.id as project_id, p.name, p.owner_id, p.notifications,
           exists (select 1 from public.email_log l where l.key = 'nudge:' || v.id) as emailed,
           exists (select 1 from private.push_log k where k.key = 'nudge:' || v.id) as pushed
      from public.versions v join public.projects p on p.id = v.project_id
     where p.status = 'in_progress' and not p.is_sample and v.number = p.current_version
       and v.created_at < now() - interval '24 hours' and v.created_at > now() - interval '7 days'
       and not exists (select 1 from public.notes x where x.version_id = v.id and x.by_key = 'M')
       and (not exists (select 1 from public.email_log l where l.key = 'nudge:' || v.id)
            or not exists (select 1 from private.push_log k where k.key = 'nudge:' || v.id))
     limit 50
  loop
    if not r.emailed then
      perform private.email_event(jsonb_build_object('event', 'nudge', 'version_id', r.id));
    end if;
    if not r.pushed then
      insert into private.push_log (key) values ('nudge:' || r.id) on conflict do nothing;
      if coalesce(r.notifications, true) then
        perform private.push(array[r.owner_id], r.name, 'v' || r.number || ' has waited a day for your notes · tap to review',
          'project/' || r.project_id, 'nudge', 'creator');
      end if;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ── 6. receipts, every hour ───────────────────────────────────────
do $$
begin
  perform cron.unschedule('duoreels-push-receipts')
  where exists (select 1 from cron.job where jobname = 'duoreels-push-receipts');
  perform cron.schedule(
    'duoreels-push-receipts',
    '41 * * * *',
    $job$
      select net.http_post(
        url := 'https://tmdnakzbkwitdvxfjxpy.supabase.co/functions/v1/send-push',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-token', (select value from private.app_secrets where name = 'cron_token')
        ),
        body := '{"receipts": true}'::jsonb,
        timeout_milliseconds := 30000
      );
    $job$
  );
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
