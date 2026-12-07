/**
 * How each kind of outbox item goes up (lib/offline-queue keeps them; this sends them).
 * startOfflineQueue() runs once from the root layout.
 */
import { sendDm } from '@/lib/dms';
import { errorKind, isNetworkError } from '@/lib/errors';
import { isOffline } from '@/lib/net';
import { registerSender, startQueueTriggers, type SendResult } from '@/lib/offline-queue';
import { sendQueuedFile } from '@/lib/project-files';
import { insertNote, noteFailed, noteSent } from '@/lib/review-store';

const keep = (e: unknown): SendResult => (isOffline() || isNetworkError(e) || errorKind(e) === 'rate' ? { state: 'retry' } : { state: 'failed' });

let started = false;
export function startOfflineQueue() {
  if (started) return;
  started = true;

  registerSender('dm', async (item) => {
    const { row, error } = await sendDm(item.to, item.body, item.id);
    if (row) return { state: 'done', data: row };
    if (error) console.warn('[outbox] message', error.message);
    return keep(error);
  });

  registerSender('note', async (item) => {
    const res = await insertNote(item.row);
    if (res.note) {
      noteSent(item.projectId, res.note);
      return { state: 'done', data: res.note };
    }
    if (res.network) return { state: 'retry' };
    noteFailed(item.projectId, item.id);
    return { state: 'failed' };
  });

  registerSender('file', async (item) => ({ state: await sendQueuedFile(item) }));

  startQueueTriggers();
}
