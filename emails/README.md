# Duoreels · product emails

The six emails Duoreels sends to do its job. Not marketing.
Preview them all: https://duoreels-team.github.io/duoreels-prototype/emails/

| Email | Sent when | To | Subject (sample) |
|---|---|---|---|
| `invite` | A creator invites an editor by email | Editor | Maya added you to Street food tour |
| `welcome-creator` | A creator finishes setting up | Creator | Your first project takes two minutes |
| `welcome-editor` | An editor joins their first project | Editor | Maya’s footage is ready for you |
| `nudge-creator` | A new version waited 24 h with no notes | Creator | v3 of Morning routine is ready |
| `nudge-editor` | The creator sends a round of notes | Editor | 3 notes from Maya on Morning routine |
| `sign-in-code` | Someone signs in (we use email codes, no passwords) | Anyone | Your Duoreels sign-in code |

Duoreels has no passwords: you sign in with a 6-digit code. So the usual “reset password” email is our **sign-in code** email.

## Rules (Week 11)
- One shell for all six: 600 px, table layout, inline styles, system fonts, one button, no tracking pixels.
- Every email has a plain-text twin (`plain.txt`).
- Violet button for creators, blue for editors, like the app.
- Subjects read well out loud. No exclamation points (the build fails if one sneaks in).
- Light by default, with a dark-mode version for Apple Mail, iOS Mail, Gmail and Outlook.com.
- Reminders: one per version, then quiet. The log in `email_log` makes sure each one is sent once.

## Files
- `emails/build.py` — the shell and the copy. Change copy here, then run `python3 emails/build.py`.
- `emails/<name>/index.html` and `plain.txt` — previews with sample data.
- `app/supabase/functions/send-email/` — Edge Function that sends them through Resend (`templates.ts` is generated).
- `app/supabase/013_emails.sql` — triggers: invite, welcome, notes sent, and a daily nudge sweep.
- `app/supabase/templates/sign-in-code.html` — paste into Supabase Auth.

## Turn it on (about 15 minutes, once)
1. **Resend** (resend.com, free 3,000 emails a month): make an API key. To send from our own address, add and verify a domain (e.g. `updates.duoreels.com`). Until then it can only send to your own Resend email.
2. **Supabase → Edge Functions → Secrets**: add `RESEND_API_KEY`, `EMAIL_FROM` (`Duoreels <hello@updates.duoreels.com>`) and `EMAIL_HOOK_SECRET` (any long random string).
3. Deploy: `cd app && npx supabase functions deploy send-email --project-ref tmdnakzbkwitdvxfjxpy --no-verify-jwt --use-api`
4. **Database → Extensions**: turn on `pg_net` and `pg_cron`.
5. **SQL Editor**: open `013_emails.sql`, paste your `EMAIL_HOOK_SECRET` in the last lines, run it.
6. **Authentication → Email Templates → Magic Link**: subject `Your Duoreels sign-in code`, body = `app/supabase/templates/sign-in-code.html`. (Supabase uses this template for email codes.)
7. Test: sign in with your email (code email), make an invite with your email (invite), finish setup (welcome).

Send one by hand:
```bash
curl -X POST https://tmdnakzbkwitdvxfjxpy.supabase.co/functions/v1/send-email \
  -H "Content-Type: application/json" -H "x-hook-secret: $EMAIL_HOOK_SECRET" \
  -d '{"type":"nudge-editor","to":"you@example.com","data":{"creator_name":"Maya","project_name":"Morning routine","note_count":"3","version":"3","next_version":"4","due":"11.27","fixed":"2","notes":"0:05|Hold the hook text one beat longer.\n0:12|Slow down the coffee pour.","project_url":"https://duoreels.com"}}'
```
