/**
 * What happens to a project as it moves along — saved in Supabase.
 * The editor's side is a demo (prototype simUpload / simAsk) until editors are real people.
 */
import { isoDay } from '@/lib/dates';
import { isDemoMe, myId, person } from '@/lib/people';
import { editorName, type Project } from '@/lib/projects';
import { addDays, money, usd, type Note } from '@/lib/review';
import { supabase } from '@/lib/supabase';

type Result = { error: string | null };

const dotDay = (iso: string | null) => (iso ? `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}` : '');

function friendly(e: { message?: string } | null | undefined): string {
  if (!e) return "Couldn't save that. Try again.";
  return /network|fetch/i.test(e.message ?? '') ? "Can't reach Duoreels. Check your connection." : "Couldn't save that. Try again.";
}

/**
 * Something the OTHER person on the project should see (020): "Emily uploaded v2", "Gaby sent
 * 3 notes". Saved with audience 'members', so their phone shows it live (with a toast).
 * The demo account plays both sides itself, so it keeps the prototype's own rows.
 */
export async function shareActivity(p: Project, row: { title: (me: string) => string; body: string; tag?: string; tag_tone?: string; action?: 'review' | 'ask' | 'thread' }) {
  const me = myId();
  if (isDemoMe() || !me) return;
  await supabase.from('activity').insert({
    project_id: p.id,
    by_key: me,
    title: row.title(person(me).name),
    body: row.body,
    tag: row.tag ?? null,
    tag_tone: row.tag_tone ?? null,
    action: row.action ?? 'review',
    unread: true,
    audience: 'members',
  });
}

/* ---------- the editor uploads the next version (simUpload) ---------- */

export type VersionMedia = { video_path: string; thumb_path: string | null; media_kind: 'video' | 'image'; duration_seconds: number };

export async function simUpload(p: Project, given?: VersionMedia, whatChanged?: string): Promise<Result & { v?: number }> {
  const ed = p.editor_keys[0] ?? 'L';
  const v = Math.min(p.current_version + 1, 9);

  // The demo video: the first clip you uploaded in New project (a video if there is one).
  const { data: clips } = await supabase
    .from('footage')
    .select('file_path, thumb_path, mime_type, duration_seconds')
    .eq('project_id', p.id)
    .eq('kind', 'clip')
    .not('file_path', 'is', null)
    .order('created_at');
  const video = (clips ?? []).find((c) => c.mime_type?.startsWith('video/'));
  const photo = (clips ?? []).find((c) => c.mime_type?.startsWith('image/'));
  const fallback = p.cover_image?.startsWith('sample:') ? p.cover_image : 'sample:s23';
  const media: VersionMedia = given ?? (video
    ? { video_path: video.file_path!, thumb_path: video.thumb_path, media_kind: 'video', duration_seconds: Number(video.duration_seconds) || p.duration_seconds || 30 }
    : photo
      ? { video_path: photo.file_path!, thumb_path: photo.file_path, media_kind: 'image', duration_seconds: p.duration_seconds || 30 }
      : { video_path: fallback, thumb_path: fallback, media_kind: 'image', duration_seconds: p.duration_seconds || 30 });

  const { data: user } = await supabase.auth.getUser();
  const inserted = await supabase
    .from('versions')
    .insert({ project_id: p.id, number: v, uploaded_by: user.user?.id, by_key: ed, ...media })
    .select('id')
    .single();
  if (inserted.error) return { error: friendly(inserted.error) };

  const dur = Math.round(media.duration_seconds);
  const upd = await supabase
    .from('projects')
    .update({
      status: 'in_progress',
      done_kind: null,
      current_version: v,
      rounds: Math.max(p.rounds, v),
      round: v,
      new_version: true,
      asks_extra_day: false,
      turn: 'me',
      duration_seconds: dur,
    })
    .eq('id', p.id);
  if (upd.error) return { error: friendly(upd.error) };

  if (v > 1) {
    // Your earlier notes come back answered (prototype: "Fixed in vN").
    const { data: older } = await supabase.from('versions').select('id').eq('project_id', p.id).lt('number', v);
    const olderIds = (older ?? []).map((x) => x.id);
    if (olderIds.length) {
      await supabase
        .from('notes')
        .update({ reply_text: `Fixed in v${v}.`, reply_by_key: ed })
        .in('version_id', olderIds)
        .eq('by_key', 'M')
        .eq('status', 'sent')
        .is('reply_text', null);
    }
  }

  const body = whatChanged?.trim() ? `v${v} is up. ${whatChanged.trim()}` : `v${v} is up. Take a look when you can.`;
  if (isDemoMe()) {
    await supabase.from('activity').insert({ project_id: p.id, by_key: ed, title: `${editorName(p)} uploaded v${v}`, body, tag: `NEW V${v} · REVIEW`, tag_tone: 'violet', action: 'review' });
  } else {
    await shareActivity(p, { title: (me) => `${me} uploaded v${v}`, body, tag: `NEW V${v} · REVIEW`, tag_tone: 'violet' });
  }
  return { error: null, v };
}

/* ---------- the editor asks for one more day (simAsk) ---------- */

export async function simAsk(p: Project): Promise<Result> {
  const ed = p.editor_keys[0] ?? 'L';
  const upd = await supabase.from('projects').update({ asks_extra_day: true, turn: 'me' }).eq('id', p.id);
  if (upd.error) return { error: friendly(upd.error) };
  const due = p.due_date ?? isoDay(new Date());
  const tag = `REPLY BY ${Number(due.slice(5, 7))}.${Number(due.slice(8, 10))}`;
  const body = 'Could I have one more day? Want to redo the colour.';
  if (isDemoMe()) {
    await supabase.from('activity').insert({ project_id: p.id, by_key: ed, title: `${editorName(p)} asks for 1 more day`, body, tag, tag_tone: 'yellow', action: 'ask' });
  } else {
    await shareActivity(p, { title: (me) => `${me} asks for 1 more day`, body: `${p.name} · until ${dotDay(addDays(p.due_date, 1))}`, tag, tag_tone: 'yellow', action: 'ask' });
  }
  return { error: null };
}

/** Accept: the due date moves one day (and the first cut too, if v1 isn't in yet). */
export function askYesFields(p: Project) {
  const due = addDays(p.due_date, 1);
  const fields: Partial<Project> = { asks_extra_day: false, turn: 'them', due_date: due };
  if (!p.current_version && p.first_cut_at) {
    const d = new Date(p.first_cut_at);
    d.setDate(d.getDate() + 1);
    fields.first_cut_at = d.toISOString();
  }
  return fields;
}

export async function markProjectRead(projectId: string) {
  await supabase.from('activity').update({ unread: false }).eq('project_id', projectId).eq('unread', true);
}

export async function logActivity(row: { project_id: string | null; by_key: string; title: string; body: string; tag?: string; tag_tone?: string; unread?: boolean }) {
  await supabase.from('activity').insert({ action: 'review', unread: false, ...row });
}

/* ---------- send your notes (sendNotes) ---------- */

export async function sendNotes(p: Project, drafts: Note[]): Promise<Result> {
  if (!drafts.length) return { error: null };
  const n = await supabase.from('notes').update({ status: 'sent' }).in('id', drafts.map((d) => d.id));
  if (n.error) return { error: friendly(n.error) };
  const u = await supabase.from('projects').update({ new_version: false, turn: 'them' }).eq('id', p.id);
  if (u.error) return { error: friendly(u.error) };
  await markProjectRead(p.id);
  const k = drafts.length;
  await shareActivity(p, { title: (me) => `${me} sent ${k} note${k === 1 ? '' : 's'}`, body: `v${p.current_version} · ${p.name}`, tag: `${k} NEW NOTE${k === 1 ? '' : 'S'}`, tag_tone: 'violet' });
  return { error: null };
}

export async function unsendNotes(p: Project, drafts: Note[]) {
  await supabase.from('notes').update({ status: 'draft' }).in('id', drafts.map((d) => d.id));
  await supabase.from('projects').update({ new_version: true, turn: 'me' }).eq('id', p.id);
}

/* ---------- approve (approveYes) ---------- */

export async function approve(p: Project): Promise<Result> {
  const u = await supabase
    .from('projects')
    .update({ status: 'done', done_kind: 'done', new_version: false, turn: 'them', finished_at: isoDay(new Date()), approved_at: new Date().toISOString() })
    .eq('id', p.id);
  if (u.error) return { error: friendly(u.error) };
  await markProjectRead(p.id);
  await logActivity({
    project_id: p.id,
    by_key: 'M',
    title: `You approved ${p.name}`,
    body: money(p).free ? `You approved it · ${editorName(p)}'s final is ready` : `You approved it · ${usd(money(p).onApproval)} released to ${editorName(p)}`,
    tag: 'DONE',
    tag_tone: 'grey',
  });
  const m = money(p);
  await shareActivity(p, { title: (me) => `${me} approved ${p.name}`, body: m.free ? `v${p.current_version} is final` : `v${p.current_version} is final · ${usd(m.onApproval)} on its way to you`, tag: 'DONE', tag_tone: 'grey' });
  return { error: null };
}
