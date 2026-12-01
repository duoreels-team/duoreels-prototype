-- 014 · AI on Groq: credits and limits on the server, AI to-do list cache
--
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run twice.
--
--  • ai_spend(action, project): the "write" function calls this (as you) before every
--    Groq call. Checks the per-user limit, takes the credits (SVIP: free), logs ai_usage.
--  • ai_refund(usage): only the server can call it. Gives the credits back when Groq failed.
--  • note_todos: the editor's AI to-do list, one per version, so it isn't remade on every open.

-- ── ai_usage knows the new action ─────────────────────────────
alter table public.ai_usage drop constraint if exists ai_usage_action_check;
alter table public.ai_usage add constraint ai_usage_action_check
  check (action in ('tidy', 'ai_write', 'translate', 'todo', 'ai_4k', 'top_up'));
create index if not exists ai_usage_owner_time on public.ai_usage (owner_id, created_at desc);

-- ── Take credits for one AI call ──────────────────────────────
-- Returns {"ok": true, "usage": "<id>"} or {"ok": false, "reason": "signin" | "credits" | "busy"}.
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
  cost := case p_action when 'tidy' then 1 when 'ai_write' then 1 when 'translate' then 1 when 'todo' then 1 end;
  if cost is null then raise exception 'Unknown AI action %', p_action; end if;

  -- Per-user limit: 8 AI calls a minute, 150 a day (failed ones count too).
  if (select count(*) from public.ai_usage u
      where u.owner_id = me and u.action <> 'top_up' and u.created_at > now() - interval '1 minute') >= 8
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

-- ── Give them back when the AI call failed (server only) ──────
create or replace function public.ai_refund(p_usage uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  row public.ai_usage;
begin
  select * into row from public.ai_usage where id = p_usage and credits < 0 for update;
  if row.id is null then return; end if;   -- unknown, SVIP (0) or already refunded
  update public.ai_usage set credits = 0 where id = p_usage;
  update public.profiles set ai_credits = ai_credits - row.credits where id = row.owner_id;
end;
$$;
revoke execute on function public.ai_refund(uuid) from public, anon, authenticated;
grant execute on function public.ai_refund(uuid) to service_role;

-- ── The editor's AI to-do list, one per version ───────────────
create table if not exists public.note_todos (
  version_id  uuid primary key references public.versions (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  items       jsonb not null default '[]'::jsonb,   -- [{note_ids, time, end, task, type}]
  notes_sig   text not null,                        -- which notes it was made from; new notes → remake
  updated_at  timestamptz not null default now()
);
alter table public.note_todos enable row level security;
revoke all on public.note_todos from anon;
grant select, insert, update, delete on public.note_todos to authenticated;
drop policy if exists "Members see the to-do list" on public.note_todos;
create policy "Members see the to-do list" on public.note_todos for select to authenticated
  using ((select public.is_project_member(project_id)));
drop policy if exists "Members save the to-do list" on public.note_todos;
create policy "Members save the to-do list" on public.note_todos for insert to authenticated
  with check ((select public.is_project_member(project_id))
    and exists (select 1 from public.versions v where v.id = version_id and v.project_id = note_todos.project_id));
drop policy if exists "Members update the to-do list" on public.note_todos;
create policy "Members update the to-do list" on public.note_todos for update to authenticated
  using ((select public.is_project_member(project_id)))
  with check ((select public.is_project_member(project_id))
    and exists (select 1 from public.versions v where v.id = version_id and v.project_id = note_todos.project_id));
drop policy if exists "Members clear the to-do list" on public.note_todos;
create policy "Members clear the to-do list" on public.note_todos for delete to authenticated
  using ((select public.is_project_member(project_id)));
