export const COOKIE_MAX_AGE_400_DAYS = 400 * 24 * 60 * 60;

export type CookieSameSite = 'Strict' | 'Lax' | 'None';

export interface CookieOptions {
  /** Defaults to true (HttpOnly). */
  httpOnly?: boolean;
  /** Defaults to true (Secure). Pass isSecureRequest(req) when supporting local HTTP dev. */
  secure?: boolean;
  /** Defaults to 'Lax'. */
  sameSite?: CookieSameSite;
  /** Defaults to '/'. */
  path?: string;
  domain?: string;
  maxAge?: number;
  expires?: Date;
}

const COOKIE_NAME_REGEX = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const UNSAFE_ATTR_REGEX = /[\u0000-\u001F\u007F;]/;

export function parseCookies(
  cookieHeader: string | string[] | undefined,
): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const combined = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
  if (!combined.trim()) {
    return {};
  }

  const cookies: Record<string, string> = {};
  const pairs = combined.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const name = pair.slice(0, eqIndex).trim();
    if (!name) {
      continue;
    }

    const rawValue = pair.slice(eqIndex + 1).trim();
    let decodedValue = rawValue;
    try {
      decodedValue = decodeURIComponent(rawValue);
    } catch {
      decodedValue = rawValue;
    }
    cookies[name] = decodedValue;
  }

  return cookies;
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieOptions = {},
): string {
  if (!COOKIE_NAME_REGEX.test(name)) {
    throw new TypeError(`Invalid cookie name: "${name}".`);
  }

  const parts: string[] = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge !== undefined) {
    if (!Number.isFinite(options.maxAge)) {
      throw new TypeError('Cookie maxAge must be a finite number.');
    }
    parts.push(`Max-Age=${Math.trunc(options.maxAge)}`);
  }

  if (options.domain !== undefined) {
    if (!options.domain || UNSAFE_ATTR_REGEX.test(options.domain)) {
      throw new TypeError('Invalid cookie Domain attribute.');
    }
    parts.push(`Domain=${options.domain}`);
  }

  const path = options.path ?? '/';
  if (UNSAFE_ATTR_REGEX.test(path)) {
    throw new TypeError('Invalid cookie Path attribute.');
  }
  parts.push(`Path=${path}`);

  if (options.expires !== undefined) {
    if (Number.isNaN(options.expires.getTime())) {
      throw new TypeError('Cookie expires must be a valid Date.');
    }
    parts.push(`Expires=${options.expires.toUTCString()}`);
  }

  if (options.httpOnly ?? true) {
    parts.push('HttpOnly');
  }

  if (options.secure ?? true) {
    parts.push('Secure');
  }

  const sameSite = options.sameSite ?? 'Lax';
  parts.push(`SameSite=${sameSite}`);

  return parts.join('; ');
}

export function clearCookie(
  name: string,
  options: Omit<CookieOptions, 'maxAge' | 'expires'> = {},
): string {
  return serializeCookie(name, '', {
    ...options,
    maxAge: 0,
  });
}

export interface RequestLikeForSecurity {
  headers: Record<string, string | string[] | undefined>;
  encrypted?: boolean;
}

export function isSecureRequest(
  req: RequestLikeForSecurity,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (req.encrypted) {
    return true;
  }

  const forwardedProto = req.headers['x-forwarded-proto'];
  const protoRaw = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  if (typeof protoRaw === 'string') {
    const firstProto = protoRaw.split(',')[0]?.trim().toLowerCase();
    if (firstProto === 'https') {
      return true;
    }
  }

  const nodeEnv = env.NODE_ENV?.trim().toLowerCase();
  const vercelEnv = env.VERCEL_ENV?.trim().toLowerCase();
  return nodeEnv === 'production' || vercelEnv === 'production';
}
