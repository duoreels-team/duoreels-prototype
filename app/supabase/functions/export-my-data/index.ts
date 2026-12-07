// Supabase Edge Function: export-my-data
//
// "Download my data" on Me: everything Duoreels keeps about the signed-in person, as JSON,
// plus private links (valid 7 days) to their files.
//
//   POST {} → { exported_at, user, profile, projects, notes, dms, activity, invites,
//               editor_page, saved_editors, brief_templates, payments (paid or earned), payout_accounts,
//               subscriptions, purchases, files: [{ path, url }] }
//   Errors: { error, code: "signin" | "setup" | "failed" }
//
// Uses the service role with explicit "this person" filters on every query. Tables a later part
// creates (payments, payout_accounts, subscriptions, purchases — 023) are skipped while missing.
// Deploy: app/deploy-functions.command

import { adminClient, caller, cors, json, missing, walk } from '../_shared/account.ts';

const WEEK = 7 * 24 * 60 * 60;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const user = await caller(req);
  if (!user) return json({ error: 'Not signed in', code: 'signin' }, 401);
  const admin = adminClient();
  if (!admin) return json({ error: 'Not set up', code: 'setup' }, 500);
  const uid = user.id;

  /** Rows, or [] when the table isn't there yet / the query fails (logged by name). */
  async function rows<T = Record<string, unknown>>(name: string, q: PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>): Promise<T[]> {
    const { data, error } = await q;
    if (error) {
      console.log(`[export-my-data] ${name}: ${missing(error) ? 'skipped (not set up yet)' : `failed ${error.code ?? ''}`}`);
      return [];
    }
    return (Array.isArray(data) ? data : data ? [data] : []) as T[];
  }

  try {
    const profile = (await rows('profile', admin.from('profiles').select('*').eq('id', uid)))[0] ?? null;

    // Projects they own or are on.
    const owned = await rows<{ id: string }>('projects owned', admin.from('projects').select('*').eq('owner_id', uid));
    const memberOf = await rows<{ project_id: string }>('memberships', admin.from('project_members').select('project_id').eq('user_id', uid));
    const ownedIds = owned.map((p) => p.id);
    const otherIds = memberOf.map((m) => m.project_id).filter((id) => !ownedIds.includes(id));
    const others = otherIds.length ? await rows<{ id: string }>('projects joined', admin.from('projects').select('*').in('id', otherIds)) : [];
    const allIds = [...ownedIds, ...otherIds];

    const versions = allIds.length
      ? await rows<{ id: string; project_id: string; uploaded_by: string | null; video_path: string | null; thumb_path: string | null }>('versions', admin.from('versions').select('*').in('project_id', allIds).order('number'))
      : [];
    const footage = allIds.length ? await rows<{ project_id: string; added_by: string | null }>('footage', admin.from('footage').select('*').in('project_id', allIds)) : [];
    const notes = await rows('notes', admin.from('notes').select('*').eq('author_id', uid).order('created_at'));

    const projects = [...owned.map((p) => ({ ...p, role: 'owner' })), ...others.map((p) => ({ ...p, role: 'member' }))].map((p) => ({
      ...p,
      versions: versions.filter((v) => v.project_id === p.id),
      footage: footage.filter((f) => f.project_id === p.id),
    }));

    const email = (user.email ?? '').toLowerCase();
    const [dms, activity, invitesMade, invitesToMe, editorPage, saved, templates, payments, payouts, subscriptions, purchases] = await Promise.all([
      rows('dms', admin.from('dms').select('*').or(`sender_id.eq.${uid},recipient_id.eq.${uid}`).order('created_at')),
      rows('activity', admin.from('activity').select('*').eq('owner_id', uid).order('created_at')),
      rows('invites made', admin.from('invites').select('*').eq('invited_by', uid)),
      email ? rows('invites to me', admin.from('invites').select('*').ilike('email', email.replace(/[\\%_]/g, (c) => `\\${c}`))) : Promise.resolve([]),
      rows('editor page', admin.from('editor_pages').select('*').eq('owner_id', uid)),
      rows('saved editors', admin.from('saved_editors').select('*').eq('owner_id', uid)),
      rows('brief templates', admin.from('brief_templates').select('*').eq('owner_id', uid)),
      rows('payments', admin.from('payments').select('*').or(`user_id.eq.${uid},editor_id.eq.${uid}`).order('created_at')),
      rows('payout accounts', admin.from('payout_accounts').select('*').eq('user_id', uid)),
      rows('subscriptions', admin.from('subscriptions').select('*').eq('user_id', uid)),
      rows('purchases', admin.from('purchases').select('*').eq('user_id', uid).order('created_at')),
    ]);

    // Files: everything in the projects they own, what they added to others', and their photos.
    const paths = new Set<string>();
    for (const id of ownedIds) for (const p of await walk(admin, 'project-files', id)) paths.add(p);
    for (const v of versions) {
      if (v.uploaded_by !== uid) continue;
      for (const p of [v.video_path, v.thumb_path]) if (p && !/^(https?:|sample:)/i.test(p)) paths.add(p);
    }
    for (const f of footage as { added_by: string | null; file_path?: string | null; thumb_path?: string | null }[]) {
      if (f.added_by !== uid) continue;
      for (const p of [f.file_path, f.thumb_path]) if (p && !/^(https?:|sample:)/i.test(p)) paths.add(p);
    }
    const files: { path: string; url: string }[] = [];
    const list = [...paths];
    for (let i = 0; i < list.length; i += 100) {
      const { data } = await admin.storage.from('project-files').createSignedUrls(list.slice(i, i + 100), WEEK);
      for (const s of data ?? []) if (s.signedUrl && s.path) files.push({ path: `project-files/${s.path}`, url: s.signedUrl });
    }
    const photos = await walk(admin, 'avatars', uid);
    if (photos.length) {
      const { data } = await admin.storage.from('avatars').createSignedUrls(photos, WEEK);
      for (const s of data ?? []) if (s.signedUrl && s.path) files.push({ path: `avatars/${s.path}`, url: s.signedUrl });
    }

    console.log(`[export-my-data] ok: ${projects.length} projects, ${files.length} files`);
    return json({
      exported_at: new Date().toISOString(),
      user: { id: uid, email: user.email ?? null, created_at: user.created_at, last_sign_in_at: user.last_sign_in_at ?? null },
      profile,
      projects,
      notes,
      dms,
      activity,
      invites: { sent: invitesMade, received: invitesToMe },
      editor_page: editorPage[0] ?? null,
      saved_editors: saved,
      brief_templates: templates,
      payments,
      payout_accounts: payouts,
      subscriptions,
      purchases,
      files,
      links_valid_until: new Date(Date.now() + WEEK * 1000).toISOString(),
    });
  } catch (e) {
    console.log(`[export-my-data] failed ${(e as Error).message}`);
    return json({ error: 'Could not export', code: 'failed' }, 500);
  }
});
