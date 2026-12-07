// Shared by upscale-4k and upscale-webhook: AI 4K on fal.ai (Topaz video upscale).
//
// fal queue (https://fal.ai/docs/model-apis/model-endpoints/queue):
//   submit  POST https://queue.fal.run/fal-ai/topaz/upscale/video?fal_webhook=<url>
//   status  GET  https://queue.fal.run/fal-ai/topaz/requests/<id>/status
//   result  GET  https://queue.fal.run/fal-ai/topaz/requests/<id>        → { video: { url } }
// Header: Authorization: Key <FAL_KEY>. Webhook body: { request_id, status: OK|ERROR, payload, error }.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const FAL_ENDPOINT = 'fal-ai/topaz/upscale/video';
const FAL_APP = 'fal-ai/topaz'; // status/result URLs use only owner/app
export const BUCKET = 'project-files';

export const falHeaders = (key: string) => ({ Authorization: `Key ${key}`, 'Content-Type': 'application/json' });
export const falStatusUrl = (id: string) => `https://queue.fal.run/${FAL_APP}/requests/${id}/status`;
export const falResultUrl = (id: string) => `https://queue.fal.run/${FAL_APP}/requests/${id}`;

export async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Where the 4K copy goes: next to the final ("<folder>/v3-4k.mp4"). */
export function outputPath(videoPath: string, projectId: string, number: number) {
  const name = `v${number}-4k.mp4`;
  if (/^https?:\/\//i.test(videoPath) || !videoPath.includes('/')) return `${projectId}/${name}`;
  return `${videoPath.slice(0, videoPath.lastIndexOf('/'))}/${name}`;
}

export type Job = { id: string; project_id: string; version_id: string; status: string; output_path: string | null };

async function refund(admin: SupabaseClient, jobId: string) {
  const { data } = await admin.rpc('upscale_job_secret', { p_job: jobId });
  const usage = (data as { usage_id?: string } | null)?.usage_id;
  if (!usage) return;
  const { error } = await admin.rpc('ai_refund', { p_usage: usage });
  if (error) console.error('[upscale] refund', error.message);
}

export async function markFailed(admin: SupabaseClient, jobId: string, why: string) {
  console.log(`[upscale] job ${jobId} failed: ${why}`);
  const { data } = await admin
    .from('upscale_jobs')
    .update({ status: 'failed', updated_at: new Date().toISOString() })
    .eq('id', jobId)
    .eq('status', 'queued')
    .select('id');
  if (data?.length) await refund(admin, jobId); // only the first time
}

/**
 * fal finished: copy the 4K video into the project's storage and mark the job done.
 * If storage won't take it (e.g. over the project's file size limit) the job still ends
 * done, pointing at fal's copy, so the person gets what they paid for.
 */
export async function finishJob(admin: SupabaseClient, job: Job, videoUrl: string) {
  if (job.status !== 'queued') return;
  const { data: v } = await admin.from('versions').select('video_path, number').eq('id', job.version_id).maybeSingle();
  const path = outputPath(v?.video_path ?? '', job.project_id, v?.number ?? 1);
  let stored: string = videoUrl;
  try {
    const res = await fetch(videoUrl);
    if (!res.ok || !res.body) throw new Error(`download ${res.status}`);
    const up = await fetch(`${Deno.env.get('SUPABASE_URL')}/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        'Content-Type': 'video/mp4',
        'x-upsert': 'true',
        ...(res.headers.get('content-length') ? { 'Content-Length': res.headers.get('content-length')! } : {}),
      },
      body: res.body,
      // @ts-ignore Deno needs this to stream a request body
      duplex: 'half',
    });
    if (!up.ok) throw new Error(`upload ${up.status} ${(await up.text()).slice(0, 120)}`);
    stored = path;
  } catch (e) {
    console.error('[upscale] keeping fal copy:', (e as Error).message);
  }
  await admin
    .from('upscale_jobs')
    .update({ status: 'done', output_path: stored, updated_at: new Date().toISOString() })
    .eq('id', job.id)
    .eq('status', 'queued');
  console.log(`[upscale] job ${job.id} done → ${stored === path ? path : 'fal copy'}`);
}
