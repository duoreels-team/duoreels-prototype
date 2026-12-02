-- 015 · The brief ✨ in New project runs on Groq too (1 credit, given back if it fails).
--
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run twice.
-- Run 014_ai_groq.sql first.

alter table public.ai_usage drop constraint if exists ai_usage_action_check;
alter table public.ai_usage add constraint ai_usage_action_check
  check (action in ('tidy', 'ai_write', 'translate', 'todo', 'brief', 'ai_4k', 'top_up'));

-- Same as 014, plus 'brief', and 15 calls a minute (8 was hit when testing 5 in a row).
create or replace function public.ai_spend(p_action text, p_project uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  me     uuid := (select auth.uid());
  cost   int;
  prof   record;
  used   uuid;
begin
  if me is null then return jsonb_build_object('ok', false, 'reason', 'signin'); end if;
  cost := case p_action when 'tidy' then 1 when 'ai_write' then 1 when 'translate' then 1 when 'todo' then 1 when 'brief' then 1 end;
  if cost is null then raise exception 'Unknown AI action %', p_action; end if;

  -- Per-user limit: 15 AI calls a minute, 150 a day (failed ones count too).
  if (select count(*) from public.ai_usage u
      where u.owner_id = me and u.action <> 'top_up' and u.created_at > now() - interval '1 minute') >= 15
  or (select count(*) from public.ai_usage u
      where u.owner_id = me and u.action <> 'top_up' and u.created_at > now() - interval '1 day') >= 150 then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  select p.plan, p.ai_credits into prof from public.profiles p where p.id = me for update;
  if prof.plan = 'svip' then cost := 0;
  elsif coalesce(prof.ai_credits, 0) < cost then
    return jsonb_build_object('ok', false, 'reason', 'credits');
  end if;

  if cost > 0 then
    update public.profiles set ai_credits = ai_credits - cost where id = me;
  end if;
  insert into public.ai_usage (owner_id, action, credits, project_id)
  values (me, p_action, -cost, p_project)
  returning id into used;
  return jsonb_build_object('ok', true, 'usage', used);
end;
$$;
revoke execute on function public.ai_spend(text, uuid) from public, anon;
grant execute on function public.ai_spend(text, uuid) to authenticated;

