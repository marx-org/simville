/** 12 §12.4 / 07 §7.3: model endpoints need allowlisted scheme/host/port, private addresses, no userinfo. */
const BLOCKED_PORTS = new Set([22, 23, 3306, 5432, 6379, 27017, 9200, 11211]);
const TOKEN_PARAMS = new Set(['token', 'key', 'secret']);

function isPrivateHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  if (/^10\./.test(hostname)) return true;
  if (/^192\.168\./.test(hostname)) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname)) return true;
  if (/^::1$/.test(hostname) || hostname === '[::1]') return true;
  return false;
}

export function validateModelEndpoint(url: string): { ok: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: 'URL_INVALID' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'SCHEME_NOT_ALLOWED' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'USERINFO_REJECTED' };
  }
  for (const param of TOKEN_PARAMS) {
    if (parsed.searchParams.has(param)) return { ok: false, reason: 'URL_TOKEN_REJECTED' };
  }
  if (!isPrivateHost(parsed.hostname)) {
    return { ok: false, reason: 'HOST_NOT_PRIVATE' };
  }
  const port = parsed.port === '' ? (parsed.protocol === 'https:' ? 443 : 80) : Number(parsed.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, reason: 'PORT_INVALID' };
  }
  if (BLOCKED_PORTS.has(port)) {
    return { ok: false, reason: 'PORT_BLOCKED' };
  }
  return { ok: true };
}

/** OpenAI-style API base → chat completions URL, appended exactly once (never /v1/v1). */
export function chatCompletionsUrl(endpoint: string): string {
  const base = endpoint.replace(/\/+$/, '');
  if (base.endsWith('/chat/completions')) return base;
  if (base.endsWith('/v1')) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}
