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

/**
 * Extracts `<ownerSecret>` from a Link chủ cây URL fragment (`#chu-cay=<ownerSecret>`).
 * Returns null if the fragment is absent or carries an empty secret.
 */
export function extractOwnerSecretFromHash(hash: string): string | null {
  const raw = stripLeadingHash(hash);
  if (!raw) {
    return null;
  }

  for (const segment of raw.split('&')) {
    if (!segment.startsWith(OWNER_LINK_PARAM_PREFIX)) {
      continue;
    }
    const rawValue = segment.slice(OWNER_LINK_PARAM_PREFIX.length);
    const decoded = safeDecodeURIComponent(rawValue).trim();
    return decoded.length > 0 ? decoded : null;
  }

  return null;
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
