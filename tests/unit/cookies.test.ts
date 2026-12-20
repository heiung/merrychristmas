import { describe, expect, it } from 'vitest';
import {
  clearCookie,
  COOKIE_MAX_AGE_400_DAYS,
  isSecureRequest,
  parseCookies,
  serializeCookie,
} from '../../server/cookies';

describe('server/cookies', () => {
  describe('parseCookies', () => {
    it('returns an empty object when header is missing or blank', () => {
      expect(parseCookies(undefined)).toEqual({});
      expect(parseCookies('')).toEqual({});
      expect(parseCookies('   ')).toEqual({});
    });

    it('parses multiple cookies and preserves "=" inside values', () => {
      const parsed = parseCookies(
        'tree_owner=abc%3D123; device_id=tok=en==; malformed; =missingName; empty=',
      );
      expect(parsed).toEqual({
        tree_owner: 'abc=123',
        device_id: 'tok=en==',
        empty: '',
      });
    });

    it('accepts an array of Cookie headers and tolerates malformed percent-encoding', () => {
      const parsed = parseCookies(['a=hello%20world', 'b=%E0%A4%A']);
      expect(parsed).toEqual({
        a: 'hello world',
        b: '%E0%A4%A',
      });
    });
  });

  describe('serializeCookie', () => {
    it('defaults to HttpOnly, Secure, SameSite=Lax, Path=/', () => {
      const header = serializeCookie('tree_owner', 'secret-token');
      expect(header).toBe('tree_owner=secret-token; Path=/; HttpOnly; Secure; SameSite=Lax');
    });

    it('supports Max-Age (400 days), Expires, Domain, SameSite, and explicit opt-outs', () => {
      expect(COOKIE_MAX_AGE_400_DAYS).toBe(400 * 24 * 60 * 60);

      const header = serializeCookie('tree_owner', 'tok 1+2', {
        maxAge: COOKIE_MAX_AGE_400_DAYS,
        path: '/cay',
        sameSite: 'Strict',
        secure: false,
        httpOnly: true,
      });
      expect(header).toBe(
        `tree_owner=tok%201%2B2; Max-Age=${COOKIE_MAX_AGE_400_DAYS}; Path=/cay; HttpOnly; SameSite=Strict`,
      );

      const expires = new Date('2027-01-01T00:00:00.000Z');
      const withExpires = serializeCookie('guest_dev', 'xyz', {
        expires,
        domain: 'example.com',
        httpOnly: false,
      });
      expect(withExpires).toBe(
        'guest_dev=xyz; Domain=example.com; Path=/; Expires=Fri, 01 Jan 2027 00:00:00 GMT; Secure; SameSite=Lax',
      );
    });

    it('rejects invalid cookie names or header-injecting attributes', () => {
      expect(() => serializeCookie('', 'val')).toThrow();
      expect(() => serializeCookie('bad name', 'val')).toThrow();
      expect(() => serializeCookie('bad;name', 'val')).toThrow();
      expect(() => serializeCookie('good', 'val', { path: '/\r\nSet-Cookie: evil=1' })).toThrow();
      expect(() => serializeCookie('good', 'val', { domain: 'example.com; evil' })).toThrow();
    });
  });

  describe('clearCookie', () => {
    it('clears a cookie with Max-Age=0 while retaining safe defaults', () => {
      expect(clearCookie('tree_owner')).toBe(
        'tree_owner=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax',
      );
      expect(clearCookie('tree_owner', { secure: false, path: '/api' })).toBe(
        'tree_owner=; Max-Age=0; Path=/api; HttpOnly; SameSite=Lax',
      );
    });
  });

  describe('isSecureRequest', () => {
    it('detects HTTPS from proxy header, TLS socket, or production environment', () => {
      expect(isSecureRequest({ headers: { 'x-forwarded-proto': 'https' } }, {})).toBe(true);
      expect(isSecureRequest({ headers: { 'x-forwarded-proto': 'https, http' } }, {})).toBe(true);
      expect(isSecureRequest({ headers: {}, encrypted: true }, {})).toBe(true);
      expect(isSecureRequest({ headers: {} }, { NODE_ENV: 'production' })).toBe(true);
      expect(isSecureRequest({ headers: {} }, { VERCEL_ENV: 'production' })).toBe(true);
    });

    it('returns false for plain HTTP local development', () => {
      expect(isSecureRequest({ headers: { 'x-forwarded-proto': 'http' } }, {})).toBe(false);
      expect(isSecureRequest({ headers: {}, encrypted: false }, { NODE_ENV: 'development' })).toBe(
        false,
      );
    });
  });
});
