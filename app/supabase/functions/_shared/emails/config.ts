// Email settings in one place.

/** Who the emails come from. onboarding@resend.dev works without a domain, but Resend then
 *  only delivers to the address you signed up to Resend with. After verifying a domain in
 *  Resend, change this one line, e.g. 'Duoreels <hello@updates.duoreels.com>'. */
export const EMAIL_FROM = 'Duoreels <onboarding@resend.dev>';

/** The real web version of the app (GitHub Pages). Links open a screen with ?open=<route>. */
export const WEB_BASE = 'https://duoreels-team.github.io/duoreels-prototype/app-web';
export const webOpen = (route: string) => `${WEB_BASE}/?open=${route}`;

/** Logo, stripes and the sample-project photos, hosted on GitHub Pages. */
export const ASSET_BASE = 'https://duoreels-team.github.io/duoreels-prototype';

/** Dates in emails ("12.4") are shown in this time zone. */
export const TIME_ZONE = 'America/Los_Angeles';

/** Demo editors (the app's PEOPLE). Their emails go to the signed-in creator instead. */
export const DEMO_PEOPLE: Record<string, { name: string; last: string }> = {
  L: { name: 'Leo', last: 'Park' },
  J: { name: 'Jon', last: 'Diaz' },
  F: { name: 'Fay', last: '' },
  K: { name: 'Kai', last: '' },
  S: { name: 'Sara', last: 'Kim' },
  D: { name: 'Dani', last: '' },
  A: { name: 'Ava', last: 'Brooks' },
  R: { name: 'Rina', last: 'Sato' },
  T: { name: 'Tess', last: 'Ng' },
};
