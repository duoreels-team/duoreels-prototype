// Supabase Edge Function: upscale-4k
//
// AI 4K on the Final screen: upscales the approved video to 4K with fal.ai's Topaz model
// (fal-ai/topaz/upscale/video, Proteus, 2×, H.264). Returns right away; fal calls
// upscale-webhook when it's done and the Final screen hears it live (public.upscale_jobs).
//
//   { versionId }               → { job: { id, status, output_path } }   start (or the one already running/done)
//   { mode: "check", jobId }    → { job }   asks fal directly, in case the webhook was missed
//
// Who: any member of the project (they pay). Cost: 1 AI credit per second of video
// (at least 5), up to 3 minutes; SVIP: included (10 a month). Everyone: 3 a day.
// Credits are taken on the server (public.ai_spend_4k, 022) and given back if fal fails.
// Errors: { error, code: "signin" | "credits" | "busy" | "setup" | "bad" | "long" }.
//
// Secret (Supabase → Edge Functions → Secrets): FAL_KEY. Without it: code "setup".

import { adminClient, caller, cors, json } from '../_shared/account.ts';
import {
  FAL_ENDPOINT,
  falHeaders,
  falResultUrl,
  falStatusUrl,
  finishJob,
  type Job,
  markFailed,
  randomToken,
  sha256Hex,
  BUCKET,
} from '../_shared/upscale.ts';

const MAX_SECONDS = 180;
const fail = (code: string, error: string, status: number) => json({ error, code }, status);
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
const JOB_COLS = 'id, project_id, version_id, status, output_path, fal_request_id, created_at';

/** 1 credit a second, at least 5. Unknown length: charged as 60 s. */
export const costFor = (seconds: number | null) => Math.max(5, Math.ceil(seconds && seconds > 0 ? seconds : 60));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return fail('signin', 'Not signed in', 401);
  const admin = adminClient();
  if (!admin) return fail('setup', 'Not set up', 500);
  const falKey = Deno.env.get('FAL_KEY');
  if (!falKey) return fail('setup', 'AI 4K is not switched on', 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail('bad', 'Send JSON', 400);
  }

  const isMember = async (projectId: string) => {
    const { data } = await admin.from('project_members').select('user_id').eq('project_id', projectId).eq('user_id', user.id).maybeSingle();
    return !!data;
  };

  /* ---------- check: ask fal, in case the webhook didn't arrive ---------- */
  if (body.mode === 'check') {
    const jobId = uuid(body.jobId);
    if (!jobId) return fail('bad', 'No job', 400);
    const { data: job } = await admin.from('upscale_jobs').select(JOB_COLS).eq('id', jobId).maybeSingle();
    if (!job || !(await isMember(job.project_id))) return fail('bad', 'No job', 404);
    if (job.status === 'queued' && job.fal_request_id) {
      const st = await fetch(falStatusUrl(job.fal_request_id), { headers: falHeaders(falKey) }).catch(() => null);
      const s = st?.ok ? ((await st.json()) as { status?: string }) : null;
      if (s?.status === 'COMPLETED') {
        const r = await fetch(falResultUrl(job.fal_request_id), { headers: falHeaders(falKey) }).catch(() => null);
        const out = r?.ok ? ((await r.json()) as { video?: { url?: string } }) : null;
        if (out?.video?.url) await finishJob(admin, job as Job, out.video.url);
        else if (r && r.status >= 400 && r.status < 500) await markFailed(admin, job.id, `result ${r.status}`);
      } else if (st && st.status === 404) {
        await markFailed(admin, job.id, 'fal lost the request');
      }
      const { data: again } = await admin.from('upscale_jobs').select(JOB_COLS).eq('id', jobId).maybeSingle();
      return json({ job: again });
    }
    return json({ job });
  }

  /* ---------- start ---------- */
  const versionId = uuid(body.versionId);
  if (!versionId) return fail('bad', 'No video', 400);
  const { data: v } = await admin
    .from('versions')
    .select('id, project_id, number, video_path, media_kind, duration_seconds')
    .eq('id', versionId)
    .maybeSingle();
  if (!v || !(await isMember(v.project_id))) return fail('bad', 'No video', 404);
  if (v.media_kind !== 'video' || /^sample(-video)?:/.test(v.video_path)) return fail('bad', 'Only uploaded videos can go 4K', 400);
  if (v.duration_seconds && v.duration_seconds > MAX_SECONDS) return fail('long', 'Up to 3 minutes', 400);

  // Already running (last hour) or done: hand that back, no second charge.
  const { data: prev } = await admin
    .from('upscale_jobs')
    .select(JOB_COLS)
    .eq('version_id', v.id)
    .in('status', ['queued', 'done'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (prev && (prev.status === 'done' || Date.now() - new Date(prev.created_at).getTime() < 3600_000)) return json({ job: prev });

  // The final, readable by fal for 6 hours (the queue can be slow).
  let videoUrl = v.video_path as string;
  if (!/^https?:\/\//i.test(videoUrl)) {
    const { data: signed, error } = await admin.storage.from(BUCKET).createSignedUrl(v.video_path, 6 * 3600);
    if (error || !signed?.signedUrl) return fail('bad', 'Video not found', 404);
    videoUrl = signed.signedUrl;
  }

  // Credits.
  const spent = await admin.rpc('ai_spend_4k', { p_uid: user.id, p_project: v.project_id, p_cost: costFor(v.duration_seconds) });
  if (spent.error) {
    console.error('[upscale-4k] ai_spend_4k', spent.error.code, spent.error.message);
    return fail('setup', 'Run 022 in Supabase first', 500);
  }
  const r = spent.data as { ok: boolean; reason?: string; usage?: string };
  if (!r.ok) return r.reason === 'credits' ? fail('credits', 'Not enough AI credits', 402) : fail('busy', 'AI 4K limit reached', 429);

  const token = randomToken();
  const { data: jobId, error: jobErr } = await admin.rpc('upscale_job_create', {
    p_project: v.project_id,
    p_version: v.id,
    p_uid: user.id,
    p_token_hash: await sha256Hex(token),
    p_usage: r.usage ?? null,
  });
  if (jobErr || !jobId) {
    console.error('[upscale-4k] job', jobErr?.message);
    if (r.usage) await admin.rpc('ai_refund', { p_usage: r.usage });
    return fail('setup', 'Run 022 in Supabase first', 500);
  }

  const hook = `${Deno.env.get('SUPABASE_URL')}/functions/v1/upscale-webhook?job=${jobId}&t=${token}`;
  const sub = await fetch(`https://queue.fal.run/${FAL_ENDPOINT}?fal_webhook=${encodeURIComponent(hook)}`, {
    method: 'POST',
    headers: falHeaders(falKey),
    body: JSON.stringify({ video_url: videoUrl, upscale_factor: 2, model: 'Proteus', H264_output: true }),
  }).catch(() => null);
  const queued = sub?.ok ? ((await sub.json()) as { request_id?: string }) : null;
  if (!queued?.request_id) {
    console.error('[upscale-4k] fal submit', sub?.status, sub ? (await sub.text().catch(() => '')).slice(0, 200) : 'network');
    await markFailed(admin, jobId as string, 'submit failed');
    return fail(sub?.status === 401 || sub?.status === 403 ? 'setup' : 'busy', 'AI 4K is busy', 503);
  }
  await admin.from('upscale_jobs').update({ fal_request_id: queued.request_id, updated_at: new Date().toISOString() }).eq('id', jobId);
  console.log(`[upscale-4k] job ${jobId} queued (${queued.request_id})`);

  const { data: job } = await admin.from('upscale_jobs').select(JOB_COLS).eq('id', jobId).maybeSingle();
  return json({ job });
});
