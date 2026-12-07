/**
 * Live updates (020). Supabase Realtime tells us when a row we're allowed to see changes;
 * screens listen here instead of each opening their own connection.
 *
 *  • 'news'     — someone else did something on one of my projects ("Emily uploaded v2").
 *  • 'invites'  — an invite to me appeared or changed.
 *  • 'refresh'  — the app came back to the front, or someone pulled to refresh.
 */
import { useEffect, useRef } from 'react';

export type LiveEvent =
  | { kind: 'news'; title: string; projectId: string | null }
  | { kind: 'invites' }
  | { kind: 'refresh' };

const listeners = new Set<(e: LiveEvent) => void>();

export function emitLive(e: LiveEvent) {
  listeners.forEach((l) => l(e));
}

export function onLive(cb: (e: LiveEvent) => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Call `cb` for every live event of this kind while the screen is mounted. */
export function useLive<K extends LiveEvent['kind']>(kind: K, cb: (e: Extract<LiveEvent, { kind: K }>) => void) {
  const ref = useRef(cb);
  useEffect(() => {
    ref.current = cb;
  });
  useEffect(
    () =>
      onLive((e) => {
        if (e.kind === kind) ref.current(e as Extract<LiveEvent, { kind: K }>);
      }),
    [kind],
  );
}
