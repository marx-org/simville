import '../../../shared/contracts/index.ts';

export const SECURITY = {
  maxFrameBytes: 64 * 1024, // 64 KB WS frame limit
  maxQueueDepth: 100,
  maxPendingCommands: 1000,
  privatePorts: [22, 23, 3306, 5432, 6379, 27017, 9200, 11211],
  cloudMetadataIPs: ['169.254.169.254', 'fd00:ec2::254', '100.100.100.200'],
} as const;

export type AuthResult = { ok: true } | { ok: false; code: string; message: string };

/** 12 §12.1 operator token authentication. */
export function authenticate(providedToken: string, expectedToken: string): AuthResult {
  if (!providedToken) return { ok: false, code: 'AUTH_TOKEN_MISSING', message: 'operator token required' };
  if (providedToken !== expectedToken) return { ok: false, code: 'AUTH_TOKEN_INVALID', message: 'invalid operator token' };
  return { ok: true };
}

/** 12 §12.1 Origin header validation; null origin rejected. */
export function validateOrigin(origin: string | undefined, allowedOrigins: string[]): AuthResult {
  if (!origin) return { ok: false, code: 'ORIGIN_MISSING', message: 'Origin header required' };
  if (origin === 'null') return { ok: false, code: 'ORIGIN_NULL', message: 'null origin rejected' };
  if (!allowedOrigins.includes(origin)) {
    return { ok: false, code: 'ORIGIN_NOT_ALLOWED', message: `origin ${origin} not in allowlist` };
  }
  return { ok: true };
}

/** 12 §12.1 Host header validation. */
export function validateHost(host: string | undefined, allowedHosts: string[]): AuthResult {
  if (!host) return { ok: false, code: 'HOST_MISSING', message: 'Host header required' };
  const hostname = host.split(':')[0]!;
  if (!allowedHosts.includes(hostname)) {
    return { ok: false, code: 'HOST_NOT_ALLOWED', message: `host ${hostname} not in allowlist` };
  }
  return { ok: true };
}

/** 12 §12.4 endpoint allowlist with private-port and cloud-metadata escape prevention. */
export function isAllowedEndpoint(url: string, allowlist: string[], redirectLocation?: string): AuthResult {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, code: 'URL_INVALID', message: 'malformed URL' };
  }

  // Reject URL-token in query string
  if (parsed.searchParams.has('token') || parsed.searchParams.has('key') || parsed.searchParams.has('secret')) {
    return { ok: false, code: 'URL_TOKEN_REJECTED', message: 'token in URL query rejected' };
  }

  // Reject cloud metadata endpoints
  if ((SECURITY.cloudMetadataIPs as readonly string[]).includes(parsed.hostname)) {
    return { ok: false, code: 'CLOUD_METADATA_BLOCKED', message: 'cloud metadata endpoint blocked' };
  }

  // Check host:port against allowlist
  const hostPort = `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? 443 : 80)}`;
  if (!allowlist.includes(hostPort) && !allowlist.includes(parsed.hostname)) {
    return { ok: false, code: 'ENDPOINT_NOT_ALLOWED', message: `endpoint ${hostPort} not in allowlist` };
  }

  // Reject private ports
  const port = Number(parsed.port) || (parsed.protocol === 'https:' ? 443 : 80);
  if ((SECURITY.privatePorts as readonly number[]).includes(port)) {
    return { ok: false, code: 'PRIVATE_PORT_BLOCKED', message: `port ${port} is a private/system port` };
  }

  // Check redirect location if provided
  if (redirectLocation) {
    return isAllowedEndpoint(redirectLocation, allowlist);
  }

  return { ok: true };
}

/** 12 §12.4 frame size validation. */
export function validateFrameSize(frame: string | ArrayBuffer, maxBytes: number): AuthResult {
  const size = typeof frame === 'string' ? new TextEncoder().encode(frame).byteLength : frame.byteLength;
  if (size > maxBytes) {
    return { ok: false, code: 'FRAME_TOO_LARGE', message: `frame ${size} bytes exceeds limit ${maxBytes}` };
  }
  return { ok: true };
}

/** 12 §12.1 generated prose sanitization: no HTML execution, no CDN URLs. */
export function sanitizeProse(text: string): string {
  let safe = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '[script removed]')
    .replace(/<script\b[^>]*\/?>/gi, '[script removed]')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  // Strip CDN/external URLs (no runtime downloads)
  safe = safe.replace(/https?:\/\/[^\s]*/g, (url) => {
    if (url.includes('cdn.') || url.includes('.js') || url.includes('.wasm')) return '[url removed]';
    return url;
  });
  return safe;
}

/** 12 §12.1 credential redaction for logs/responses. */
export function redactCredentials(text: string): string {
  return text
    .replace(/(token|password|secret|key)=([^\s&;]+)/gi, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9_\-./]+/gi, 'Bearer [REDACTED]')
    .replace(/gho_[A-Za-z0-9]+/g, '[REDACTED]')
    .replace(/ghp_[A-Za-z0-9]+/g, '[REDACTED]')
    .replace(/sk-[A-Za-z0-9]+/g, '[REDACTED]');
}
