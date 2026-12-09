/**
 * Real links (no made-up domains). Everything that points at the web goes through here,
 * so a real domain later is a one-line change (WEB_BASE).
 *
 * The web version is this same app built for the browser (npm run build:web → ../app-web,
 * served by GitHub Pages). Same sign-in, same Supabase data as the phone.
 *   WEB_BASE                    → your projects
 *   WEB_BASE/?open=ed-project/<id> → one project (the editor's review screen), after sign-in
 */
import type { Project } from '@/lib/projects';

export const WEB_BASE = 'https://duoreels.app/app';

/** The project on a computer, or the project list when there is no project. */
export function webLink(p?: Pick<Project, 'id'> | null, email?: string) {
  const q = [p?.id ? `open=ed-project/${p.id}` : '', email ? `email=${encodeURIComponent(email)}` : ''].filter(Boolean).join('&');
  return q ? `${WEB_BASE}/?${q}` : `${WEB_BASE}/`;
}

/** "duoreels-team.github.io/…/ed-project/1a2b…" — short enough for one line; Copy gives the full link. */
export function shortLink(url: string) {
  const bare = url.replace(/^https?:\/\//, '');
  const [host, ...rest] = bare.split('/');
  if (rest.length <= 1) return bare;
  const tail = rest.slice(-2).join('/');
  return `${host}/…/${tail.length > 24 ? `${tail.slice(0, 22)}…` : tail}`;
}
