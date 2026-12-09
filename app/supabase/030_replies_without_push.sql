-- 030 · Replies always save, even when push can't go out.
-- 027's push trigger wrote to private.push_log, which only exists after 025 (push) is run.
-- On this database it isn't, so every reply failed ("Couldn't send your reply · try again").
-- Now: no push setup → skip the push; any push error → skip it. The reply is kept either way.
-- Same push as 027 once 025 is run. Safe to run more than once.

create or replace function private.on_note_replies_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  vid uuid;
  me uuid := (select auth.uid());
  who text;
  r record;
begin
  -- Push isn't set up on this database yet (025 not run): the reply still saves.
  if to_regclass('private.push_log') is null then return new; end if;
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
exception when others then
  -- A push problem never stops the reply itself.
  return new;
end $$;
