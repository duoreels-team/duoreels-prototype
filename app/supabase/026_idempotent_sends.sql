-- 026 · Offline queue (Part 6): sending the same message twice never makes two.
--
-- The app now makes each message's id itself (a UUID) and keeps unsent messages in an outbox
-- while the phone is offline. When it retries, send_dm(p_to, p_body, p_id) returns the message
-- that's already there instead of adding another one.
-- (Notes and footage need nothing here: the app inserts them with its own id, and a second
-- insert of the same id is refused by the primary key, which the app treats as "already sent".)
--
-- Safe to run more than once. The old send_dm(p_to, p_body) stays for older app versions.

create or replace function public.send_dm(p_to uuid, p_body text, p_id uuid)
returns public.dms language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  b text := btrim(coalesce(p_body, ''));
  r public.dms;
begin
  if uid is null then raise exception 'You need to be signed in'; end if;
  -- Already sent (a retry from the outbox): give back the same message.
  if p_id is not null then
    select * into r from public.dms d where d.id = p_id and d.sender_id = uid;
    if found then return r; end if;
  end if;
  if b = '' then raise exception 'Empty message'; end if;
  if length(b) > 2000 then raise exception 'Message is too long'; end if;
  if not private.can_dm(uid, p_to) then raise exception 'You can''t message this person yet'; end if;
  if (select count(*) from public.dms d where d.sender_id = uid and d.created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Slow down · try again in a minute';
  end if;
  insert into public.dms (id, sender_id, recipient_id, body)
  values (coalesce(p_id, gen_random_uuid()), uid, p_to, b)
  on conflict (id) do nothing
  returning * into r;
  if r.id is null then
    -- Someone else's message already has this id (practically never): refuse.
    raise exception 'Could not send';
  end if;
  return r;
end;
$$;
revoke execute on function public.send_dm(uuid, text, uuid) from public, anon;
grant execute on function public.send_dm(uuid, text, uuid) to authenticated;
