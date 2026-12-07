-- ONE-TIME CLEAN-UP · remove the sample projects from every account except the demo account
-- (duoreels.app@gmail.com, listed in private.demo_accounts by 016_demo_account.sql).
--
-- Run 016_demo_account.sql FIRST. Then, in Supabase → SQL Editor, run the three steps below
-- one at a time (select the step's lines, then Run).
--
-- What goes: every is_sample project of a non-demo account, with its versions, notes, footage,
-- invites, members, activity and AI to-do lists (all deleted with the project), plus the sample
-- chats and the sample "Sara Kim" activity line that 006/007 added to those accounts.
-- What stays: every real project, your profile, plan, credits, templates, saved editors.
-- The demo account is never touched.


-- ── STEP 1 · LOOK (changes nothing) ───────────────────────────────────────────
-- What will be deleted, per account, and the files that must be deleted by hand (step 2).
select u.email,
       count(*)                                    as sample_projects_to_delete,
       (select count(*) from public.projects r where r.owner_id = u.id and not r.is_sample) as real_projects_kept
from public.projects p
join auth.users u on u.id = p.owner_id
where p.is_sample
  and lower(u.email) not in (select email from private.demo_accounts)
group by u.id, u.email
order by u.email;

select o.name as file_to_delete_in_storage
from storage.objects o
join public.projects p on p.id = public.try_uuid((storage.foldername(o.name))[1])
join auth.users u on u.id = p.owner_id
where o.bucket_id = 'project-files'
  and p.is_sample
  and lower(u.email) not in (select email from private.demo_accounts)
order by o.name;


-- ── STEP 2 · FILES (by hand, before step 3) ──────────────────────────────────
-- Supabase doesn't let SQL delete stored files. For each folder in the list above:
-- Storage → project-files → open the folder named like the first part of the path
-- (the project's id) → tick everything → Delete. Do this before step 3, while the list
-- above can still find them.


-- ── STEP 3 · DELETE ──────────────────────────────────────────────────────────
begin;

-- The sample projects (versions, notes, footage, invites, members, activity, to-do lists go with them).
delete from public.projects p
using auth.users u
where u.id = p.owner_id
  and p.is_sample
  and lower(u.email) not in (select email from private.demo_accounts);

-- The sample chats 006/007 added (only these exact lines; your own messages stay).
delete from public.messages m
using auth.users u
where u.id = m.owner_id
  and lower(u.email) not in (select email from private.demo_accounts)
  and (m.editor_key, m.from_me, m.body) in (
    ('L', false, 'Hey Maya! Got the footage, starting tonight.'),
    ('L', true,  'Amazing, thank you 🙏'),
    ('L', false, 'Sent you my storefront link.'),
    ('S', false, 'Yes, I can do 2 days for $75.'),
    ('J', false, 'You hired Jon · Product unboxing'));

-- The one sample activity line that has no project ("Sara Kim · Yes, I can do 2 days for $75.").
delete from public.activity a
using auth.users u
where u.id = a.owner_id
  and lower(u.email) not in (select email from private.demo_accounts)
  and a.project_id is null
  and a.by_key = 'S' and a.title = 'Sara Kim' and a.body = 'Yes, I can do 2 days for $75.';

commit;

-- Check: should be 0 rows.
select u.email, count(*) from public.projects p join auth.users u on u.id = p.owner_id
where p.is_sample and lower(u.email) not in (select email from private.demo_accounts)
group by u.email;
