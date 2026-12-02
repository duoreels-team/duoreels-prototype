# AI text features on Groq: setup and test (about 10 minutes)

Every AI text feature runs on **Groq**, through one Supabase function, `write`:

| Feature | Where | Costs |
|---|---|---|
| AI write | Post › AI write | 1 credit |
| Translate | Post › Translate | 1 credit |
| Tidy up | Review › Notes › To send › TIDY UP (creator) | 1 credit |
| AI to-do list | Editor view › Notes (Editor VIP / SVIP) | 1 credit when it's made; opening it again is free |
| AI brief | New project › The brief › ✨ | 1 credit |

SVIP creators pay 0. Credits are taken **on the server** (`public.ai_spend`) and given back if the
AI fails. Limit per person: 15 AI calls a minute, 150 a day ("AI is busy · try again").

- Key: the Supabase secret **`GROQ_API_KEY`** only (the same one voice uses). Never in the app,
  `.env`, git, logs or chat. OpenAI isn't used anywhere any more.
- Model: `GROQ_CHAT_MODEL` in `supabase/functions/_shared/groq.ts`, now `openai/gpt-oss-120b`
  (a Groq production model; `llama-3.3-70b-versatile` was shut down on 2026-08-16). To swap it,
  pick a **Production** model on console.groq.com/docs/models, change that one line, deploy `write`.

Files:
- `supabase/functions/_shared/groq.ts` — `groqChat()`: 20 s timeout, one retry on 429/5xx.
- `supabase/functions/write/index.ts` — modes `caption`, `translate`, `tidy`, `todo`, `brief`.
- `supabase/014_ai_groq.sql` — `ai_spend`, `ai_refund`, the `note_todos` table (saved to-do lists).
- `supabase/015_ai_brief.sql` — adds the `brief` action, limit 15 a minute.
- App: `src/lib/ai.ts`, `src/components/editor/ed-todo.tsx`.

## 1. Database (once)

Supabase → **SQL Editor** → New query → paste all of `supabase/014_ai_groq.sql` → **Run**. Then the same
with `supabase/015_ai_brief.sql`.

## 2. Deploy the function

In Terminal, from the `app` folder:

```bash
npx supabase functions deploy write --project-ref tmdnakzbkwitdvxfjxpy --use-api
```

(`--use-api` bundles `_shared/groq.ts` too, no Docker needed.) Keep **Verify JWT** on for `write`.
Run it again every time `write/index.ts` or `_shared/groq.ts` changes.

## 3. The old secret

Supabase → **Edge Functions → Secrets**: `OPENAI_API_KEY` isn't read by anything now. Delete it
once the steps below work.

## 4. Test in Expo Go

1. **AI write** — open a project that's done → **Post** → **AI write**. A caption and 2–4 hashtags
   appear. Me › AI credits shows "AI write −1".
2. **Translate** — on the same screen tap **Translate**. The caption becomes Chinese; line breaks,
   emojis and the hashtag line stay where they were.
3. **Tidy up (creator)** — open a project with a version → add 2–3 notes in loose words, e.g.
   "hmm maybe can you make the intro way shorter like 3 sec or so??" → **Notes** → **To send** →
   **TIDY UP**. The notes shimmer, then read e.g. "Cut the intro to about 3 s." Toast:
   "Tidied N notes · same meaning, shorter" with **Undo** (5 s) — Undo puts your words back.
4. **AI to-do list (editor)** — send those notes (**Send notes**) → tap the **DUOREELS** logo →
   **Editor**.
   - Free editor: Notes shows a locked "AI to-do list · With Editor VIP" row; tap it → plans.
   - Marketplace › Editor VIP → **See plans** → pick **Editor VIP** (demo, no charge).
   - Open the project → **NOTES**: "AI TO-DO" sits above the notes, in time order, one action
     per item. Tap the circle → the note(s) it came from tick too. Tap the text → the video
     jumps there. Close and open again → it shows at once (saved, no credit). Switch back to
     Creator, send one more note, back to Editor → the list is made again with it.

If something fails you see a toast ("AI is busy · try again", "No AI credits left · get more in
Me", "AI isn't set up yet · deploy the write function"). Logs: **Edge Functions → write → Logs**.
