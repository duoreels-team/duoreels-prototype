/**
 * AI 4K (Final screen): the upscale-4k Edge Function sends the final to fal.ai (Topaz, 2×),
 * fal calls upscale-webhook when it's done, and the 4K copy lands next to the final in
 * storage. public.upscale_jobs (022) says where it is; it arrives here live.
 *
 * Cost: 1 AI credit per second of video, at least 5 (SVIP: included). Up to 3 minutes.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { handleSessionExpired, isNetworkError } from '@/lib/errors';
import { isOffline } from '@/lib/net';
import { supabase } from '@/lib/supabase';

export type UpscaleJob = { id: string; project_id: string; version_id: string; status: 'queued' | 'done' | 'failed'; output_path: string | null; created_at: string };
export type UpscaleFail = 'signin' | 'credits' | 'busy' | 'setup' | 'bad' | 'long' | 'offline' | 'rate';

export const UPSCALE_MAX_SECONDS = 180;

/** Same as the server: 1 credit a second, at least 5; unknown length counts as 60 s. */
export function upscaleCost(seconds: number | null | undefined) {
  return Math.max(5, Math.ceil(seconds && seconds > 0 ? seconds : 60));
}

export const UPSCALE_FAIL_TEXT: Record<UpscaleFail, string> = {
  signin: 'Please sign back in',
  credits: 'Not enough AI credits for 4K',
  busy: 'AI 4K is busy · try again later',
  setup: '4K isn’t switched on yet',
  bad: 'Only uploaded videos can go 4K',
  long: '4K works on videos up to 3 minutes',
  offline: 'You’re offline · try 4K when you’re back',
  rate: 'Too many tries · wait a minute',
};

async function call(body: Record<string, unknown>): Promise<{ job: UpscaleJob | null; fail?: UpscaleFail }> {
  if (isOffline()) return { job: null, fail: 'offline' };
  try {
    const { data, error } = await supabase.functions.invoke<{ job: UpscaleJob | null }>('upscale-4k', { body });
    if (!error && data) return { job: data.job };
    if (error instanceof FunctionsHttpError) {
      const status = error.context?.status;
      let b: { code?: UpscaleFail } | null = null;
      try {
        b = (await error.context.json()) as { code?: UpscaleFail };
      } catch {}
      console.warn('[4k] failed', status, b?.code ?? '');
      if (b?.code === 'signin' || status === 401) handleSessionExpired();
      if (b?.code && b.code in UPSCALE_FAIL_TEXT) return { job: null, fail: b.code };
      if (status === 404) return { job: null, fail: 'setup' };
      if (status === 401) return { job: null, fail: 'signin' };
      if (status === 429) return { job: null, fail: 'rate' };
    } else if (isNetworkError(error)) return { job: null, fail: 'offline' };
  } catch (e) {
    console.warn('[4k] threw', e instanceof Error ? e.message : e);
    if (isNetworkError(e)) return { job: null, fail: 'offline' };
  }
  return { job: null, fail: 'busy' };
}

export const startUpscale = (versionId: string) => call({ versionId });
const checkUpscale = (jobId: string) => call({ mode: 'check', jobId });

/** The newest AI 4K job for this version, live. null = none yet; undefined = loading. */
export function useUpscaleJob(versionId: string | undefined) {
  const [job, setJob] = useState<UpscaleJob | null | undefined>(undefined);

  useEffect(() => {
    if (!versionId) return;
    let live = true;
    supabase
      .from('upscale_jobs')
      .select('id, project_id, version_id, status, output_path, created_at')
      .eq('version_id', versionId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => live && setJob((data as UpscaleJob | null) ?? null));
    const ch = supabase
      .channel(`upscale-${versionId}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'upscale_jobs', filter: `version_id=eq.${versionId}` }, (p) => {
        const row = p.new as UpscaleJob;
        if (row?.id) setJob((cur) => (!cur || cur.id === row.id || row.created_at >= cur.created_at ? row : cur));
      })
      .subscribe();
    return () => {
      live = false;
      supabase.removeChannel(ch);
    };
  }, [versionId]);

  // Still upscaling: ask fal now and then too, in case the webhook was missed.
  const queuedId = job?.status === 'queued' ? job.id : null;
  useEffect(() => {
    if (!queuedId) return;
    const t = setInterval(async () => {
      const r = await checkUpscale(queuedId);
      if (r.job && r.job.status !== 'queued') setJob(r.job);
    }, 90_000);
    return () => clearInterval(t);
  }, [queuedId]);

  return [job, setJob] as const;
}
