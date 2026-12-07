-- 024 · Privacy Policy and Terms of Service: who agreed to which version, and when
--
-- Supabase → SQL Editor → New query → paste all of this → Run. Safe to run twice. Run after 023.
--
--  1. profiles.agreed_terms_version (text) + agreed_at (timestamptz).
--  2. app_config.current_terms_version = "2026-12-07" (the app's CURRENT_TERMS_VERSION, src/lib/terms.ts).
--     When the texts change: update both. Signed-in people whose profile says otherwise see a
--     one-time "We updated our terms" sheet (no new build needed for the sheet itself).
--  3. public.agree_terms(p_version): sets both columns for the signed-in person (auth.uid()).
--     Called right after sign-up (the tick on Welcome / Sign in) and by the "I agree" button.

-- ── 1. columns ─────────────────────────────────────────────────────
alter table public.profiles add column if not exists agreed_terms_version text;
alter table public.profiles add column if not exists agreed_at timestamptz;

-- ── 2. current version (app_config is from 023: readable by everyone, changed in the dashboard) ──
insert into public.app_config (key, value) values ('current_terms_version', '"2026-12-07"'::jsonb)
on conflict (key) do nothing;

-- ── 3. agree_terms ────────────────────────────────────────────────
create or replace function public.agree_terms(p_version text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_version is null or length(trim(p_version)) = 0 or length(p_version) > 40 then
    raise exception 'Bad terms version' using errcode = '22023';
  end if;
  update public.profiles
     set agreed_terms_version = trim(p_version),
         agreed_at = now()
   where id = auth.uid();
end;
$$;
revoke execute on function public.agree_terms(text) from public, anon;
grant execute on function public.agree_terms(text) to authenticated;
