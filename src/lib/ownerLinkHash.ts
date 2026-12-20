const OWNER_LINK_PARAM_KEY = 'chu-cay';
const OWNER_LINK_PARAM_PREFIX = `${OWNER_LINK_PARAM_KEY}=`;

export interface LocationPartsForCleanUrl {
  pathname: string;
  search: string;
  hash: string;
}

function stripLeadingHash(hash: string): string {
  return hash.startsWith('#') ? hash.slice(1) : hash;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export interface ParsedOwnerLinkHash {
  /** True when the fragment carries a `chu-cay` segment at all (even `#chu-cay=` with no value). */
  present: boolean;
  /** Trimmed, decoded secret, or null when absent or empty. */
  secret: string | null;
}

/**
 * Parses a Link chủ cây URL fragment (`#chu-cay=<ownerSecret>`), distinguishing
 * "no owner segment" from "owner segment with an empty secret" so the UI can
 * show "Link chủ cây không đúng" for the latter (spec §2.7).
 */
export function parseOwnerLinkHash(hash: string): ParsedOwnerLinkHash {
  const raw = stripLeadingHash(hash);
  if (!raw) {
    return { present: false, secret: null };
  }

  for (const segment of raw.split('&')) {
    if (segment === OWNER_LINK_PARAM_KEY) {
      return { present: true, secret: null };
    }
    if (!segment.startsWith(OWNER_LINK_PARAM_PREFIX)) {
      continue;
    }
    const decoded = safeDecodeURIComponent(segment.slice(OWNER_LINK_PARAM_PREFIX.length)).trim();
    return { present: true, secret: decoded.length > 0 ? decoded : null };
  }

  return { present: false, secret: null };
}

/**
 * Extracts `<ownerSecret>` from a Link chủ cây URL fragment (`#chu-cay=<ownerSecret>`).
 * Returns null if the fragment is absent or carries an empty secret.
 */
export function extractOwnerSecretFromHash(hash: string): string | null {
  return parseOwnerLinkHash(hash).secret;
}

/**
 * Builds a clean relative URL with `#chu-cay=...` stripped from the hash
 * so `window.history.replaceState` removes the secret from the address bar immediately.
 */
export function buildCleanUrlWithoutOwnerHash(loc: LocationPartsForCleanUrl): string {
  const raw = stripLeadingHash(loc.hash);
  if (!raw) {
    return `${loc.pathname}${loc.search}`;
  }

  const remainingSegments = raw
    .split('&')
    .filter(
      (segment) =>
        segment.length > 0 &&
        segment !== OWNER_LINK_PARAM_KEY &&
        !segment.startsWith(OWNER_LINK_PARAM_PREFIX),
    );

  const nextHash = remainingSegments.length > 0 ? `#${remainingSegments.join('&')}` : '';
  return `${loc.pathname}${loc.search}${nextHash}`;
}
