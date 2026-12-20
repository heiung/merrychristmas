import { describe, expect, it } from 'vitest';
import { COOKIE_MAX_AGE_400_DAYS, parseCookies } from '../../server/cookies';
import {
  buildSetDeviceCookieHeader,
  DEVICE_COOKIE_NAME,
  DEVICE_TOKEN_REGEX,
  getDeviceTokenFromRequest,
  hashDeviceToken,
  parseDeviceToken,
  resolveOrMintDeviceIdentity,
} from '../../server/deviceCookies';

describe('server/deviceCookies', () => {
  const validToken = 'deviceToken_ABCDEFGHIJKL012';

  it('parses valid base64url device tokens and ignores missing or malformed cookie values', () => {
    expect(parseDeviceToken(validToken)).toBe(validToken);
    expect(parseDeviceToken(undefined)).toBeNull();
    expect(parseDeviceToken('')).toBeNull();
    expect(parseDeviceToken('too-short')).toBeNull();
    expect(parseDeviceToken('contains spaces and !bad chars!')).toBeNull();
    expect(parseDeviceToken(`${validToken}; injected=1`)).toBeNull();
    expect(parseDeviceToken('a'.repeat(129))).toBeNull();

    expect(
      getDeviceTokenFromRequest({ cookies: { [DEVICE_COOKIE_NAME]: validToken } }),
    ).toBe(validToken);
    expect(
      getDeviceTokenFromRequest({ cookies: { [DEVICE_COOKIE_NAME]: 'bad!' } }),
    ).toBeNull();
    expect(getDeviceTokenFromRequest({ cookies: {} })).toBeNull();
  });

  it('serializes ct_device as HttpOnly, SameSite=Lax, Path=/, Max-Age=400d with Secure via isSecureRequest', () => {
    const httpHeader = buildSetDeviceCookieHeader(
      { headers: {}, encrypted: false },
      validToken,
      { NODE_ENV: 'development' },
    );
    expect(httpHeader).toContain(`${DEVICE_COOKIE_NAME}=${validToken}`);
    expect(httpHeader).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);
    expect(httpHeader).toContain('Path=/');
    expect(httpHeader).toContain('HttpOnly');
    expect(httpHeader).toContain('SameSite=Lax');
    expect(httpHeader).not.toContain('; Secure');

    const httpsHeader = buildSetDeviceCookieHeader(
      { headers: { 'x-forwarded-proto': 'https' }, encrypted: false },
      validToken,
      {},
    );
    expect(httpsHeader).toContain('; Secure');

    const prodHeader = buildSetDeviceCookieHeader(
      { headers: {}, encrypted: false },
      validToken,
      { VERCEL_ENV: 'production' },
    );
    expect(prodHeader).toContain('; Secure');

    expect(() =>
      buildSetDeviceCookieHeader({ headers: {}, encrypted: false }, 'bad', {}),
    ).toThrow(TypeError);
  });

  it('hashes device tokens deterministically with SHA-256 and respects DEVICE_HASH_SALT / RATE_LIMIT_SALT', () => {
    const hashDefault1 = hashDeviceToken(validToken, {});
    const hashDefault2 = hashDeviceToken(validToken, {});
    expect(hashDefault1).toMatch(/^[a-f0-9]{64}$/);
    expect(hashDefault1).toBe(hashDefault2);
    expect(hashDefault1).not.toBe(validToken);

    const hashRateSalt = hashDeviceToken(validToken, { RATE_LIMIT_SALT: 'rate-salt-abc' });
    const hashDeviceSalt = hashDeviceToken(validToken, {
      DEVICE_HASH_SALT: 'device-salt-xyz',
      RATE_LIMIT_SALT: 'rate-salt-abc',
    });
    expect(hashRateSalt).toMatch(/^[a-f0-9]{64}$/);
    expect(hashDeviceSalt).toMatch(/^[a-f0-9]{64}$/);
    expect(hashRateSalt).not.toBe(hashDefault1);
    expect(hashDeviceSalt).not.toBe(hashRateSalt);
    expect(hashDeviceSalt).not.toBe(hashDefault1);

    const otherTokenHash = hashDeviceToken('otherToken_ABCDEFGHIJKL999', {
      DEVICE_HASH_SALT: 'device-salt-xyz',
    });
    expect(otherTokenHash).not.toBe(hashDeviceSalt);
  });

  it('mints a fresh 20-byte base64url token when missing or malformed, and reuses valid existing cookies', () => {
    const mintedFromEmpty = resolveOrMintDeviceIdentity(
      { cookies: {}, headers: {}, encrypted: false },
      { DEVICE_HASH_SALT: 'test-salt' },
    );
    expect(mintedFromEmpty.isNew).toBe(true);
    expect(DEVICE_TOKEN_REGEX.test(mintedFromEmpty.token)).toBe(true);
    expect(mintedFromEmpty.token.length).toBe(27); // 20 bytes in base64url
    expect(mintedFromEmpty.deviceHash).toBe(
      hashDeviceToken(mintedFromEmpty.token, { DEVICE_HASH_SALT: 'test-salt' }),
    );
    expect(mintedFromEmpty.setCookieHeader).toContain(
      `${DEVICE_COOKIE_NAME}=${mintedFromEmpty.token}`,
    );
    expect(mintedFromEmpty.setCookieHeader).toContain('HttpOnly');
    expect(mintedFromEmpty.setCookieHeader).toContain('SameSite=Lax');
    expect(mintedFromEmpty.setCookieHeader).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);

    // Malformed cookie is ignored and replaced by a newly minted valid token
    const mintedFromMalformed = resolveOrMintDeviceIdentity(
      { cookies: { [DEVICE_COOKIE_NAME]: '!!!invalid!!!' }, headers: {}, encrypted: false },
      { DEVICE_HASH_SALT: 'test-salt' },
    );
    expect(mintedFromMalformed.isNew).toBe(true);
    expect(DEVICE_TOKEN_REGEX.test(mintedFromMalformed.token)).toBe(true);
    expect(mintedFromMalformed.token).not.toBe(mintedFromEmpty.token);

    // Passing the minted cookie back reuses the exact same token & deterministic hash
    const parsedBack = parseCookies(mintedFromEmpty.setCookieHeader.split(';')[0]);
    const reused = resolveOrMintDeviceIdentity(
      { cookies: parsedBack, headers: {}, encrypted: false },
      { DEVICE_HASH_SALT: 'test-salt' },
    );
    expect(reused.isNew).toBe(false);
    expect(reused.token).toBe(mintedFromEmpty.token);
    expect(reused.deviceHash).toBe(mintedFromEmpty.deviceHash);
    expect(reused.setCookieHeader).toContain(`${DEVICE_COOKIE_NAME}=${mintedFromEmpty.token}`);
  });
});
