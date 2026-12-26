/**
 * Prod API wiring (11 §11.1): the built shell keeps the dev api-base meta
 * (the vite origin, same-origin via the dev proxy); the static server
 * rewrites it to the deployed backend URL (API_BASE env) at serve time —
 * no rebuild, no secrets in the bundle.
 */
export function injectApiBase(html: string, apiBase?: string): string {
  if (!apiBase) return html;
  return html.replace(
    /(<meta name="api-base" content=")[^"]*(")/,
    `$1${apiBase}$2`,
  );
}
