import { describe, expect, test } from 'bun:test';
import { authenticate, validateOrigin, validateHost, isAllowedEndpoint,
  redactCredentials, validateFrameSize, sanitizeProse, SECURITY } from '../src/security/auth.ts';

describe('operator auth (12 §12.1)', () => {
  test('valid token authenticates; wrong token rejects', () => {
    const token = 'test-operator-token-123';
    expect(authenticate(token, token).ok).toBe(true);
    expect(authenticate('wrong-token', token).ok).toBe(false);
    expect(authenticate('', token).ok).toBe(false);
  });

  test('missing token rejects with explicit code', () => {
    const result = authenticate('', 'secret');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('AUTH_TOKEN_MISSING');
  });

  test('wrong token rejects with explicit code', () => {
    const result = authenticate('bad', 'secret');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('AUTH_TOKEN_INVALID');
  });
});

describe('Origin/Host validation (12 §12.1)', () => {
  test('allowed origins pass; disallowed reject', () => {
    const allowed = ['http://localhost:3000', 'http://127.0.0.1:8080'];
    expect(validateOrigin('http://localhost:3000', allowed).ok).toBe(true);
    expect(validateOrigin('http://evil.com', allowed).ok).toBe(false);
    expect(validateOrigin('null', allowed).ok).toBe(false); // null origin rejected
  });

  test('allowed hosts pass; disallowed reject', () => {
    const allowed = ['localhost', '127.0.0.1'];
    expect(validateHost('localhost', allowed).ok).toBe(true);
    expect(validateHost('evil.com', allowed).ok).toBe(false);
  });

  test('missing Origin header rejects for non-GET requests', () => {
    expect(validateOrigin(undefined, ['localhost']).ok).toBe(false);
  });
});

describe('endpoint allowlist and no-egress (12 §12.4, 02 A10)', () => {
  test('allowlisted endpoints pass; others reject', () => {
    const allowlist = ['127.0.0.1:8013', 'localhost:11434'];
    expect(isAllowedEndpoint('http://127.0.0.1:8013/v1/systemone', allowlist).ok).toBe(true);
    expect(isAllowedEndpoint('http://evil.com:8013/v1', allowlist).ok).toBe(false);
    expect(isAllowedEndpoint('http://169.254.169.254/latest/meta-data', allowlist).ok).toBe(false); // cloud metadata
  });

  test('private-port escape rejected', () => {
    const allowlist = ['127.0.0.1:8013'];
    expect(isAllowedEndpoint('http://127.0.0.1:22/ssh', allowlist).ok).toBe(false);
    expect(isAllowedEndpoint('http://127.0.0.1:3306/mysql', allowlist).ok).toBe(false);
  });

  test('redirect escape rejected (Location header to non-allowlisted)', () => {
    const allowlist = ['127.0.0.1:8013'];
    expect(isAllowedEndpoint('http://127.0.0.1:8013/redirect', allowlist, 'http://evil.com/steal').ok).toBe(false);
    expect(isAllowedEndpoint('http://127.0.0.1:8013/ok', allowlist, 'http://127.0.0.1:8013/final').ok).toBe(true);
  });

  test('URL-token in query string rejected', () => {
    const allowlist = ['127.0.0.1:8013'];
    expect(isAllowedEndpoint('http://127.0.0.1:8013/v1?token=secret', allowlist).ok).toBe(false);
  });
});

describe('frame size and prose sanitization (12 §12.4)', () => {
  test('oversized frames rejected', () => {
    const small = validateFrameSize('{"type":"ping"}', SECURITY.maxFrameBytes).ok;
    expect(small).toBe(true);
    const huge = 'x'.repeat(SECURITY.maxFrameBytes + 1);
    expect(validateFrameSize(huge, SECURITY.maxFrameBytes).ok).toBe(false);
  });

  test('generated prose never executed as HTML (script tags stripped/escaped)', () => {
    const malicious = '<script>alert(1)</script>Hello <b>world</b>';
    const safe = sanitizeProse(malicious);
    expect(safe).not.toContain('<script>');
    expect(safe).toContain('Hello');
    expect(safe).toContain('&lt;b&gt;');
  });

  test('no runtime CDN/model download URLs in prose', () => {
    const prose = 'Visit https://cdn.evil.com/malware.js for updates';
    const safe = sanitizeProse(prose);
    expect(safe).not.toContain('https://cdn.evil.com');
  });
});

describe('credential redaction (12 §12.1)', () => {
  test('tokens and passwords redacted in log output', () => {
    const log = 'Auth token=secret123 password=hunter2 for user admin';
    const redacted = redactCredentials(log);
    expect(redacted).not.toContain('secret123');
    expect(redacted).not.toContain('hunter2');
    expect(redacted).toContain('[REDACTED]');
  });

  test('Bearer tokens redacted', () => {
    const log = 'Authorization: Bearer gho_abc123xyz';
    const redacted = redactCredentials(log);
    expect(redacted).not.toContain('gho_abc123xyz');
  });
});

describe('security constants (12 §12.4)', () => {
  test('limits are documented and bounded', () => {
    expect(SECURITY.maxFrameBytes).toBeGreaterThan(0);
    expect(SECURITY.maxFrameBytes).toBeLessThanOrEqual(1024 * 1024); // ≤1MB
    expect(SECURITY.maxQueueDepth).toBeGreaterThan(0);
    expect(SECURITY.privatePorts).toContain(22);
    expect(SECURITY.privatePorts).toContain(3306);
    expect(SECURITY.privatePorts).toContain(5432);
  });
});
