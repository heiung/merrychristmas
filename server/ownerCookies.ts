import { OWNER_SECRET_REGEX, TREE_SLUG_REGEX } from '../shared/treeValidation.js';
import {
  COOKIE_MAX_AGE_400_DAYS,
  isSecureRequest,
  serializeCookie,
  type RequestLikeForSecurity,
} from './cookies.js';
import type { ApiRequest } from './http.js';
import { sha256Hex, timingSafeEqualHex } from './security.js';

export const OWNER_COOKIE_NAME = 'ct_owners';

/**
 * Each base64url entry is ~45 bytes (`16.27~`), so 64 entries stay comfortably
 * under the 4096-byte browser per-cookie size limit while supporting many trees
 * on a single device within a single cookie slot.
 */
export const MAX_OWNER_COOKIE_ENTRIES = 64;

const ENTRY_SEPARATOR = '~';
const PAIR_SEPARATOR = '.';

export type RequestWithOwnerCookies = Pick<ApiRequest, 'cookies'>;
export type RequestForOwnerCookieHeader = Pick<
  ApiRequest,
  'cookies' | 'headers' | 'encrypted'
>;

export function parseOwnerCookie(rawValue: string | undefined): Map<string, string> {
  const entries = new Map<string, string>();
  if (!rawValue) {
    return entries;
  }

  for (const chunk of rawValue.split(ENTRY_SEPARATOR)) {
    if (!chunk) continue;
    const dotIndex = chunk.indexOf(PAIR_SEPARATOR);
    if (dotIndex <= 0 || chunk.indexOf(PAIR_SEPARATOR, dotIndex + 1) !== -1) {
      continue;
    }

    const slug = chunk.slice(0, dotIndex);
    const secret = chunk.slice(dotIndex + 1);
    if (!TREE_SLUG_REGEX.test(slug) || !OWNER_SECRET_REGEX.test(secret)) {
      continue;
    }

    if (!entries.has(slug)) {
      entries.set(slug, secret);
    }
  }

  return entries;
}

export function encodeOwnerCookieValue(entries: Map<string, string>): string {
  const encoded: string[] = [];
  for (const [slug, secret] of entries.entries()) {
    if (!TREE_SLUG_REGEX.test(slug) || !OWNER_SECRET_REGEX.test(secret)) {
      continue;
    }
    encoded.push(`${slug}${PAIR_SEPARATOR}${secret}`);
    if (encoded.length >= MAX_OWNER_COOKIE_ENTRIES) {
      break;
    }
  }
  return encoded.join(ENTRY_SEPARATOR);
}

export function getOwnerSecretsFromRequest(
  req: RequestWithOwnerCookies,
): Map<string, string> {
  return parseOwnerCookie(req.cookies[OWNER_COOKIE_NAME]);
}

export function getOwnerSecretForSlug(
  req: RequestWithOwnerCookies,
  slug: string,
): string | null {
  return getOwnerSecretsFromRequest(req).get(slug) ?? null;
}

export function isValidOwnerSecret(
  candidateSecret: string | null | undefined,
  storedSecretHash: string,
): boolean {
  if (typeof candidateSecret !== 'string' || !OWNER_SECRET_REGEX.test(candidateSecret)) {
    return false;
  }
  const candidateHash = sha256Hex(candidateSecret);
  return timingSafeEqualHex(candidateHash, storedSecretHash);
}

export function serializeOwnerCookie(
  entries: Map<string, string>,
  req: RequestLikeForSecurity,
  env: Record<string, string | undefined> = process.env,
): string {
  return serializeCookie(OWNER_COOKIE_NAME, encodeOwnerCookieValue(entries), {
    httpOnly: true,
    secure: isSecureRequest(req, env),
    sameSite: 'Lax',
    path: '/',
    maxAge: COOKIE_MAX_AGE_400_DAYS,
  });
}

/**
 * Adds or updates `(slug, ownerSecret)` in the multi-tree owner cookie (most-recently
 * used first, capped at MAX_OWNER_COOKIE_ENTRIES) and returns the serialized Set-Cookie header.
 */
export function buildSetOwnerCookieHeader(
  req: RequestForOwnerCookieHeader,
  slug: string,
  ownerSecret: string,
  env: Record<string, string | undefined> = process.env,
): string {
  if (!TREE_SLUG_REGEX.test(slug)) {
    throw new TypeError(`Invalid tree slug for owner cookie: "${slug}".`);
  }
  if (!OWNER_SECRET_REGEX.test(ownerSecret)) {
    throw new TypeError('Invalid ownerSecret for owner cookie.');
  }

  const existing = getOwnerSecretsFromRequest(req);
  const next = new Map<string, string>();
  next.set(slug, ownerSecret);

  for (const [existingSlug, existingSecret] of existing.entries()) {
    if (existingSlug === slug) continue;
    if (next.size >= MAX_OWNER_COOKIE_ENTRIES) break;
    next.set(existingSlug, existingSecret);
  }

  return serializeOwnerCookie(next, req, env);
}

/**
 * Renews the 400-day Max-Age of the existing owner cookie when the owner revisits
 * any of their trees. Returns null if the request has no valid owner cookie entries.
 */
export function buildRefreshOwnerCookieHeader(
  req: RequestForOwnerCookieHeader,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const existing = getOwnerSecretsFromRequest(req);
  if (existing.size === 0) {
    return null;
  }
  return serializeOwnerCookie(existing, req, env);
}
