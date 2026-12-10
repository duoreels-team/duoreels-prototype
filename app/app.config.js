/**
 * Extends app.json. Only matters for the web build (npm run build:web):
 *  • web.output "single": one index.html for the whole app, so it can be hosted as a
 *    plain static site (GitHub Pages) — no server needed.
 *  • EXPO_WEB_BASE_URL: the folder the site lives in, e.g. "/app" (duoreels.app/app, in the duoreels-site repo).
 * Expo Go and the dev server are not affected.
 */
module.exports = ({ config }) => {
  const base = process.env.EXPO_WEB_BASE_URL;
  return {
    ...config,
    web: { ...config.web, output: 'single' },
    experiments: { ...config.experiments, ...(base ? { baseUrl: base } : {}) },
  };
};
