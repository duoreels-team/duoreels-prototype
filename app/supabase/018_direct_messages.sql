-- 018 · Real direct messages between two people
--
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run twice. Run after 017.
--
--  • A creator finds a real editor in the Marketplace and messages them. The editor sees
--    it in Messages (editor view) and replies. Both sides see new messages right away.
--  • Only the two people in a chat can read it. Messages are sent through send_dm(), which
--    checks you're allowed: the editor is open for work, they've messaged you before, or
--    you share a project. No one can message just anyone.
--  • The demo account's sample chats (public.messages) are untouched.

create table if not exists public.dms (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body         text not null check (length(btrim(body)) between 1 and 2000),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> recipient_id)
);
create index if not exists dms_sender on public.dms (sender_id, recipient_id, created_at);
create index if not exists dms_recipient on public.dms (recipient_id, sender_id, created_at);

alter table public.dms enable row level security;
revoke all on public.dms from anon, authenticated;
grant select on public.dms to authenticated;  -- read only; writes go through the functions below

drop policy if exists "The two people in a chat see it" on public.dms;
create policy "The two people in a chat see it" on public.dms
  for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));

-- ── who may message whom ─────────────────────────────────────────
create or replace function private.can_dm(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select a is not null and b is not null and a <> b and (
    exists (select 1 from public.editor_pages e where e.owner_id = b and e.open_for_work)
    or exists (select 1 from public.dms d where d.sender_id = b and d.recipient_id = a)
    or exists (
      select 1 from public.project_members x join public.project_members y on y.project_id = x.project_id
      where x.user_id = a and y.user_id = b)
    or exists (
      select 1 from public.projects p join public.project_members m on m.project_id = p.id
      where (p.owner_id = a and m.user_id = b) or (p.owner_id = b and m.user_id = a))
  );
$$;
revoke execute on function private.can_dm(uuid, uuid) from public, anon, authenticated;

-- ── send ─────────────────────────────────────────────────────────
create or replace function public.send_dm(p_to uuid, p_body text)
returns public.dms language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  b text := btrim(coalesce(p_body, ''));
  r public.dms;
begin
  if uid is null then raise exception 'You need to be signed in'; end if;
  if b = '' then raise exception 'Empty message'; end if;
  if length(b) > 2000 then raise exception 'Message is too long'; end if;
  if not private.can_dm(uid, p_to) then raise exception 'You can''t message this person yet'; end if;
  if (select count(*) from public.dms d where d.sender_id = uid and d.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Slow down · try again in a minute';
  end if;
  insert into public.dms (sender_id, recipient_id, body) values (uid, p_to, b) returning * into r;
  return r;
end;
$$;
revoke execute on function public.send_dm(uuid, text) from public, anon;
grant execute on function public.send_dm(uuid, text) to authenticated;

-- ── mark a chat read ─────────────────────────────────────────────
create or replace function public.dm_mark_read(p_other uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.dms set read_at = now()
  where recipient_id = (select auth.uid()) and sender_id = p_other and read_at is null;
$$;
revoke execute on function public.dm_mark_read(uuid) from public, anon;
grant execute on function public.dm_mark_read(uuid) to authenticated;

-- ── my chats: one row per person, newest message, unread count ────
create or replace function public.dm_threads()
returns table (other uuid, name text, avatar_url text, body text, from_me boolean,
               created_at timestamptz, unread int, started_by_me boolean)
language sql stable security definer set search_path = ''
as $$
  with mine as (
    select d.*, (d.sender_id = (select auth.uid())) as mine_flag,
           case when d.sender_id = (select auth.uid()) then d.recipient_id else d.sender_id end as who
    from public.dms d
    where (select auth.uid()) in (d.sender_id, d.recipient_id)
  )
  select distinct on (m.who)
         m.who, p.name, p.avatar_url, m.body, m.mine_flag, m.created_at,
         (select count(*)::int from mine u where u.who = m.who and not u.mine_flag and u.read_at is null),
         (select f.mine_flag from mine f where f.who = m.who order by f.created_at limit 1)
  from mine m join public.profiles p on p.id = m.who
  order by m.who, m.created_at desc;
$$;
revoke execute on function public.dm_threads() from public, anon;
grant execute on function public.dm_threads() to authenticated;

-- ── one chat: the other person's name/photo and every message ─────
create or replace function public.dm_thread(p_other uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null or uid = p_other then return null; end if;
  if not (private.can_dm(uid, p_other) or exists (
    select 1 from public.dms d where d.sender_id = uid and d.recipient_id = p_other)) then
    return null;
  end if;
  return (
    select jsonb_build_object(
      'name', p.name, 'avatar_url', p.avatar_url,
      'msgs', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'from_me', d.sender_id = uid, 'body', d.body, 'created_at', d.created_at) order by d.created_at)
        from public.dms d
        where (d.sender_id = uid and d.recipient_id = p_other) or (d.sender_id = p_other and d.recipient_id = uid)), '[]'::jsonb))
    from public.profiles p where p.id = p_other);
end;
$$;
revoke execute on function public.dm_thread(uuid) from public, anon;
grant execute on function public.dm_thread(uuid) to authenticated;

-- ── live: new messages arrive without refreshing ─────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dms') then
    alter publication supabase_realtime add table public.dms;
  end if;
end $$;
