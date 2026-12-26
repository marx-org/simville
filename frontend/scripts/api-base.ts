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

/**
 * Operator token reaches the SPA shell only here, per request, from the
 * container/dev env (#44): the built JS bundle never carries it. Loopback-only
 * publishing bounds the exposure; without OPERATOR_TOKEN the shell stays
 * read-only. See docs/02 A21.
 */
export function injectApiToken(html: string, token?: string): string {
  if (!token) return html;
  return html.replace(
    /(<meta name="api-token" content=")[^"]*(")/,
    `$1${token}$2`,
  );
}
