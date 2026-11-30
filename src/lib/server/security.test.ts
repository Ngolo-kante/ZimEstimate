import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enforceRateLimit,
  generateCsrfToken,
  getClientIp,
  sanitizeNumber,
  sanitizeText,
  sanitizeUrl,
  validateCsrfToken,
} from './security';

describe('security helpers', () => {
  const originalCsrfSecret = process.env.CSRF_SECRET;

  beforeEach(() => {
    process.env.CSRF_SECRET = 'test-csrf-secret';
  });

  afterEach(() => {
    if (originalCsrfSecret) {
      process.env.CSRF_SECRET = originalCsrfSecret;
    } else {
      delete process.env.CSRF_SECRET;
    }
  });

  it('generates and validates session-bound CSRF tokens', () => {
    const token = generateCsrfToken('session-123');
    expect(validateCsrfToken(token, 'session-123')).toBe(true);
    expect(validateCsrfToken(token, 'other-session')).toBe(false);
  });

  it('rejects expired CSRF tokens', () => {
    const start = 1_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);
    const token = generateCsrfToken('session-exp');
    nowSpy.mockReturnValue(start + 3_600_000 + 1);
    expect(validateCsrfToken(token, 'session-exp')).toBe(false);
    nowSpy.mockRestore();
  });

  it('sanitizes text input', () => {
    expect(sanitizeText('  hello\u0000 ')).toBe('hello');
  });

  it('sanitizes number input with bounds', () => {
    expect(sanitizeNumber('10', { min: 0, max: 5, fallback: 1 })).toBe(5);
    expect(sanitizeNumber('bad', { fallback: 3 })).toBe(3);
  });

  it('validates URLs', () => {
    expect(sanitizeUrl('https://example.com/path')).toBe('https://example.com/path');
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
  });

  it('uses the Vercel edge address and ignores other forwarding headers', () => {
    vi.stubEnv('VERCEL', '1');
    try {
      const request = new Request('https://zimestimate.com/api/support', {
        headers: { 'x-forwarded-for': '192.0.2.12', 'x-vercel-forwarded-for': '192.0.2.20' },
      });
      expect(getClientIp(request)).toBe('192.0.2.20');
      const missing = new Request('https://zimestimate.com/api/support', {
        headers: { 'x-forwarded-for': '192.0.2.12' },
      });
      expect(getClientIp(missing)).toBe('unknown');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('enforces rate limits after the threshold', async () => {
    const req = new Request('http://localhost/api/test', {
      headers: { 'x-forwarded-for': '127.0.0.1' },
    });

    const first = await enforceRateLimit(req, { keyPrefix: 'test', limit: 1, windowMs: 60_000 });
    expect(first).toBeNull();

    const second = await enforceRateLimit(req, { keyPrefix: 'test', limit: 1, windowMs: 60_000 });
    expect(second).not.toBeNull();
    expect(second?.status).toBe(429);
  });
});
