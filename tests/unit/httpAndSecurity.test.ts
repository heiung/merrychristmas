import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createSystemClock } from '../../server/clock';
import {
  DEFAULT_MAX_BODY_BYTES,
  jsonResponse,
  noContentResponse,
  parsePreparsedBody,
  readJsonBodyFromStream,
} from '../../server/http';
import {
  extractClientIp,
  generateRandomToken,
  hashClientIp,
  sha256Hex,
  timingSafeEqualHex,
} from '../../server/security';

describe('server/http', () => {
  describe('jsonResponse & noContentResponse', () => {
    it('sets Cache-Control: no-store and X-Content-Type-Options: nosniff by default', () => {
      const res = jsonResponse(200, { ok: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect(res.headers?.['Cache-Control']).toBe('no-store');
      expect(res.headers?.['X-Content-Type-Options']).toBe('nosniff');

      const empty = noContentResponse({ cookies: ['a=1; HttpOnly; Secure; SameSite=Lax'] });
      expect(empty.status).toBe(204);
      expect(empty.body).toBeUndefined();
      expect(empty.headers?.['Cache-Control']).toBe('no-store');
      expect(empty.cookies).toEqual(['a=1; HttpOnly; Secure; SameSite=Lax']);
    });

    it('only changes Cache-Control when explicitly declared via cacheControl option', () => {
      const cached = jsonResponse(
        200,
        { ok: true },
        { cacheControl: 'public, max-age=60', headers: { 'X-Custom': '1' } },
      );
      expect(cached.headers?.['Cache-Control']).toBe('public, max-age=60');
      expect(cached.headers?.['X-Custom']).toBe('1');
      expect(cached.headers?.['X-Content-Type-Options']).toBe('nosniff');
    });
  });

  describe('body reading with configurable size limit', () => {
    it('defaults to 32 KB limit to accommodate 5000-char Vietnamese wishes', () => {
      expect(DEFAULT_MAX_BODY_BYTES).toBe(32 * 1024);
    });

    it('reads valid JSON from a Node stream and enforces multi-byte UTF-8 byte limits', async () => {
      const okStream = Readable.from([Buffer.from(JSON.stringify({ text: 'Chúc Giáng sinh!' }))]);
      const okRes = await readJsonBodyFromStream(okStream, undefined, { maxBytes: 1024 });
      expect(okRes).toEqual({ ok: true, data: { text: 'Chúc Giáng sinh!' } });

      // Vietnamese "ữ" is 3 bytes in UTF-8; 600 chars => >1800 bytes > 1024 bytes
      const largePayload = JSON.stringify({ text: 'ữ'.repeat(600) });
      const bigStream = Readable.from([Buffer.from(largePayload, 'utf8')]);
      const bigRes = await readJsonBodyFromStream(bigStream, undefined, { maxBytes: 1024 });
      expect(bigRes.ok).toBe(false);
      if (!bigRes.ok) {
        expect(bigRes.status).toBe(413);
        expect(bigRes.code).toBe('payload_too_large');
      }
    });

    it('rejects stream fast via Content-Length, empty body, and invalid JSON', async () => {
      const fastFail = await readJsonBodyFromStream(Readable.from([]), '40000', {
        maxBytes: 16 * 1024,
      });
      expect(fastFail.ok).toBe(false);
      if (!fastFail.ok) {
        expect(fastFail.status).toBe(413);
      }

      const empty = await readJsonBodyFromStream(Readable.from(['   ']), undefined);
      expect(empty.ok).toBe(false);
      if (!empty.ok) {
        expect(empty.status).toBe(400);
        expect(empty.code).toBe('empty_body');
      }

      const badJson = await readJsonBodyFromStream(Readable.from(['{invalid']), undefined);
      expect(badJson.ok).toBe(false);
      if (!badJson.ok) {
        expect(badJson.status).toBe(400);
        expect(badJson.code).toBe('invalid_json');
      }
    });

    it('parses pre-parsed Vercel bodies (object, string, Buffer) with byte limits', () => {
      expect(parsePreparsedBody({ a: 1 }, undefined, { maxBytes: 1024 })).toEqual({
        ok: true,
        data: { a: 1 },
      });

      expect(parsePreparsedBody('{"a":2}', undefined, { maxBytes: 1024 })).toEqual({
        ok: true,
        data: { a: 2 },
      });

      expect(
        parsePreparsedBody(Buffer.from('{"a":3}', 'utf8'), undefined, { maxBytes: 1024 }),
      ).toEqual({
        ok: true,
        data: { a: 3 },
      });

      const tooBigObj = parsePreparsedBody({ text: 'ữ'.repeat(500) }, undefined, {
        maxBytes: 1000,
      });
      expect(tooBigObj.ok).toBe(false);
      if (!tooBigObj.ok) {
        expect(tooBigObj.status).toBe(413);
      }

      const missing = parsePreparsedBody(undefined, undefined);
      expect(missing.ok).toBe(false);
      if (!missing.ok) {
        expect(missing.status).toBe(400);
        expect(missing.code).toBe('empty_body');
      }
    });
  });
});

describe('server/security', () => {
  it('extracts the first forwarded IP or falls back to remoteAddress', () => {
    expect(
      extractClientIp({ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }, '127.0.0.1'),
    ).toBe('203.0.113.5');
    expect(
      extractClientIp({ 'x-forwarded-for': ['198.51.100.8, 10.0.0.2'] }, '127.0.0.1'),
    ).toBe('198.51.100.8');
    expect(extractClientIp({}, '127.0.0.1')).toBe('127.0.0.1');
    expect(extractClientIp({}, undefined)).toBe('unknown');
  });

  it('hashes IP with salt, injected clock UTC day bucket, and optional scope', () => {
    const day1 = createSystemClock(() => Date.parse('2026-12-20T12:00:00.000Z'));
    const day2 = createSystemClock(() => Date.parse('2026-12-21T12:00:00.000Z'));

    const hashA = hashClientIp('203.0.113.5', { clock: day1, salt: 'secret-salt' });
    const hashASame = hashClientIp('203.0.113.5', { clock: day1, salt: 'secret-salt' });
    const hashDifferentDay = hashClientIp('203.0.113.5', { clock: day2, salt: 'secret-salt' });
    const hashDifferentSalt = hashClientIp('203.0.113.5', { clock: day1, salt: 'other-salt' });
    const hashScoped = hashClientIp('203.0.113.5', {
      clock: day1,
      salt: 'secret-salt',
      scope: 'trees:create',
    });

    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA).toBe(hashASame);
    expect(hashA).not.toBe(hashDifferentDay);
    expect(hashA).not.toBe(hashDifferentSalt);
    expect(hashA).not.toBe(hashScoped);
  });

  it('generates base64url tokens and performs constant-time hex comparison', () => {
    const slug = generateRandomToken(12);
    const ownerSecret = generateRandomToken(20);
    expect(slug).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(ownerSecret).toMatch(/^[A-Za-z0-9_-]{27}$/);
    expect(slug).not.toBe(generateRandomToken(12));

    const digest = sha256Hex('owner-secret-value');
    expect(timingSafeEqualHex(digest, sha256Hex('owner-secret-value'))).toBe(true);
    expect(timingSafeEqualHex(digest, sha256Hex('wrong-secret-value'))).toBe(false);
    expect(timingSafeEqualHex(digest, 'short')).toBe(false);
    expect(timingSafeEqualHex('not-hex!!', 'not-hex!!')).toBe(false);
  });
});
