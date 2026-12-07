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
  // Not a person: a real account's project before any editor is invited (017).
  E: { name: 'Editor', last: '', color: '#3D8BFF' },
} as const;

export type PersonKey = keyof typeof PEOPLE;

type Person = { name: string; last: string; color: string; photo?: string | null };

/**
 * Real people (017): a real editor's key is their account id. Their name and photo come
 * from the Marketplace list (market_editors) and are remembered here so every avatar and
 * "with …" line can show them.
 */
const REAL = new Map<string, Person>();

export function rememberPerson(key: string, name: string, photo?: string | null) {
  const [first, ...rest] = (name || 'Editor').trim().split(/\s+/);
  REAL.set(key, { name: first, last: rest.join(' '), color: '#3D8BFF', photo: photo ?? null });
}

/** A real person (not one of the prototype's letters). */
export const isRealKey = (key: string | null | undefined) => !!key && key.length > 1;

export function person(key: string | null | undefined): Person {
  if (key && REAL.has(key)) return REAL.get(key)!;
  if (isRealKey(key)) return { name: 'Editor', last: '', color: '#3D8BFF' };
  return PEOPLE[(key ?? 'L') as PersonKey] ?? PEOPLE.L;
}
