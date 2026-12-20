import { describe, expect, it } from 'vitest';
import { COOKIE_MAX_AGE_400_DAYS, parseCookies } from '../../server/cookies';
import {
  buildRefreshOwnerCookieHeader,
  buildSetOwnerCookieHeader,
  getOwnerSecretForSlug,
  getOwnerSecretsFromRequest,
  isValidOwnerSecret,
  MAX_OWNER_COOKIE_ENTRIES,
  OWNER_COOKIE_NAME,
  parseOwnerCookie,
} from '../../server/ownerCookies';
import { sha256Hex } from '../../server/security';

describe('server/ownerCookies', () => {
  const slugA = 'treeSlug_0000001';
  const secretA = 'ownerSecretToken_AAAAAAAA01';
  const slugB = 'treeSlug_0000002';
  const secretB = 'ownerSecretToken_BBBBBBBB02';
  const slugC = 'treeSlug_0000003';
  const secretC = 'ownerSecretToken_CCCCCCCC03';

  it('sets an HttpOnly SameSite=Lax 400-day cookie and respects Secure via isSecureRequest', () => {
    const httpCookie = buildSetOwnerCookieHeader(
      { cookies: {}, headers: {}, encrypted: false },
      slugA,
      secretA,
      { NODE_ENV: 'development' },
    );

    expect(httpCookie).toContain(`${OWNER_COOKIE_NAME}=${slugA}.${secretA}`);
    expect(httpCookie).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);
    expect(httpCookie).toContain('Path=/');
    expect(httpCookie).toContain('HttpOnly');
    expect(httpCookie).toContain('SameSite=Lax');
    expect(httpCookie).not.toContain('; Secure');

    const httpsCookie = buildSetOwnerCookieHeader(
      { cookies: {}, headers: { 'x-forwarded-proto': 'https' }, encrypted: false },
      slugA,
      secretA,
      {},
    );
    expect(httpsCookie).toContain('; Secure');
  });

  it('preserves existing owned trees when adding new trees on the same device', () => {
    const firstHeader = buildSetOwnerCookieHeader(
      { cookies: {}, headers: {}, encrypted: false },
      slugA,
      secretA,
      {},
    );
    const cookiesAfterFirst = parseCookies(firstHeader.split(';')[0]);

    const secondHeader = buildSetOwnerCookieHeader(
      { cookies: cookiesAfterFirst, headers: {}, encrypted: false },
      slugB,
      secretB,
      {},
    );
    const cookiesAfterSecond = parseCookies(secondHeader.split(';')[0]);

    const thirdHeader = buildSetOwnerCookieHeader(
      { cookies: cookiesAfterSecond, headers: {}, encrypted: false },
      slugC,
      secretC,
      {},
    );
    const cookiesAfterThird = parseCookies(thirdHeader.split(';')[0]);

    const map = getOwnerSecretsFromRequest({ cookies: cookiesAfterThird });
    expect(map.size).toBe(3);
    expect(getOwnerSecretForSlug({ cookies: cookiesAfterThird }, slugA)).toBe(secretA);
    expect(getOwnerSecretForSlug({ cookies: cookiesAfterThird }, slugB)).toBe(secretB);
    expect(getOwnerSecretForSlug({ cookies: cookiesAfterThird }, slugC)).toBe(secretC);
    expect(getOwnerSecretForSlug({ cookies: cookiesAfterThird }, 'unknownSlug_9999')).toBeNull();
  });

  it('updates an existing slug in-place without duplicating entries and ignores malformed chunks', () => {
    const updatedSecretA = 'ownerSecretToken_UPDATED_01';
    const messyRaw = `bad~${slugA}.${secretA}~short.bad~${slugB}.${secretB}~too.many.dots`;

    const parsed = parseOwnerCookie(messyRaw);
    expect(parsed.size).toBe(2);
    expect(parsed.get(slugA)).toBe(secretA);
    expect(parsed.get(slugB)).toBe(secretB);

    const header = buildSetOwnerCookieHeader(
      { cookies: { [OWNER_COOKIE_NAME]: messyRaw }, headers: {}, encrypted: false },
      slugA,
      updatedSecretA,
      {},
    );
    const reparsed = parseOwnerCookie(parseCookies(header.split(';')[0])[OWNER_COOKIE_NAME]);
    expect(Array.from(reparsed.entries())).toEqual([
      [slugA, updatedSecretA],
      [slugB, secretB],
    ]);
  });

  it('caps stored entries at MAX_OWNER_COOKIE_ENTRIES keeping the most recent trees', () => {
    let cookieValue = '';
    const total = MAX_OWNER_COOKIE_ENTRIES + 5;
    for (let i = 0; i < total; i += 1) {
      const slug = `treeSlug_${String(i).padStart(7, '0')}`;
      const secret = `secretToken_${String(i).padStart(16, '0')}`;
      const header = buildSetOwnerCookieHeader(
        {
          cookies: cookieValue ? { [OWNER_COOKIE_NAME]: cookieValue } : {},
          headers: {},
          encrypted: false,
        },
        slug,
        secret,
        {},
      );
      cookieValue = parseCookies(header.split(';')[0])[OWNER_COOKIE_NAME] ?? '';
    }

    const parsed = parseOwnerCookie(cookieValue);
    expect(parsed.size).toBe(MAX_OWNER_COOKIE_ENTRIES);
    // Most recent entry is kept, oldest was evicted
    expect(parsed.has(`treeSlug_${String(total - 1).padStart(7, '0')}`)).toBe(true);
    expect(parsed.has('treeSlug_0000000')).toBe(false);
  });

  it('refreshes existing owner cookies and validates owner secrets in constant time', () => {
    expect(
      buildRefreshOwnerCookieHeader({ cookies: {}, headers: {}, encrypted: false }, {}),
    ).toBeNull();

    const refreshed = buildRefreshOwnerCookieHeader(
      {
        cookies: { [OWNER_COOKIE_NAME]: `${slugA}.${secretA}` },
        headers: { 'x-forwarded-proto': 'https' },
        encrypted: false,
      },
      {},
    );
    expect(refreshed).toContain(`${OWNER_COOKIE_NAME}=${slugA}.${secretA}`);
    expect(refreshed).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);
    expect(refreshed).toContain('HttpOnly');
    expect(refreshed).toContain('Secure');

    const hash = sha256Hex(secretA);
    expect(isValidOwnerSecret(secretA, hash)).toBe(true);
    expect(isValidOwnerSecret(secretB, hash)).toBe(false);
    expect(isValidOwnerSecret(null, hash)).toBe(false);
    expect(isValidOwnerSecret('', hash)).toBe(false);
    expect(isValidOwnerSecret(secretA, 'not-a-valid-hash')).toBe(false);
  });
});
