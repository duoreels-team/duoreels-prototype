-- 013 · Product emails
-- Run once in Supabase → SQL Editor, after 012. Safe to run again.
-- Before running: Database → Extensions → turn on pg_net and pg_cron.
-- Then fill in the two values at the bottom (function URL and hook secret).
--
-- What sends what (all through the send-email Edge Function, see emails/README.md):
--   invite          an invite with an email is created            → the editor
--   welcome-creator a creator finishes setting up their profile    → the creator
--   welcome-editor  an editor joins their first project            → the editor
--   nudge-editor    the creator sends a round of notes             → the editor (once per round)
--   nudge-creator   a new version waits 24 h with no notes         → the creator (once per version, then quiet)
--   sign-in code    sent by Supabase Auth itself (templates/sign-in-code.html)

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ── Log: every key is sent once ───────────────────────────────────
create table if not exists public.email_log (
  key          text primary key,           -- e.g. 'nudge:version:<id>'
  type         text not null,
  to_email     text not null,
  provider_id  text,
  created_at   timestamptz not null default now()
);
alter table public.email_log enable row level security; -- no policies: only the server reads it

-- ── Private settings (not visible to the app) ─────────────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.email_config (
  id            int primary key default 1 check (id = 1),
  function_url  text not null,
  hook_secret   text not null
);

create or replace function private.send_email(p_type text, p_to text, p_data jsonb, p_key text default null)
returns void language plpgsql security definer set search_path = public, private as $$
declare c private.email_config;
begin
  select * into c from private.email_config where id = 1;
  if c is null or p_to is null or position('@' in p_to) = 0 then return; end if;
  perform net.http_post(
    url     := c.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', c.hook_secret),
    body    := jsonb_build_object('type', p_type, 'to', p_to, 'data', p_data, 'key', p_key)
  );
end $$;

-- Small helpers
create or replace function private.first_name(n text) returns text language sql immutable as $$
  select coalesce(nullif(split_part(trim(coalesce(n, '')), ' ', 1), ''), 'there') $$;
create or replace function private.md(d date) returns text language sql immutable as $$
  select case when d is null then 'soon' else to_char(d, 'FMMM.FMDD') end $$;
create or replace function private.user_email(uid uuid) returns text
language sql stable security definer set search_path = public, auth as $$
  select email from auth.users where id = uid $$;

-- ── Invite ─────────────────────────────────────────────────────────
create or replace function private.on_invite() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare p public.projects; o public.profiles; up int;
begin
  if new.email is null then return new; end if;           -- demo editor invites have no email
  select * into p from public.projects where id = new.project_id;
  select * into o from public.profiles where id = coalesce(new.invited_by, p.owner_id);
  up := coalesce(p.upfront_percent, 50);
  perform private.send_email('invite', new.email, jsonb_build_object(
    'creator_name', private.first_name(o.name), 'creator_full', coalesce(nullif(o.name, ''), 'A creator'),
    'editor_first', 'there', 'project_name', p.name,
    'brief', coalesce(nullif(p.brief, ''), 'It’s in the project.'),
    'price', coalesce(p.price::text, '—'), 'rounds', p.rounds::text, 'due', private.md(p.due_date),
    'pay_split', up || '% to start · ' || (100 - up) || '% on approval',
    'join_url', 'https://duoreels.com/join/' || new.code, 'email', new.email
  ), 'invite:' || new.id);
  return new;
end $$;
drop trigger if exists email_invite on public.invites;
create trigger email_invite after insert on public.invites for each row execute function private.on_invite();

-- ── Welcome, creator: when setup is finished ───────────────────────
create or replace function private.on_profile_ready() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if old.onboarded_at is null and new.onboarded_at is not null and new.role = 'creator' then
    perform private.send_email('welcome-creator', private.user_email(new.id), jsonb_build_object(
      'first_name', private.first_name(new.name), 'app_url', 'https://duoreels.com',
      'email', private.user_email(new.id)
    ), 'welcome:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists email_welcome_creator on public.profiles;
create trigger email_welcome_creator after update of onboarded_at on public.profiles
  for each row execute function private.on_profile_ready();

-- ── Welcome, editor: first project they join ───────────────────────
create or replace function private.on_member() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare p public.projects; o public.profiles; me public.profiles; clips int; gb numeric;
begin
  select * into p from public.projects where id = new.project_id;
  if p.owner_id = new.user_id then return new; end if;   -- the owner, not an editor
  select * into o from public.profiles where id = p.owner_id;
  select * into me from public.profiles where id = new.user_id;
  select count(*), round(coalesce(sum(size_bytes), 0) / 1e9, 1) into clips, gb
    from public.footage where project_id = p.id and coalesce(kind, 'clip') = 'clip';
  perform private.send_email('welcome-editor', private.user_email(new.user_id), jsonb_build_object(
    'first_name', private.first_name(me.name), 'creator_name', private.first_name(o.name),
    'creator_full', coalesce(nullif(o.name, ''), 'Your creator'), 'project_name', p.name,
    'due', private.md(p.due_date),
    'footage', case when clips = 0 then 'on its way' else clips || ' clips · ' || gb || ' GB' end,
    'project_url', 'https://duoreels.com/p/' || p.id, 'email', private.user_email(new.user_id)
  ), 'welcome-editor:' || new.user_id);                   -- once per person, not per project
  return new;
end $$;
drop trigger if exists email_welcome_editor on public.project_members;
create trigger email_welcome_editor after insert on public.project_members
  for each row execute function private.on_member();

-- ── Nudge, editor: the creator sends a round of notes ─────────────
create or replace function private.on_notes_sent() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare v public.versions; o public.profiles; lines text; n int; m record;
begin
  -- "Send notes" hands the turn back to the editor.
  if not (old.turn = 'me' and new.turn = 'them' and new.current_version > 0) then return new; end if;
  select * into v from public.versions where project_id = new.id and number = new.current_version;
  if v.id is null then return new; end if;
  select * into o from public.profiles where id = new.owner_id;
  select count(*), string_agg(to_char(make_interval(secs => floor(time_seconds)), 'FMMI:SS') || '|' || left(body, 120), E'\n' order by time_seconds)
    into n, lines
    from (select * from public.notes where version_id = v.id and author_id = new.owner_id order by time_seconds limit 6) x;
  if n = 0 then return new; end if;
  for m in select user_id from public.project_members where project_id = new.id and user_id <> new.owner_id loop
    perform private.send_email('nudge-editor', private.user_email(m.user_id), jsonb_build_object(
      'creator_name', private.first_name(o.name), 'project_name', new.name, 'note_count', n::text,
      'version', v.number::text, 'next_version', (v.number + 1)::text, 'due', private.md(new.due_date),
      'fixed', '0', 'notes', lines, 'project_url', 'https://duoreels.com/p/' || new.id
    ), 'notes:' || v.id || ':' || m.user_id);
  end loop;
  return new;
end $$;
drop trigger if exists email_notes_sent on public.projects;
create trigger email_notes_sent after update of turn on public.projects
  for each row execute function private.on_notes_sent();

-- ── Nudge, creator: daily sweep, one reminder per version ──────────
create or replace function private.nudge_sweep() returns int
language plpgsql security definer set search_path = public, private as $$
declare r record; sent int := 0;
begin
  for r in
    select v.id as vid, v.number, v.created_at, p.id as pid, p.name, p.owner_id, p.due_date, p.editor_keys,
           (select name from public.profiles where id = v.uploaded_by) as editor_full
      from public.versions v join public.projects p on p.id = v.project_id
     where p.status = 'in_progress' and p.notifications and p.turn = 'me'
       and v.number = p.current_version
       and v.created_at < now() - interval '24 hours' and v.created_at > now() - interval '7 days'
       and not exists (select 1 from public.notes n where n.version_id = v.id and n.author_id = p.owner_id)
       and not exists (select 1 from public.email_log l where l.key = 'nudge:' || v.id)
  loop
    perform private.send_email('nudge-creator', private.user_email(r.owner_id), jsonb_build_object(
      'editor_name', private.first_name(coalesce(r.editor_full, 'Your editor')), 'project_name', r.name,
      'version', r.number::text, 'next_version', (r.number + 1)::text,
      'sent', to_char(r.created_at, 'FMMM.FMDD'), 'notes_by', private.md((now() + interval '1 day')::date),
      'due', private.md(r.due_date), 'thumb_url', 'https://duoreels-team.github.io/duoreels-prototype/img/mr.jpg',
      'project_url', 'https://duoreels.com/p/' || r.pid
    ), 'nudge:' || r.vid);
    sent := sent + 1;
  end loop;
  return sent;
end $$;

-- Every day at 17:00 UTC (9 am in Los Angeles)
select cron.unschedule(jobid) from cron.job where jobname = 'duoreels-nudge';
select cron.schedule('duoreels-nudge', '0 17 * * *', $$select private.nudge_sweep()$$);

revoke execute on all functions in schema private from public, anon, authenticated;

-- ── Fill these in once (Edge Functions → send-email → URL; and the same secret you set there) ──
insert into private.email_config (id, function_url, hook_secret)
values (1, 'https://tmdnakzbkwitdvxfjxpy.supabase.co/functions/v1/send-email', 'PASTE-THE-EMAIL_HOOK_SECRET-HERE')
on conflict (id) do update set function_url = excluded.function_url, hook_secret = excluded.hook_secret;
