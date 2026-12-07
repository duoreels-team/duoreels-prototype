// Supabase Edge Function: upscale-webhook  (deployed with --no-verify-jwt: fal.ai calls it)
//
// fal.ai calls this when an AI 4K job (started by upscale-4k) ends:
//   POST /functions/v1/upscale-webhook?job=<job id>&t=<per-job token>
//   body { request_id, status: "OK" | "ERROR", payload: { video: { url } }, error }
// The token is random per job; only its sha-256 is stored (private.upscale_secrets, 022).
// OK    → the 4K video is copied next to the final (<folder>/v<n>-4k.mp4), job "done".
// ERROR → job "failed", credits given back.
// Answers 200 quickly and does the copy in the background (fal waits only 15 s).
// Safe to receive twice (fal retries): a job that isn't "queued" is left alone.
//
// Secrets: none of its own (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY are provided).

import { adminClient, json } from '../_shared/account.ts';
import { finishJob, type Job, markFailed, sha256Hex } from '../_shared/upscale.ts';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void } | undefined;

const uuid = (v: string | null) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const url = new URL(req.url);
  const jobId = uuid(url.searchParams.get('job'));
  const token = url.searchParams.get('t') ?? '';
  if (!jobId || !token) return json({ error: 'Bad request' }, 400);

  const admin = adminClient();
  if (!admin) return json({ error: 'Not set up' }, 500);

  const { data: secret } = await admin.rpc('upscale_job_secret', { p_job: jobId });
  const hash = (secret as { token_hash?: string } | null)?.token_hash;
  if (!hash || !safeEqual(hash, await sha256Hex(token))) return json({ error: 'Not allowed' }, 401);

  const { data: job } = await admin.from('upscale_jobs').select('id, project_id, version_id, status, output_path').eq('id', jobId).maybeSingle();
  if (!job) return json({ ok: true }); // deleted with its project
  if ((job as Job).status !== 'queued') return json({ ok: true });

  let body: { status?: string; payload?: { video?: { url?: string } } | null; error?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Send JSON' }, 400);
  }

  const videoUrl = body.status === 'OK' ? body.payload?.video?.url : undefined;
  const work = videoUrl ? finishJob(admin, job as Job, videoUrl) : markFailed(admin, jobId, body.error ?? 'fal error');
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(work);
  else await work;
  return json({ ok: true });
});
