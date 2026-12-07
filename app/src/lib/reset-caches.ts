/**
 * Everything kept in the phone's memory for the signed-in person (saved editors, file lists,
 * private file links, the editor page…). Each place registers how to forget its data;
 * the auth provider calls resetUserCaches() when someone signs out or another email signs in.
 */
import { setEditorMode } from '@/constants/brand';

const resets = new Set<() => void>([() => setEditorMode(false)]);

export function onUserChange(reset: () => void) {
  resets.add(reset);
}

export function resetUserCaches() {
  resets.forEach((r) => {
    try {
      r();
    } catch (e) {
      console.warn('[reset] failed', e);
    }
  });
}
