/**
 * Projects as the editor sees them (prototype EDP / edOpen / edRow, 2edde01), built from
 * the real projects: whose turn, which version, price, rounds, due, paid.
 *  • done                      → Done (ed-done)
 *  • has a version (v1 or up)  → the real review screen (ed-project/[id]), like Morning routine
 *  • no version yet            → the project page (ed-proj) with "Upload v1"
 */
import { router } from 'expo-router';

import { doneDate, dotDate, type Project } from '@/lib/projects';

export type EdStatus = 'turn' | 'wait' | 'done';

export type EdP = {
  id: string;
  project: Project;
  t: string;
  st: EdStatus;
  /** Latest version (0 = none yet). */
  v: number;
  line: string;
  price: number;
  rounds: number;
  round: number;
  due: string;
  paid: string;
  tag: string | null;
};

export function edStatus(p: Project): EdStatus {
  if (p.status === 'done') return 'done';
  // Creator's "them" = the editor's turn; asking for a day waits on the creator.
  return p.turn === 'them' && !p.asks_extra_day ? 'turn' : 'wait';
}

/** creator = the creator's first name as the editor sees it; notes = open notes on the latest version. */
export function edView(p: Project, creator: string, notes = 0): EdP {
  const st = edStatus(p);
  const v = p.current_version;
  const due = dotDate(p.due_date);
  const paid = doneDate(p);
  const line =
    st === 'done'
      ? `${p.price === 0 ? 'Done' : 'Paid'} ${paid}`
      : st === 'wait'
        ? `v${Math.max(v, 1)} · ${creator} · ${p.asks_extra_day ? 'asked for +1 day' : 'reviewing'}`
        : `v${Math.max(v, 1)} · ${creator} · due ${due}`;
  const tag = st !== 'turn' ? null : !v ? 'NEW PROJECT' : notes ? `${notes} NEW NOTE${notes === 1 ? '' : 'S'}` : 'YOUR TURN';
  return {
    id: p.id,
    project: p,
    t: p.name,
    st,
    v,
    line,
    price: p.price ?? 75,
    rounds: Math.max(p.rounds, 1),
    round: Math.max(p.round, 1),
    due,
    paid,
    tag,
  };
}

/** prototype edOpen(): where a row goes. */
export function edOpen(p: Pick<EdP, 'id' | 'st' | 'v'>) {
  if (p.st === 'done') router.push(`/ed-done/${p.id}`);
  else if (p.v >= 1) router.push(`/ed-project/${p.id}`);
  else router.push(`/ed-proj/${p.id}`);
}
