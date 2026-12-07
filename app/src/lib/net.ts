/**
 * Is the phone online? (@react-native-community/netinfo, works in Expo Go and on the web.)
 *
 *  • true  — connected and the internet answers
 *  • false — no connection, or connected but the internet doesn't answer (isInternetReachable false)
 *  • null  — not known yet (isInternetReachable null): treated as online, never as offline
 *
 * One NetInfo listener for the whole app; screens read it with useOnline(), plain code with
 * isOffline(), and the offline queue waits for onBackOnline().
 */
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useSyncExternalStore } from 'react';

let online: boolean | null = null;
const listeners = new Set<() => void>();
const backOnline = new Set<() => void>();
let started = false;

function read(s: NetInfoState): boolean | null {
  if (s.isConnected === false) return false;
  if (s.isInternetReachable === false) return false;
  if (s.isConnected === null) return null;
  return true;
}

/** The banner (components/brand/offline-banner): 'offline', 'back' for 2 s after, or null. */
let banner: 'offline' | 'back' | null = null;
let bannerTimer: ReturnType<typeof setTimeout> | null = null;

function update(next: boolean | null) {
  const was = online;
  if (next === was) return;
  online = next;
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = null;
  if (next === false) banner = 'offline';
  else if (banner === 'offline') {
    banner = 'back';
    bannerTimer = setTimeout(() => {
      banner = null;
      listeners.forEach((l) => l());
    }, 2000);
  }
  listeners.forEach((l) => l());
  // Coming back (or learning we're online at start): send what's waiting.
  if (next === true && was !== true) backOnline.forEach((cb) => cb());
}

function start() {
  if (started) return;
  started = true;
  NetInfo.addEventListener((s) => update(read(s)));
  NetInfo.fetch()
    .then((s) => update(read(s)))
    .catch(() => undefined);
}

/** true / false / null (unknown). */
export function getOnline() {
  start();
  return online;
}

/** Only true when we know we're offline (unknown counts as online). */
export function isOffline() {
  return getOnline() === false;
}

/** Called each time the phone gets back online. Returns the unsubscribe. */
export function onBackOnline(cb: () => void) {
  start();
  backOnline.add(cb);
  return () => {
    backOnline.delete(cb);
  };
}

/** Resolves when the phone is online (at once if it already is, or if we don't know). */
export function whenOnline(): Promise<void> {
  if (!isOffline()) return Promise.resolve();
  return new Promise((resolve) => {
    const off = onBackOnline(() => {
      off();
      resolve();
    });
  });
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** false only when we know the phone is offline; true otherwise (online or unknown). */
export function useOnline() {
  return useSyncExternalStore(subscribe, () => online !== false);
}

/** What the top banner shows: 'offline', 'back' (2 s after reconnecting) or null. */
export function useNetBanner() {
  return useSyncExternalStore(subscribe, () => banner);
}
