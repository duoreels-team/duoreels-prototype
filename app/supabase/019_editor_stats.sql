-- 019 · Real numbers on the editor's Marketplace page
--
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run twice. Run after 018.
--
--  • editor_visits: a creator opening a real editor's page counts as one visit a day.
--  • my_editor_stats(): for the editor view's Marketplace — creators who saw you this week
--    (and per day for the 7 bars), how many saved you, invites waiting for you, and who
--    viewed you (name, photo, when, saved you or not). Only counts; never anyone's email.
--  • Creators who saved you can now be messaged by you (they showed interest).

create table if not exists public.editor_visits (
  editor_id  uuid not null references public.profiles (id) on delete cascade,
  visitor_id uuid not null references public.profiles (id) on delete cascade,
  day        date not null default current_date,
  visited_at timestamptz not null default now(),
  primary key (editor_id, visitor_id, day),
  check (editor_id <> visitor_id)
);
alter table public.editor_visits enable row level security;
revoke all on public.editor_visits from anon, authenticated;  -- only through the functions below

-- ── a creator opened your page ───────────────────────────────────
create or replace function public.log_editor_visit(p_editor uuid)
returns void language sql security definer set search_path = ''
as $$
  insert into public.editor_visits (editor_id, visitor_id)
  select p_editor, (select auth.uid())
  where (select auth.uid()) is not null
    and (select auth.uid()) <> p_editor
    and exists (select 1 from public.editor_pages e where e.owner_id = p_editor)
  on conflict (editor_id, visitor_id, day) do update set visited_at = now();
$$;
revoke execute on function public.log_editor_visit(uuid) from public, anon;
grant execute on function public.log_editor_visit(uuid) to authenticated;

-- ── your numbers ─────────────────────────────────────────────────
create or replace function public.my_editor_stats()
returns jsonb language sql stable security definer set search_path = ''
as $$
  with me as (select (select auth.uid()) as id),
  v as (select x.* from public.editor_visits x, me where x.editor_id = me.id and x.day > current_date - 7)
  select jsonb_build_object(
    'week', (select count(distinct visitor_id) from v),
    'bars', (select jsonb_agg((select count(*) from v where v.day = d::date) order by d)
             from generate_series(current_date - 6, current_date, interval '1 day') d),
    'saved', (select count(*) from public.saved_editors s, me where s.editor_key = me.id::text),
    'invites', (select count(*) from public.invites i, me where i.editor_key = me.id::text and i.status = 'pending'),
    'viewers', coalesce((
      select jsonb_agg(w order by w.at desc) from (
        select p.id, p.name, p.avatar_url, max(x.visited_at) as at,
               exists (select 1 from public.saved_editors s where s.owner_id = p.id and s.editor_key = (select id from me)::text) as saved
        from v x join public.profiles p on p.id = x.visitor_id
        group by p.id, p.name, p.avatar_url
        order by max(x.visited_at) desc
        limit 30) w), '[]'::jsonb))
  from me where me.id is not null;
$$;
revoke execute on function public.my_editor_stats() from public, anon;
grant execute on function public.my_editor_stats() to authenticated;

-- ── messaging: also a creator who saved you ──────────────────────
create or replace function private.can_dm(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select a is not null and b is not null and a <> b and (
    exists (select 1 from public.editor_pages e where e.owner_id = b and e.open_for_work)
    or exists (select 1 from public.dms d where d.sender_id = b and d.recipient_id = a)
    or exists (select 1 from public.saved_editors s where s.owner_id = b and s.editor_key = a::text)
    or exists (
      select 1 from public.project_members x join public.project_members y on y.project_id = x.project_id
      where x.user_id = a and y.user_id = b)
    or exists (
      select 1 from public.projects p join public.project_members m on m.project_id = p.id
      where (p.owner_id = a and m.user_id = b) or (p.owner_id = b and m.user_id = a))
  );
$$;
revoke execute on function private.can_dm(uuid, uuid) from public, anon, authenticated;
