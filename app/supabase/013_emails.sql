-- 013 · Product emails (real, through Resend)
-- Run once in Supabase → SQL Editor, after 012. Safe to run again.
-- Before running: Database → Extensions → turn on pg_net and pg_cron (or let line 1–2 do it).
-- Nothing to fill in: the secret the database uses to call the function is made here
-- and never leaves the database.
--
-- What sends what (all through the send-email Edge Function, see EMAILS_SETUP.md):
--   welcome          setup finished (profile ready)                       → Welcome · creator / editor (by role)
--   invite           a creator invites an editor (or creates the project) → Invite
--   joined / member  an invite is accepted / a real editor joins          → Welcome · editor
--   notes-sent       the creator sends a round of notes                   → Nudge · editor (once per round)
--   nudge            a version waited 24 h with no notes (hourly check)   → Nudge · creator (once per version)
--   sign-in code     sent by Supabase Auth itself (templates/sign-in-code.html)
-- Emails to demo editors (Leo, Sara…) go to the signed-in creator, marked "[Demo · to Leo]".

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ── Log: every email, once per key ─────────────────────────────────
create table if not exists public.email_log (key text primary key);
alter table public.email_log
  add column if not exists user_id    uuid references auth.users (id) on delete set null, -- whose inbox
  add column if not exists kind       text,          -- invite, welcome-creator, welcome-editor, nudge-creator, nudge-editor
  add column if not exists project_id uuid,          -- no link, so the log stays when a project is deleted
  add column if not exists to_email   text,
  add column if not exists subject    text,
  add column if not exists resend_id  text,          -- Resend's id for the email
  add column if not exists status     text not null default 'sending', -- sending · sent · skipped · refused · limited · failed
  add column if not exists detail     text,          -- why it was skipped or refused
  add column if not exists created_at timestamptz not null default now();
do $$ begin  -- an older draft of this table had a required "type" column
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'email_log' and column_name = 'type') then
    alter table public.email_log alter column type drop not null;
  end if;
end $$;
create index if not exists email_log_user_time on public.email_log (user_id, created_at desc);
alter table public.email_log enable row level security;
drop policy if exists "See your own emails" on public.email_log;
create policy "See your own emails" on public.email_log for select to authenticated
  using (user_id = (select auth.uid()));
-- Only the server writes (no insert/update policies).

-- ── Private settings (the app can't see them) ──────────────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.email_config (
  id            int primary key default 1 check (id = 1),
  function_url  text not null,
  hook_secret   text not null
);
insert into private.email_config (id, function_url, hook_secret)
values (1, 'https://tmdnakzbkwitdvxfjxpy.supabase.co/functions/v1/send-email',
        replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (id) do update set
  function_url = excluded.function_url,
  hook_secret  = case when private.email_config.hook_secret like 'PASTE%' then excluded.hook_secret
                      else private.email_config.hook_secret end;  -- keep the secret once made

-- The function asks the database "is this the right secret?" (only the server may ask).
create or replace function public.email_hook_ok(secret text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.email_config c where c.hook_secret = secret and length(secret) >= 32)
$$;
revoke execute on function public.email_hook_ok(text) from public, anon, authenticated;
grant execute on function public.email_hook_ok(text) to service_role;

-- Calls the function in the background. Never blocks or breaks what the app is doing.
create or replace function private.email_event(payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c private.email_config;
begin
  select * into c from private.email_config where id = 1;
  if c.function_url is null then return; end if;
  perform net.http_post(
    url := c.function_url,
    body := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret),
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'email_event: %', sqlerrm;
end $$;

-- ── Old triggers from the first draft (replaced below) ─────────────
drop trigger if exists email_invite on public.invites;
drop trigger if exists email_welcome_creator on public.profiles;
drop trigger if exists email_welcome_editor on public.project_members;
drop trigger if exists email_notes_sent on public.projects;

-- ── Welcome: when setup is finished (role picks creator / editor) ──
create or replace function private.on_profile_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.onboarded_at is not null and (tg_op = 'INSERT' or old.onboarded_at is null) then
    perform private.email_event(jsonb_build_object('event', 'welcome', 'user_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists email_welcome on public.profiles;
create trigger email_welcome after insert or update of onboarded_at on public.profiles
  for each row execute function private.on_profile_email();

-- ── Invite: made, or the draft project it belongs to is created ────
create or replace function private.on_invite_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.email_event(jsonb_build_object('event', 'invite', 'invite_id', new.id));
  elsif old.status = 'pending' and new.status = 'accepted' and new.editor_key is not null then
    -- a demo editor "accepted" (real editors are welcomed when they join project_members)
    perform private.email_event(jsonb_build_object('event', 'joined', 'invite_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists email_invite on public.invites;
create trigger email_invite after insert or update of status on public.invites
  for each row execute function private.on_invite_email();

-- ── Projects: draft → created (send its invites) and "Send notes" ──
create or replace function private.on_project_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i record;
begin
  if old.is_draft and not new.is_draft then
    for i in select id from public.invites where project_id = new.id and status = 'pending' loop
      perform private.email_event(jsonb_build_object('event', 'invite', 'invite_id', i.id));
    end loop;
  end if;
  -- "Send notes" hands the turn back to the editor. (Saying yes to "1 more day" does too: skip that.)
  if old.turn = 'me' and new.turn = 'them' and new.status = 'in_progress' and new.current_version > 0
     and not (old.asks_extra_day and not new.asks_extra_day) then
    perform private.email_event(jsonb_build_object('event', 'notes-sent', 'project_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists email_project on public.projects;
create trigger email_project after update of is_draft, turn on public.projects
  for each row execute function private.on_project_email();

-- ── A real editor joins a project ──────────────────────────────────
create or replace function private.on_member_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.owner_id = new.user_id) then
    perform private.email_event(jsonb_build_object('event', 'member', 'project_id', new.project_id, 'user_id', new.user_id));
  end if;
  return new;
end $$;
drop trigger if exists email_member on public.project_members;
create trigger email_member after insert on public.project_members
  for each row execute function private.on_member_email();

-- ── Nudge, creator: every hour, versions that waited 24 h with no notes ──
create or replace function private.nudge_sweep() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select v.id
      from public.versions v join public.projects p on p.id = v.project_id
     where p.status = 'in_progress' and not p.is_sample and v.number = p.current_version
       and v.created_at < now() - interval '24 hours' and v.created_at > now() - interval '7 days'
       and not exists (select 1 from public.notes x where x.version_id = v.id and x.by_key = 'M')
       and not exists (select 1 from public.email_log l where l.key = 'nudge:' || v.id)
     limit 50
  loop
    perform private.email_event(jsonb_build_object('event', 'nudge', 'version_id', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;

select cron.unschedule(jobid) from cron.job where jobname = 'duoreels-nudge';
select cron.schedule('duoreels-nudge', '17 * * * *', $$select private.nudge_sweep()$$);

revoke execute on all functions in schema private from public, anon, authenticated;
