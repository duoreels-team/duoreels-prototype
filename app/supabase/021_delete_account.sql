-- 021 · Delete account (Apple 5.1.1(v)) and Download my data
--
-- Supabase → SQL Editor → New query → paste all of this → Run. Safe to run twice. Run after 020.
--
-- What happens when someone deletes their account (Edge Function delete-account):
--  • Gone: their projects (with versions, notes, footage, files), their own updates, chats they
--    were in, their editor page, saved editors, templates, AI usage, their profile.
--  • Kept, on other people's projects: the versions they uploaded, notes they wrote and the
--    updates the other person sees ("Leo uploaded v2"). They show as "Deleted user":
--    every place that named them by account id now says 'X' (the app's "Deleted user").
--  • Done by a trigger on profiles, so it also works when an account is deleted in the dashboard.
--
--  1. private.is_demo(uid): is this account the team's demo account? (private.demo_accounts, 016)
--  2. activity keeps the other person's copy: owner_id may be empty (on delete set null).
--  3. activity_guard / note_guard: server-side changes (no signed-in person, e.g. the delete
--     itself) may rename the author; nobody else can edit a deleted person's row.
--  4. private.forget_deleted_user(): the trigger that turns their id into 'X'.
--  5. public.delete_account_prepare(uid): service role only. Refuses the demo account and clears
--     invites sent to their email (the email is only readable before auth.users goes).

-- ── 1. demo check by id ────────────────────────────────────────────
create schema if not exists private;

create or replace function private.is_demo(uid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    join private.demo_accounts d on d.email = lower(u.email)
    where u.id = uid
  );
$$;
revoke execute on function private.is_demo(uuid) from public, anon, authenticated;

-- ── 2. activity rows outlive the person who wrote them ─────────────
alter table public.activity alter column owner_id drop not null;
alter table public.activity drop constraint if exists activity_owner_id_fkey;
alter table public.activity add constraint activity_owner_id_fkey
  foreign key (owner_id) references public.profiles (id) on delete set null;

-- ── 3. guards: only the server may rewrite someone else's row ──────
create or replace function private.activity_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null
     and old.owner_id is distinct from (select auth.uid())
     and (to_jsonb(new) - 'unread') <> (to_jsonb(old) - 'unread') then
    raise exception 'Only the read state can change';
  end if;
  return new;
end $$;

create or replace function private.note_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null
     and old.author_id is distinct from (select auth.uid())
     and (to_jsonb(new) - 'done' - 'reply_text' - 'reply_by_key') <> (to_jsonb(old) - 'done' - 'reply_text' - 'reply_by_key') then
    raise exception 'You can only tick or reply to someone else''s note';
  end if;
  return new;
end $$;

-- ── 4. "Deleted user" on other people's projects ───────────────────
create or replace function private.forget_deleted_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text := old.id::text;
begin
  -- Their own updates nobody else sees.
  delete from public.activity where owner_id = old.id and audience = 'self';
  -- Everywhere their account id names them: 'X' = "Deleted user".
  update public.activity set by_key = 'X' where by_key = k;
  update public.projects set editor_keys = array_replace(editor_keys, k, 'X')
    where k = any (editor_keys) and owner_id <> old.id;
  update public.versions set by_key = 'X' where by_key = k;
  update public.notes set by_key = 'X' where by_key = k;
  update public.notes set reply_by_key = 'X' where reply_by_key = k;
  update public.projects set editor_key = 'X' where editor_key = k and owner_id <> old.id;
  update public.invites set editor_key = 'X' where editor_key = k;
  delete from public.saved_editors where editor_key = k;
  delete from public.messages where editor_key = k;
  return old;
end $$;
drop trigger if exists profiles_forget_deleted on public.profiles;
create trigger profiles_forget_deleted before delete on public.profiles
  for each row execute function private.forget_deleted_user();

-- ── 5. called by the delete-account Edge Function (service role) ───
create or replace function public.delete_account_prepare(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_email text;
begin
  if p_uid is null then raise exception 'no user'; end if;
  if private.is_demo(p_uid) then
    return jsonb_build_object('ok', false, 'code', 'demo');
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = p_uid;

  if v_email is not null then
    -- Invites still waiting for them on other people's projects.
    delete from public.invites i
      where i.status = 'pending' and lower(i.email) = v_email
        and not exists (select 1 from public.projects p where p.id = i.project_id and p.owner_id = p_uid);
    -- Invites they accepted stay (the project shows its editor), without their email.
    update public.invites i
      set email = 'deleted-' || i.id::text || '@deleted.invalid'
      where lower(i.email) = v_email;
  end if;

  -- Files they uploaded to other people's projects stay with that project; let go of the owner
  -- so deleting the login can't be blocked by storage. (Tolerant: storage may refuse.)
  begin
    update storage.objects o set owner = null, owner_id = null
      where (o.owner = p_uid or o.owner_id = p_uid::text);
  exception when others then
    raise notice 'storage owners not cleared: %', sqlerrm;
  end;

  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.delete_account_prepare(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_prepare(uuid) to service_role;

-- ── 6. Sign in with Apple token (private.apple_tokens, made by a later migration) ─
-- The Edge Function can't read the private schema directly; this hands it the refresh token
-- to revoke at Apple, or null when there is none (or the table doesn't exist yet).
create or replace function public.delete_account_apple_token(p_uid uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_token text;
begin
  if to_regclass('private.apple_tokens') is null then return null; end if;
  execute 'select refresh_token from private.apple_tokens where user_id = $1 limit 1' into v_token using p_uid;
  return v_token;
end;
$$;
revoke execute on function public.delete_account_apple_token(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_apple_token(uuid) to service_role;
