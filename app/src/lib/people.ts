/**
 * People in the prototype (PPL). Editors stay demo people (by letter) until a
 * real editor accepts an invite. Colours follow CLAUDE.md "People".
 */
export const PEOPLE = {
  M: { name: 'Maya', last: '', color: '#8E6CFF' },
  L: { name: 'Leo', last: 'Park', color: '#3D8BFF' },
  J: { name: 'Jon', last: 'Diaz', color: '#FF9A4D' },
  F: { name: 'Fay', last: '', color: '#2EC4B6' },
  K: { name: 'Kai', last: '', color: '#C08BFF' },
  S: { name: 'Sara', last: 'Kim', color: '#2EC4B6' },
  D: { name: 'Dani', last: '', color: '#2EC4B6' },
  // Creators who find the editor in the marketplace (prototype 2edde01).
  A: { name: 'Ava', last: 'Brooks', color: '#FF9A4D' },
  R: { name: 'Rina', last: 'Sato', color: '#C08BFF' },
  T: { name: 'Tess', last: 'Ng', color: '#2EC4B6' },
  // Not a person: a real account's project with no editor yet (017 / 020 "Decide later").
  E: { name: 'No editor yet', last: '', color: '#3D8BFF' },
  // Not a person any more: someone who deleted their account (021). Their delivered work stays.
  X: { name: 'Deleted user', last: '', color: '#A1A1AA' },
} as const;

export type PersonKey = keyof typeof PEOPLE;

type Person = { name: string; last: string; color: string; photo?: string | null };

/**
 * Real people (017): a real editor's key is their account id. Their name and photo come
 * from the Marketplace list (market_editors) and are remembered here so every avatar and
 * "with …" line can show them.
 */
const REAL = new Map<string, Person>();

export function rememberPerson(key: string, name: string, photo?: string | null, color = '#3D8BFF', keepPhoto = false) {
  const [first, ...rest] = (name || 'Someone').trim().split(/\s+/);
  // keepPhoto: Messages only know the creator photo, so they never replace the editor photo
  // a project already showed for that person (029: two photos per account).
  const known = keepPhoto ? REAL.get(key) : undefined;
  REAL.set(key, { name: first, last: rest.join(' '), color: known?.color ?? color, photo: known ? known.photo : (photo ?? null) });
}

/** A real person (not one of the prototype's letters). */
export const isRealKey = (key: string | null | undefined) => !!key && key.length > 1;

/**
 * Who is signed in (set by the auth provider). Lets a real account show the OTHER person on a
 * project by their real name and photo, and treat its own id like "M" (you).
 */
let ME: { id: string | null; demo: boolean } = { id: null, demo: false };
export function setMe(id: string | null, demo: boolean) {
  ME = { id, demo };
}
export const myId = () => ME.id;
/** This key is me (my letter "M" or my own account id). */
export const isMe = (key: string | null | undefined) => key === 'M' || (!!key && key === ME.id);

/**
 * The creator of a project as a person key: "M" when it's me (or on the demo account, where
 * the prototype's Maya is you), otherwise the owner's account id.
 */
export function creatorKey(p: { owner_id: string }) {
  return ME.demo || p.owner_id === ME.id ? 'M' : p.owner_id;
}

/**
 * The creator's first name as the other person sees it: the owner's real name. On the demo
 * account (and on my own projects) it's `mine` — the prototype's "Maya" is you there.
 */
export function creatorName(p: { owner_id: string }, mine: string) {
  const k = creatorKey(p);
  return k === 'M' ? mine : person(k).name;
}

/** Are we on the demo account (sample names allowed)? */
export const isDemoMe = () => ME.demo;

export function person(key: string | null | undefined): Person {
  if (key && REAL.has(key)) return REAL.get(key)!;
  if (key === 'X') return PEOPLE.X;
  if (isRealKey(key)) return { name: 'Editor', last: '', color: '#3D8BFF' };
  return PEOPLE[(key ?? 'L') as PersonKey] ?? PEOPLE.L;
}
