-- 016 · Sample projects only on request (week-12 review)
-- New accounts start empty. Me › Sample projects can add the Maya/Leo demo projects,
-- or take them out again. Run this once in Supabase › SQL editor.

-- Lets add_sample_projects() / add_sample_details_for_me() run again, but only when
-- this account has no sample projects left (so samples never get doubled).
create or replace function public.reset_sample_flags()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'You need to be signed in';
  end if;
  if exists (select 1 from public.projects where owner_id = uid and is_sample) then
    return;
  end if;
  update public.profiles set samples_added_at = null, sample_details_at = null where id = uid;
end;
$$;

-- Removes every sample project (versions, notes, activity go with them: on delete cascade),
-- the sample chat lines and the Sara Kim notice. Real projects and real messages stay.
create or replace function public.remove_sample_data()
returns int language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n   int;
begin
  if uid is null then
    raise exception 'You need to be signed in';
  end if;
  delete from public.projects where owner_id = uid and is_sample;
  get diagnostics n = row_count;
  delete from public.messages where owner_id = uid and body in (
    'Hey Maya! Got the footage, starting tonight.',
    'Amazing, thank you 🙏',
    'Sent you my storefront link.',
    'Yes, I can do 2 days for $75.',
    'You hired Jon · Product unboxing');
  delete from public.activity where owner_id = uid and project_id is null and title = 'Sara Kim'
    and body = 'Yes, I can do 2 days for $75.';
  update public.profiles set samples_added_at = null, sample_details_at = null where id = uid;
  return n;
end;
$$;

revoke execute on function public.reset_sample_flags() from public, anon;
grant execute on function public.reset_sample_flags() to authenticated;
revoke execute on function public.remove_sample_data() from public, anon;
grant execute on function public.remove_sample_data() to authenticated;
