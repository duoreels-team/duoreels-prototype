-- 020 · Two real people on one project: editor must be chosen, one role, prices with cents,
--        shared updates, the editor can tick notes, and live updates.
--
-- Supabase → SQL Editor → New query → paste all of this → Run. Safe to run twice. Run after 019.
--
--  1. You can never be your own editor (projects, invites, joining) — checked in the database.
--     invite_editor(): invite by email or @username (people who haven't signed up yet join
--     when they accept).
--  2. profiles.roles: the views an account has (the one picked at sign-up). Switching view only
--     between roles you have; add_my_role() is the explicit "Become an editor too".
--  3. projects.price keeps cents (numeric 10,2) and can be $0.
--  4. activity.audience: 'members' rows (e.g. "Emily uploaded v2") are seen by the other people
--     on the project, not only by whoever wrote them.
--  5. Notes: project members may tick a note done (and the editor may reply), nothing else.
--  6. Realtime: projects, versions, notes, activity, project_members, invites, messages send live
--     changes to the people allowed to see them.

-- ── 1. never your own editor ───────────────────────────────────────
create or replace function private.no_self_editor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.owner_id::text = any (coalesce(new.editor_keys, '{}')) then
    raise exception 'You can''t be your own editor' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists projects_no_self_editor on public.projects;
create trigger projects_no_self_editor before insert or update of editor_keys, owner_id on public.projects
  for each row execute function private.no_self_editor();

create or replace function private.no_self_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_email text;
begin
  select p.owner_id, lower(u.email) into v_owner, v_email
  from public.projects p join auth.users u on u.id = p.owner_id where p.id = new.project_id;
  if new.editor_key = v_owner::text or (new.email is not null and lower(new.email) = v_email) then
    raise exception 'You can''t be your own editor' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists invites_no_self on public.invites;
create trigger invites_no_self before insert or update of email, editor_key on public.invites
  for each row execute function private.no_self_invite();

-- Joining: the owner can't accept their own project's invite. A real person who accepts an
-- invite made by email / @username becomes the project's editor.
create or replace function public.accept_invite(invite_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_invite public.invites;
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'You need to be signed in'; end if;

  select * into v_invite from public.invites i
  where i.id = invite_id and i.status = 'pending'
    and lower(i.email) = lower((select auth.jwt()) ->> 'email')
  for update;
  if not found then raise exception 'Invite not found'; end if;

  if exists (select 1 from public.projects p where p.id = v_invite.project_id and p.owner_id = v_uid) then
    raise exception 'You can''t be your own editor';
  end if;

  insert into public.project_members (project_id, user_id)
  values (v_invite.project_id, v_uid) on conflict do nothing;

  update public.projects
  set editor_keys = array_prepend(v_uid::text, array_remove(array_remove(editor_keys, v_uid::text), 'E'))
  where id = v_invite.project_id and not (v_uid::text = any (editor_keys) and editor_keys[1] = v_uid::text);

  update public.invites
  set status = 'accepted', accepted_at = now(), editor_key = v_uid::text
  where id = v_invite.id;

  return v_invite.project_id;
end;
$$;
revoke execute on function public.accept_invite(uuid) from public, anon;
grant execute on function public.accept_invite(uuid) to authenticated;

-- Invite by email or @username (the creator never sees the other person's email).
create or replace function public.invite_editor(p_project uuid, p_who text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  who text := lower(btrim(coalesce(p_who, '')));
  v_user uuid;
  v_email text;
  v_name text;
  inv uuid;
begin
  if uid is null then raise exception 'You need to be signed in'; end if;
  if not public.is_project_owner(p_project) then raise exception 'Not your project'; end if;
  if who = '' then raise exception 'Type an email or @username'; end if;

  if left(who, 1) = '@' then
    select p.id, p.name into v_user, v_name from public.profiles p where lower(p.username) = substr(who, 2);
    if v_user is null then raise exception 'No one with that @username'; end if;
    select lower(u.email) into v_email from auth.users u where u.id = v_user;
  elsif who ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    v_email := who;
    select u.id into v_user from auth.users u where lower(u.email) = who;
    if v_user is not null then select p.name into v_name from public.profiles p where p.id = v_user; end if;
  else
    raise exception 'Type an email or @username';
  end if;

  if v_user = uid then raise exception 'You can''t be your own editor'; end if;

  select i.id into inv from public.invites i
  where i.project_id = p_project and lower(i.email) = v_email and i.status = 'pending';
  if inv is null then
    insert into public.invites (project_id, email, editor_key, invited_by, status)
    values (p_project, v_email, v_user::text, uid, 'pending')
    returning id into inv;
  end if;

  if v_user is not null then
    update public.projects
    set editor_keys = array_prepend(v_user::text, array_remove(array_remove(editor_keys, v_user::text), 'E'))
    where id = p_project;
  end if;

  return jsonb_build_object('invite_id', inv, 'editor_id', v_user, 'name', coalesce(nullif(v_name, ''), v_email));
end;
$$;
revoke execute on function public.invite_editor(uuid, text) from public, anon;
grant execute on function public.invite_editor(uuid, text) to authenticated;

-- ── 2. one role, the one you picked ────────────────────────────────
alter table public.profiles add column if not exists roles text[] not null default '{}';
-- Accounts made before 020 keep the view they're in now (fix them by hand if that's wrong).
update public.profiles set roles = array[role] where roles = '{}' and onboarded_at is not null;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := nullif(trim(new.raw_user_meta_data ->> 'name'), '');
  v_role text := new.raw_user_meta_data ->> 'role';
begin
  insert into public.profiles (id, name, role, roles, onboarded_at)
  values (
    new.id,
    coalesce(v_name, ''),
    case when v_role = 'editor' then 'editor' else 'creator' end,
    case when v_role in ('creator', 'editor') then array[v_role] else '{}' end,
    case when v_name is not null and v_role in ('creator', 'editor') then now() end
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- The view you're in must be one you have (the demo account has both). Setting up your
-- profile the first time sets your one role.
create or replace function private.role_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_demo boolean;
begin
  select exists (select 1 from auth.users u join private.demo_accounts d on d.email = lower(u.email) where u.id = new.id)
    into v_demo;
  if v_demo then
    new.roles := array['creator', 'editor'];
    return new;
  end if;
  if tg_op = 'UPDATE' and new.roles is distinct from old.roles and coalesce(current_setting('duoreels.add_role', true), '') <> 'on'
     and cardinality(old.roles) > 0 then
    new.roles := old.roles;  -- roles change only through add_my_role()
  end if;
  if cardinality(new.roles) = 0 and new.onboarded_at is not null then
    new.roles := array[new.role];
  end if;
  if cardinality(new.roles) > 0 and not (new.role = any (new.roles)) then
    new.role := new.roles[1];
  end if;
  return new;
end $$;
drop trigger if exists profiles_role_check on public.profiles;
create trigger profiles_role_check before insert or update on public.profiles
  for each row execute function private.role_check();

create or replace function public.add_my_role(p_role text)
returns text[] language plpgsql security definer set search_path = '' as $$
declare r text[];
begin
  if p_role not in ('creator', 'editor') then raise exception 'Unknown role'; end if;
  perform set_config('duoreels.add_role', 'on', true);
  update public.profiles
  set roles = (select array_agg(distinct x) from unnest(roles || p_role) x)
  where id = (select auth.uid())
  returning roles into r;
  return r;
end $$;
revoke execute on function public.add_my_role(text) from public, anon;
grant execute on function public.add_my_role(text) to authenticated;

-- ── 3. prices with cents ───────────────────────────────────────────
alter table public.projects alter column price type numeric(10, 2) using price::numeric(10, 2);
alter table public.projects drop constraint if exists projects_price_check;
alter table public.projects add constraint projects_price_check check (price is null or (price >= 0 and price <= 99999.99));
alter table public.projects drop constraint if exists projects_rounds_check;
alter table public.projects add constraint projects_rounds_check check (rounds >= 1 and rounds <= 20);

-- ── 4. updates the other person sees ───────────────────────────────
alter table public.activity add column if not exists audience text not null default 'self'
  check (audience in ('self', 'members'));

drop policy if exists "Own activity" on public.activity;
drop policy if exists "Own activity, and what teammates post" on public.activity;
create policy "Own activity, and what teammates post" on public.activity
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (audience = 'members' and project_id is not null and public.is_project_member(project_id))
  );
drop policy if exists "Write your own activity" on public.activity;
create policy "Write your own activity" on public.activity
  for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "Mark activity read" on public.activity;
create policy "Mark activity read" on public.activity
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    or (audience = 'members' and project_id is not null and public.is_project_member(project_id))
  )
  with check (
    owner_id = (select auth.uid())
    or (audience = 'members' and project_id is not null and public.is_project_member(project_id))
  );
drop policy if exists "Delete your own activity" on public.activity;
create policy "Delete your own activity" on public.activity
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Someone else's row: only "unread" may change.
create or replace function private.activity_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.owner_id <> (select auth.uid()) and (to_jsonb(new) - 'unread') <> (to_jsonb(old) - 'unread') then
    raise exception 'Only the read state can change';
  end if;
  return new;
end $$;
drop trigger if exists activity_guard on public.activity;
create trigger activity_guard before update on public.activity
  for each row execute function private.activity_guard();

-- ── 5. ticking notes ───────────────────────────────────────────────
drop policy if exists "Members tick notes" on public.notes;
create policy "Members tick notes" on public.notes
  for update to authenticated
  using (public.is_project_member((select v.project_id from public.versions v where v.id = version_id)))
  with check (public.is_project_member((select v.project_id from public.versions v where v.id = version_id)));

-- Not your note: only done / the reply may change.
create or replace function private.note_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.author_id is distinct from (select auth.uid())
     and (to_jsonb(new) - 'done' - 'reply_text' - 'reply_by_key') <> (to_jsonb(old) - 'done' - 'reply_text' - 'reply_by_key') then
    raise exception 'You can only tick or reply to someone else''s note';
  end if;
  return new;
end $$;
drop trigger if exists notes_guard on public.notes;
create trigger notes_guard before update on public.notes
  for each row execute function private.note_guard();

-- ── 6. live updates ────────────────────────────────────────────────
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['projects', 'versions', 'notes', 'activity', 'project_members', 'invites', 'messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
-- Deletes and "done"/"unread" changes carry the whole old row, so screens can drop/patch them.
alter table public.notes replica identity full;
alter table public.versions replica identity full;
alter table public.project_members replica identity full;
