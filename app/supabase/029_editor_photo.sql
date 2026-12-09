-- 029 · The editor view has its own photo.
-- profiles.avatar_url stays the creator photo; profiles.editor_avatar_url is the editor one.
-- Changing one never changes the other. Everyone keeps today's photo in both to start.
-- Marketplace shows the editor photo. Run after 028. Safe to run more than once.

alter table public.profiles add column if not exists editor_avatar_url text;

-- Start both the same (only where the editor one was never set).
update public.profiles set editor_avatar_url = avatar_url
where editor_avatar_url is null and avatar_url is not null;

-- Same as 028, but the photo is the editor one.
create or replace function public.market_editors()
returns table (
  id uuid, name text, avatar_url text, city text, headline text, reply_time text,
  tags text[], packages jsonb, reels jsonb, plan text, top boolean, joined_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name, p.editor_avatar_url, p.city, e.headline, e.reply_time,
         e.tags, e.packages, e.reels, e.plan,
         coalesce(e.top_until > now(), false), p.created_at
  from public.editor_pages e
  join public.profiles p on p.id = e.owner_id
  where (select auth.uid()) is not null
    and e.open_for_work
    and jsonb_array_length(e.packages) > 0
    and coalesce(btrim(p.name), '') <> ''
    and coalesce(btrim(e.headline), '') <> ''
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
