-- 022 · Sign in with Apple tokens, AI 4K (fal.ai Topaz), invite messages
--
-- Supabase → SQL Editor → New query → paste all of this → Run. Safe to run twice. Run after 021.
--
--  1. private.apple_tokens + public.save_apple_token(uid, token): the Edge Function apple-token
--     keeps the Sign in with Apple refresh token, so delete-account (021) can revoke it at Apple.
--     Service role only: nobody can read or write it from the app.
--  2. public.upscale_jobs: one AI 4K run of a final. The Edge Function upscale-4k creates it,
--     upscale-webhook finishes it. Project members can read it (live, for the Final screen).
--  3. public.ai_spend_4k(uid, project, cost): takes the AI 4K credits (service role only).
--     SVIP: included, up to 10 a month. Everyone: 3 a day.
--  4. Invites: invite_for_me() also returns the creator's id, and the invited editor may
--     message the creator (Suggest changes) before joining.

create schema if not exists private;

-- ── 1. Sign in with Apple refresh tokens ───────────────────────────
create table if not exists private.apple_tokens (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  refresh_token text not null,
  updated_at    timestamptz not null default now()
);
alter table private.apple_tokens enable row level security;
revoke all on private.apple_tokens from public, anon, authenticated;

create or replace function public.save_apple_token(p_uid uuid, p_token text)
returns void language sql security definer set search_path = ''
as $$
  insert into private.apple_tokens (user_id, refresh_token, updated_at)
  values (p_uid, p_token, now())
  on conflict (user_id) do update set refresh_token = excluded.refresh_token, updated_at = now();
$$;
revoke execute on function public.save_apple_token(uuid, text) from public, anon, authenticated;
grant execute on function public.save_apple_token(uuid, text) to service_role;

-- ── 2. AI 4K jobs ───────────────────────────────────────────────────
create table if not exists public.upscale_jobs (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  version_id     uuid not null references public.versions (id) on delete cascade,
  user_id        uuid references public.profiles (id) on delete set null,
  status         text not null default 'queued' check (status in ('queued', 'done', 'failed')),
  fal_request_id text,
  output_path    text,                      -- project-files path of the 4K video
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists upscale_jobs_version on public.upscale_jobs (version_id, created_at desc);

alter table public.upscale_jobs enable row level security;
revoke all on public.upscale_jobs from anon, authenticated;
grant select on public.upscale_jobs to authenticated;   -- writes: Edge Functions only

-- What only the server sees: the webhook token's hash and the credits to give back.
create table if not exists private.upscale_secrets (
  job_id     uuid primary key references public.upscale_jobs (id) on delete cascade,
  token_hash text not null,               -- sha-256 (hex) of the per-job webhook token
  usage_id   uuid                         -- the ai_usage row, refunded if it fails
);
alter table private.upscale_secrets enable row level security;
revoke all on private.upscale_secrets from public, anon, authenticated;

-- Service role only: start a job (job + secrets in one go) and read a job's secrets.
create or replace function public.upscale_job_create(p_project uuid, p_version uuid, p_uid uuid, p_token_hash text, p_usage uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare jid uuid;
begin
  insert into public.upscale_jobs (project_id, version_id, user_id) values (p_project, p_version, p_uid) returning id into jid;
  insert into private.upscale_secrets (job_id, token_hash, usage_id) values (jid, p_token_hash, p_usage);
  return jid;
end;
$$;
revoke execute on function public.upscale_job_create(uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.upscale_job_create(uuid, uuid, uuid, text, uuid) to service_role;

create or replace function public.upscale_job_secret(p_job uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('token_hash', s.token_hash, 'usage_id', s.usage_id)
  from private.upscale_secrets s where s.job_id = p_job;
$$;
revoke execute on function public.upscale_job_secret(uuid) from public, anon, authenticated;
grant execute on function public.upscale_job_secret(uuid) to service_role;

drop policy if exists "Members see AI 4K jobs" on public.upscale_jobs;
create policy "Members see AI 4K jobs" on public.upscale_jobs
  for select to authenticated
  using ((select public.is_project_member(project_id)));

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'upscale_jobs') then
    alter publication supabase_realtime add table public.upscale_jobs;
  end if;
end $$;

-- ── 3. AI 4K credits (server only) ──────────────────────────────────
-- Returns {"ok": true, "usage": "<id>"} or {"ok": false, "reason": "credits" | "busy"}.
create or replace function public.ai_spend_4k(p_uid uuid, p_project uuid, p_cost int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  prof  record;
  cost  int := greatest(coalesce(p_cost, 0), 1);
  used  uuid;
begin
  if p_uid is null then return jsonb_build_object('ok', false, 'reason', 'signin'); end if;
  if (select count(*) from public.ai_usage u
      where u.owner_id = p_uid and u.action = 'ai_4k' and u.created_at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;

  select p.plan, p.ai_credits into prof from public.profiles p where p.id = p_uid for update;
  if prof.plan = 'svip' then
    if (select count(*) from public.ai_usage u
        where u.owner_id = p_uid and u.action = 'ai_4k' and u.created_at > now() - interval '30 days') >= 10 then
      return jsonb_build_object('ok', false, 'reason', 'busy');
    end if;
    cost := 0;
  elsif coalesce(prof.ai_credits, 0) < cost then
    return jsonb_build_object('ok', false, 'reason', 'credits');
  end if;

  if cost > 0 then
    update public.profiles set ai_credits = ai_credits - cost where id = p_uid;
  end if;
  insert into public.ai_usage (owner_id, action, credits, project_id)
  values (p_uid, 'ai_4k', -cost, p_project)
  returning id into used;
  return jsonb_build_object('ok', true, 'usage', used);
end;
$$;
revoke execute on function public.ai_spend_4k(uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.ai_spend_4k(uuid, uuid, int) to service_role;

-- ── 4. Invites: the editor can answer the creator before joining ────
create or replace function public.invite_for_me(p_invite uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'project_id', i.project_id, 'editor_key', i.editor_key, 'status', i.status,
    'project', jsonb_build_object(
      'name', p.name, 'type', p.type, 'brief', p.brief, 'price', p.price, 'rounds', p.rounds,
      'first_cut_at', p.first_cut_at, 'due_date', p.due_date, 'upfront_percent', p.upfront_percent),
    'creator', jsonb_build_object('id', c.id, 'name', c.name, 'avatar_url', c.avatar_url))
  from public.invites i
  join public.projects p on p.id = i.project_id
  left join public.profiles c on c.id = coalesce(i.invited_by, p.owner_id)
  where i.id = p_invite
    and (lower(i.email) = lower((select auth.jwt()) ->> 'email') or public.is_project_member(i.project_id));
$$;
revoke execute on function public.invite_for_me(uuid) from public, anon;
grant execute on function public.invite_for_me(uuid) to authenticated;

-- Same as 018, plus: a pending invite between the two (either way round).
create or replace function private.can_dm(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select a is not null and b is not null and a <> b and (
    exists (select 1 from public.editor_pages e where e.owner_id = b and e.open_for_work)
    or exists (select 1 from public.dms d where d.sender_id = b and d.recipient_id = a)
    or exists (
      select 1 from public.project_members x join public.project_members y on y.project_id = x.project_id
      where x.user_id = a and y.user_id = b)
    or exists (
      select 1 from public.projects p join public.project_members m on m.project_id = p.id
      where (p.owner_id = a and m.user_id = b) or (p.owner_id = b and m.user_id = a))
    or exists (
      select 1 from public.invites i
      join public.projects p on p.id = i.project_id
      join auth.users u on lower(u.email) = lower(i.email)
      where i.status = 'pending'
        and ((u.id = a and coalesce(i.invited_by, p.owner_id) = b)
          or (u.id = b and coalesce(i.invited_by, p.owner_id) = a)))
  );
$$;
revoke execute on function private.can_dm(uuid, uuid) from public, anon, authenticated;
