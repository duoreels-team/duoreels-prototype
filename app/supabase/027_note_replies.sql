-- 027 · Replies under a note.
-- Each note can have any number of replies from the creator or the editor, also after it's
-- Fixed. Only people on the project (owner or member) can read and write them. Live for both
-- sides. The old single reply (notes.reply_text, incl. "Fixed in vN.") stays where it is.
-- Safe to run more than once.

create table if not exists public.note_replies (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes on delete cascade,
  project_id uuid not null references public.projects on delete cascade,
  author_id uuid default auth.uid() references public.profiles on delete set null,
  body text not null check (btrim(body) <> '' and length(body) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists note_replies_note on public.note_replies (note_id, created_at);
create index if not exists note_replies_project on public.note_replies (project_id);

-- project_id must be the note's own project (so RLS on project_id can't be fooled).
create or replace function private.note_reply_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select v.project_id into new.project_id
  from public.notes n join public.versions v on v.id = n.version_id
  where n.id = new.note_id;
  if new.project_id is null then raise exception 'note not found'; end if;
  return new;
end $$;
drop trigger if exists note_reply_project on public.note_replies;
create trigger note_reply_project before insert on public.note_replies
  for each row execute function private.note_reply_project();

alter table public.note_replies enable row level security;
revoke all on public.note_replies from anon;
grant select, insert, delete on public.note_replies to authenticated;

drop policy if exists "Members see replies" on public.note_replies;
create policy "Members see replies" on public.note_replies for select to authenticated
  using ((select public.is_project_member(project_id)) or (select public.is_project_owner(project_id)));

drop policy if exists "Members reply" on public.note_replies;
create policy "Members reply" on public.note_replies for insert to authenticated
  with check (author_id = (select auth.uid())
    and ((select public.is_project_member(project_id)) or (select public.is_project_owner(project_id))));

drop policy if exists "Authors delete replies" on public.note_replies;
create policy "Authors delete replies" on public.note_replies for delete to authenticated
  using (author_id = (select auth.uid()));

-- Live for both sides.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'note_replies') then
    alter publication supabase_realtime add table public.note_replies;
  end if;
end $$;
alter table public.note_replies replica identity full;

-- A push, same rule as the old reply (025 · 5b): one ping per version per 10 minutes.
create or replace function private.on_note_replies_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  vid uuid;
  me uuid := (select auth.uid());
  who text;
  r record;
begin
  select n.version_id into vid from public.notes n where n.id = new.note_id;
  select pr.* into p from public.projects pr where pr.id = new.project_id;
  if p.id is null or p.is_sample or me is null then return new; end if;
  insert into private.push_log (key) values ('reply:' || vid || ':' || (extract(epoch from now())::bigint / 600))
  on conflict do nothing;
  if not found then return new; end if;
  select coalesce(nullif(split_part(btrim(name), ' ', 1), ''), 'Someone') into who from public.profiles where id = me;
  for r in
    select distinct u.id from (
      select p.owner_id as id union select m.user_id from public.project_members m where m.project_id = p.id
    ) u where u.id <> me
  loop
    if r.id = p.owner_id and not coalesce(p.notifications, true) then continue; end if;
    perform private.push(array[r.id], p.name, coalesce(who, 'Someone') || ' replied to a note · tap to see',
      case when r.id = p.owner_id then 'project/' || p.id else 'ed-project/' || p.id end, 'notes',
      case when r.id = p.owner_id then 'creator' else 'editor' end);
  end loop;
  return new;
end $$;
drop trigger if exists push_note_replies on public.note_replies;
create trigger push_note_replies after insert on public.note_replies
  for each row execute function private.on_note_replies_push();
