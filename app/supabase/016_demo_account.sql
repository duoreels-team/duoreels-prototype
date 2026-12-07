-- 016 · Demo content only for the demo account
--
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run twice. Run after 015.
--
--  • private.demo_accounts: the ONE place that says which email is the team's demo account
--    (duoreels.app@gmail.com). Add or remove a row here to change it; nothing in the app.
--  • public.is_demo_account(): true only when the signed-in person is one of those emails.
--    The app asks this once after sign-in to decide whether to show demo content.
--  • add_sample_projects() / add_sample_details(): do nothing for every other account,
--    so a new email starts with an empty workspace.
--  • editor_pages: the editor view's own page and plan, saved per person (was only in memory).

-- ── which email is the demo account ──────────────────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.demo_accounts (
  email text primary key check (email = lower(email))
);
revoke all on private.demo_accounts from public, anon, authenticated;
insert into private.demo_accounts (email) values ('duoreels.app@gmail.com') on conflict do nothing;

create or replace function public.is_demo_account()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    join private.demo_accounts d on d.email = lower(u.email)
    where u.id = (select auth.uid())
  );
$$;
revoke execute on function public.is_demo_account() from public, anon;
grant execute on function public.is_demo_account() to authenticated;

-- ── seeding: demo account only ───────────────────────────────
create or replace function public.add_sample_projects()
returns int language plpgsql security definer set search_path = ''
as $$
declare
  uid  uuid := auth.uid();
  mon  date := date_trunc('week', current_date)::date;  -- this week's Monday
  t0   timestamptz := now();
  n    int;
begin
  if uid is null then
    raise exception 'You need to be signed in';
  end if;

  -- Demo content is only for the team's demo account. Everyone else starts empty.
  if not public.is_demo_account() then
    return 0;
  end if;

  -- Only the first time.
  update public.profiles set samples_added_at = now()
  where id = uid and samples_added_at is null;
  if not found then
    return 0;
  end if;

  insert into public.projects (owner_id, is_sample, name, type, cover_image, editor_keys,
    status, round, rounds, current_version, turn, new_version, asks_extra_day,
    unread_messages, due_date, price, duration_seconds, done_kind, finished_at, created_at)
  select uid, true, s.name, s.type, 'sample:' || s.img, s.eds,
    s.status, s.round, 3, s.v, s.turn, s.newv, s.asks,
    s.unread, mon + s.due_in, s.price, s.dur, s.kind, s.fin,
    t0 - make_interval(secs => s.ord)   -- keeps the prototype's order (newest first)
  from (values
    -- ord, name, type, img, editors, status, round, v, turn, newV, asks, unread, due (days after Mon), price, dur, done kind, finished
    ( 1, 'Morning routine',      'Vlog',         'mr',   '{L}'::text[],     'in_progress', 2, 3, 'me',   true,  false, 0, 5,    75,  84,  null,       null::date),
    ( 2, 'Café opening',         'Food',         'cafe', '{L}',             'in_progress', 1, 1, 'me',   false, true,  0, 4,    120, 112, null,       null),
    ( 3, 'Product unboxing',     'Product',      'pu',   '{J,F,K}',         'in_progress', 2, 2, 'them', false, false, 0, 0,    90,  67,  null,       null),
    ( 4, 'Wedding teaser',       'Vlog',         'wed',  '{L}',             'in_progress', 1, 0, 'them', false, false, 0, 4,    150, 138, null,       null),
    ( 5, 'Gym promo',            'Product',      'gym',  '{J}',             'in_progress', 3, 3, 'them', false, false, 0, 4,    60,  49,  null,       null),
    ( 6, 'Sunday reset',         'Vlog',         's08',  '{L}',             'in_progress', 1, 0, 'me',   false, false, 2, 0,    60,  76,  null,       null),
    ( 7, 'Monthly favorites',    'Product',      's24',  '{J}',             'in_progress', 2, 1, 'them', false, false, 0, 1,    75,  103, null,       null),
    ( 8, 'Latte afternoon',      'Vlog',         'c1',   '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 95,  'posted',   date '2026-10-30'),
    ( 9, 'Market day',           'Vlog',         'c2',   '{L}',             'done',        3, 2, 'them', false, false, 0, null, null, 71,  'posted',   date '2026-10-21'),
    (10, 'Picnic with Mochi',    'Vlog',         'c3',   '{J}',             'done',        3, 3, 'them', false, false, 0, null, null, 126, 'done',     date '2026-10-12'),
    (11, 'Rainy night walk',     'Travel',       'c4',   '{L}',             'done',        3, 2, 'them', false, false, 0, null, null, 58,  'posted',   date '2026-10-02'),
    (12, 'Waking up slow',       'Vlog',         's01',  '{S}',             'done',        3, 2, 'them', false, false, 0, null, null, 62,  'posted',   date '2026-10-28'),
    (13, 'Skincare routine',     'Talking head', 's02',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 88,  'done',     date '2026-10-24'),
    (14, 'Journal with me',      'Vlog',         's04',  '{J}',             'done',        3, 2, 'them', false, false, 0, null, null, 145, 'posted',   date '2026-10-19'),
    (15, 'Window seat',          'Vlog',         's07',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 97,  'posted',   date '2026-10-15'),
    (16, 'Couch day with Mochi', 'Vlog',         's10',  '{J}',             'done',        3, 2, 'them', false, false, 0, null, null, 54,  'done',     date '2026-10-09'),
    (17, 'Unboxing day',         'Product',      's11',  '{S}',             'done',        3, 3, 'them', false, false, 0, null, null, 118, 'posted',   date '2026-10-04'),
    (18, 'Desk setup tour',      'Product',      's13',  '{L}',             'done',        3, 2, 'them', false, false, 0, null, null, 83,  'posted',   date '2026-09-30'),
    (19, 'Garden wedding',       'Vlog',         's14',  '{J}',             'done',        3, 3, 'them', false, false, 0, null, null, 171, 'done',     date '2026-09-26'),
    (20, 'Dance floor',          'Vlog',         's16',  '{L}',             'done',        3, 2, 'them', false, false, 0, null, null, 69,  'posted',   date '2026-09-22'),
    (21, 'Gym check-in',         'Vlog',         's17',  '{J}',             'done',        3, 3, 'them', false, false, 0, null, null, 92,  'posted',   date '2026-09-18'),
    (22, 'Pilates class',        'Vlog',         's19',  '{S}',             'done',        3, 2, 'them', false, false, 0, null, null, 108, 'done',     date '2026-09-14'),
    (23, 'Morning run',          'Vlog',         's20',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 47,  'posted',   date '2026-09-10'),
    (24, 'Grocery run',          'Food',         's21',  '{J}',             'done',        3, 2, 'them', false, false, 0, null, null, 131, 'posted',   date '2026-09-06'),
    (25, 'Serum review',         'Talking head', 's25',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 79,  'done',     date '2026-09-02'),
    (26, 'Lipstick try-on',      'Talking head', 's26',  '{J}',             'done',        3, 2, 'them', false, false, 0, null, null, 64,  'posted',   date '2026-08-29'),
    (27, 'Pasta night',          'Food',         's27',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 114, 'posted',   date '2026-09-20'),
    (28, 'Night reading',        'Vlog',         's28',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 73,  'posted',   date '2026-09-14'),
    (29, 'Golden hour',          'Travel',       's30',  '{L}',             'done',        3, 3, 'them', false, false, 0, null, null, 156, 'posted',   date '2026-09-08')
  ) as s(ord, name, type, img, eds, status, round, v, turn, newv, asks, unread, due_in, price, dur, kind, fin);

  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.add_sample_projects() from public, anon;
grant execute on function public.add_sample_projects() to authenticated;

create or replace function public.add_sample_details(uid uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  t0 timestamptz := now();
begin
  -- Only the demo account (the email is checked here too, not only in add_sample_projects).
  if not exists (select 1 from auth.users u join private.demo_accounts d on d.email = lower(u.email) where u.id = uid) then
    return;
  end if;
  update public.profiles set sample_details_at = now()
  where id = uid and sample_details_at is null and samples_added_at is not null;
  if not found then
    return;
  end if;

  insert into public.versions (project_id, number, video_path, uploaded_by, duration_seconds, thumb_path, media_kind, by_key, created_at)
  select p.id, g.n,
    'sample:' || case when p.cover_image = 'sample:mr' then 'player' else substr(p.cover_image, 8) end,
    uid, p.duration_seconds,
    'sample:' || case when p.cover_image = 'sample:mr' then 'player' else substr(p.cover_image, 8) end,
    'image', p.editor_keys[1],
    t0 - make_interval(days => (p.current_version - g.n) * 5)
  from public.projects p
  cross join lateral generate_series(1, p.current_version) as g(n)
  where p.owner_id = uid and p.is_sample and p.current_version > 0
  on conflict (project_id, number) do nothing;

  insert into public.activity (owner_id, project_id, by_key, title, body, tag, tag_tone, action, unread, created_at)
  select uid, (select id from public.projects where owner_id = uid and is_sample and name = a.proj limit 1),
    a.by_key, a.title, a.body, a.tag, a.tone, a.action, a.unread, t0 - a.ago
  from (values
    ('L', 'Morning routine',  'Leo uploaded v3',             'v3 is up. Tightened the intro and swapped the music.', 'NEW V3 · REVIEW', 'violet', 'review', true,  interval '2 hours'),
    ('L', 'Café opening',     'Leo asks for 1 more day',     'Could I have one more day for the colour pass?',        'REPLY BY ' || to_char(date_trunc('week', current_date)::date + 4, 'FMMM.FMDD'), 'yellow', 'ask', true, interval '3 hours'),
    ('S', null,               'Sara Kim',                    'Yes, I can do 2 days for $75.',                         null, null, 'thread', true,  interval '5 hours'),
    ('J', 'Product unboxing', 'Jon started editing',         'Started editing. First cut by Mon.',                    null, null, 'review', false, interval '1 day'),
    ('L', 'Wedding teaser',   'Leo sent 2 questions',        'Two quick questions about the vows part.',              null, null, 'review', false, interval '2 days'),
    ('M', 'Latte afternoon',  'You approved Latte afternoon','You approved it · $45 released to Leo',                 'DONE', 'grey', 'review', false, interval '24 days')
  ) as a(by_key, proj, title, body, tag, tone, action, unread, ago);

  insert into public.messages (owner_id, editor_key, from_me, body, created_at) values
    (uid, 'L', false, 'Hey Maya! Got the footage, starting tonight.', t0 - interval '3 days'),
    (uid, 'L', true,  'Amazing, thank you 🙏',                        t0 - interval '3 days' + interval '2 minutes'),
    (uid, 'L', false, 'Sent you my storefront link.',                  t0 - interval '3 days' + interval '5 minutes'),
    (uid, 'S', false, 'Yes, I can do 2 days for $75.',                 t0 - interval '5 hours'),
    (uid, 'J', false, 'You hired Jon · Product unboxing',              t0 - interval '1 day');
end;
$$;

revoke execute on function public.add_sample_details(uuid) from public, anon, authenticated;


-- ── editor view: my page and editor plan, saved per person ───────
-- Was kept only in the phone's memory (lib/ed-state.ts), shared by whoever signed in.
create table if not exists public.editor_pages (
  owner_id       uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  plan           text not null default 'free' check (plan in ('free', 'vip', 'svip')),
  top_until      timestamptz,                        -- "Top for 7 days"
  open_for_work  boolean not null default true,
  headline       text not null default '',
  reply_time     text not null default '',
  tags           text[] not null default '{}',
  packages       jsonb not null default '[]',        -- [["Short","≤ 60 s · 2 rounds",60], …]
  reels          jsonb not null default '[]',        -- [{"img":"https://…/avatars/<you>/reels/…jpg","dur":"0:42"}, …]
  asked          text[] not null default '{}',       -- projects you asked to show in your reels
  read_chats     text[] not null default '{}',       -- chats you have opened
  updated_at     timestamptz not null default now()
);

alter table public.editor_pages enable row level security;
revoke all on public.editor_pages from anon;
grant select, insert, update, delete on public.editor_pages to authenticated;
drop policy if exists "Own editor page" on public.editor_pages;
create policy "Own editor page" on public.editor_pages for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Your page, made the first time you ask. A new account gets an empty page;
-- the demo account gets the sample page (Leo's headline, packages and reels).
create or replace function public.my_editor_page()
returns public.editor_pages language plpgsql security invoker set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  page public.editor_pages;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select * into page from public.editor_pages where owner_id = uid;
  if found then return page; end if;
  if public.is_demo_account() then
    insert into public.editor_pages (owner_id, headline, reply_time, packages, reels)
    values (uid, 'Short-form editor · Reels, vlogs', 'Usually within 1–2 h',
      '[["Short","≤ 60 s · 2 rounds",60],["Long","1–5 min · 3 rounds",140]]',
      '[{"img":"rL1","dur":"0:42"},{"img":"rL2","dur":"0:58"},{"img":"rL3","dur":"0:31"},{"img":"rL4","dur":"1:04"}]')
    on conflict (owner_id) do nothing;
  else
    insert into public.editor_pages (owner_id) values (uid) on conflict (owner_id) do nothing;
  end if;
  select * into page from public.editor_pages where owner_id = uid;
  return page;
end;
$$;
revoke execute on function public.my_editor_page() from public, anon;
grant execute on function public.my_editor_page() to authenticated;


-- ── profile: the last few things that weren't saved anywhere ─────
alter table public.profiles add column if not exists username text;          -- @handle (no screen for it yet)
alter table public.profiles add column if not exists language text not null default 'en';
alter table public.profiles add column if not exists payment_method text;    -- placeholder label, e.g. "Apple Pay"
create unique index if not exists profiles_username_key on public.profiles (lower(username)) where username is not null;


-- ── Marketplace: the 3 prototype editors are samples ─────────────
-- Everyone still sees them, marked SAMPLE and listed after real editors.
alter table public.editors add column if not exists is_sample boolean not null default false;
update public.editors set is_sample = true where key in ('L', 'S', 'J');
