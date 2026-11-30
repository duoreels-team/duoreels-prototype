/**
 * Web only: links like  …/app-web/?open=ed-project/<id>  open that screen once you're
 * signed in. GitHub Pages can't serve deep paths of a one-page app, so links carry the
 * screen in "?open=" (and the site's 404.html turns a deep path into that form).
 */
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

const KEY = 'duoreels-open';
const SAFE = /^[a-z-]+(\/[A-Za-z0-9-]+)*$/;

/** Call once at start-up: keeps the target for after sign-in and tidies the address bar. */
export function captureWebOpen() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const to = url.searchParams.get('open');
    if (!to) return;
    if (SAFE.test(to)) window.sessionStorage.setItem(KEY, to);
    url.searchParams.delete('open');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {}
}

/** In the signed-in layout: go to the kept screen, once. */
export function useWebOpen() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let to: string | null = null;
    try {
      to = window.sessionStorage.getItem(KEY);
      window.sessionStorage.removeItem(KEY);
    } catch {}
    if (!to || !SAFE.test(to)) return;
    const t = setTimeout(() => router.push(`/${to}` as never), 300);
    return () => clearTimeout(t);
  }, []);
}
