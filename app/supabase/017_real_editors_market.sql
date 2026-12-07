-- 017 · Real editors in the Marketplace; sample editors only for the demo account
--
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run twice. Run after 016.
--
--  • Leo, Sara and Jon (the prototype's editors) and their reviews: only the demo account
--    sees them now. Everyone else's Marketplace shows real editors only.
--  • market_editors(): every real editor whose page is ready — "Open for work" on and at
--    least one package (editor_pages, 016). Shows name, photo, city, headline, reply time,
--    tags, packages and reels. Never their email.
--  • invite_market_editor(): a creator invites a real editor to one of their projects.
--    The invite goes to the editor's email (the server looks it up; the creator never sees it)
--    and the invite email is sent the usual way (013).
--  • invite_for_me(): the invited editor opens the invite and sees the project before joining.
--  • saved_editors: can hold real editors too (it only took sample letters before).

-- ── sample editors and reviews: demo account only ─────────────────
drop policy if exists "Everyone signed in sees editors" on public.editors;
drop policy if exists "Real editors, or samples for the demo account" on public.editors;
create policy "Real editors, or samples for the demo account" on public.editors
  for select to authenticated using (not is_sample or public.is_demo_account());

drop policy if exists "Everyone signed in sees reviews" on public.editor_reviews;
drop policy if exists "Reviews of real editors, or samples for the demo account" on public.editor_reviews;
create policy "Reviews of real editors, or samples for the demo account" on public.editor_reviews
  for select to authenticated using (
    public.is_demo_account()
    or exists (select 1 from public.editors e where e.key = editor_key and not e.is_sample)
  );

-- ── real editors ────────────────────────────────────────────────
create or replace function public.market_editors()
returns table (
  id uuid, name text, avatar_url text, city text, headline text, reply_time text,
  tags text[], packages jsonb, reels jsonb, plan text, top boolean, joined_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name, p.avatar_url, p.city, e.headline, e.reply_time,
         e.tags, e.packages, e.reels, e.plan,
         coalesce(e.top_until > now(), false), p.created_at
  from public.editor_pages e
  join public.profiles p on p.id = e.owner_id
  where (select auth.uid()) is not null
    and e.open_for_work
    and jsonb_array_length(e.packages) > 0
    and not exists (
      select 1 from auth.users u join private.demo_accounts d on d.email = lower(u.email)
      where u.id = e.owner_id
    )
  order by coalesce(e.top_until > now(), false) desc,
           (e.plan = 'svip') desc, (e.plan = 'vip') desc,
           e.updated_at desc;
$$;
revoke execute on function public.market_editors() from public, anon;
grant execute on function public.market_editors() to authenticated;

-- ── invite a real editor to your project ─────────────────────────
create or replace function public.invite_market_editor(p_project uuid, p_editor uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  to_email text;
  inv uuid;
begin
  if uid is null then raise exception 'You need to be signed in'; end if;
  if p_editor = uid then raise exception 'That is you'; end if;
  if not public.is_project_owner(p_project) then raise exception 'Not your project'; end if;
  if not exists (select 1 from public.editor_pages e where e.owner_id = p_editor and e.open_for_work) then
    raise exception 'This editor isn''t taking work right now';
  end if;

  select lower(u.email) into to_email from auth.users u where u.id = p_editor;
  if to_email is null then raise exception 'Editor not found'; end if;

  select i.id into inv from public.invites i
  where i.project_id = p_project and lower(i.email) = to_email and i.status = 'pending';
  if inv is null then
    insert into public.invites (project_id, email, editor_key, invited_by, status)
    values (p_project, to_email, p_editor::text, uid, 'pending')
    returning id into inv;
  end if;

  update public.projects
  set editor_keys = array_prepend(p_editor::text, array_remove(array_remove(editor_keys, p_editor::text), 'E'))  -- 'E' = no editor yet
  where id = p_project;
  return inv;
end;
$$;
revoke execute on function public.invite_market_editor(uuid, uuid) from public, anon;
grant execute on function public.invite_market_editor(uuid, uuid) to authenticated;

-- ── the invited editor looks at the invite before joining ────────
create or replace function public.invite_for_me(p_invite uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'project_id', i.project_id, 'editor_key', i.editor_key, 'status', i.status,
    'project', jsonb_build_object(
      'name', p.name, 'type', p.type, 'brief', p.brief, 'price', p.price, 'rounds', p.rounds,
      'first_cut_at', p.first_cut_at, 'due_date', p.due_date, 'upfront_percent', p.upfront_percent),
    'creator', jsonb_build_object('name', c.name, 'avatar_url', c.avatar_url))
  from public.invites i
  join public.projects p on p.id = i.project_id
  left join public.profiles c on c.id = coalesce(i.invited_by, p.owner_id)
  where i.id = p_invite
    and (lower(i.email) = lower((select auth.jwt()) ->> 'email') or public.is_project_member(i.project_id));
$$;
revoke execute on function public.invite_for_me(uuid) from public, anon;
grant execute on function public.invite_for_me(uuid) to authenticated;

-- ── saved editors: real ones too ────────────────────────────────
alter table public.saved_editors drop constraint if exists saved_editors_editor_key_fkey;

-- ── the invited editor can say no (delete the invite sent to their email) ──
drop policy if exists "Invited person declines" on public.invites;
create policy "Invited person declines" on public.invites
  for delete to authenticated
  using (status = 'pending' and lower(email) = lower((select auth.jwt()) ->> 'email'));
