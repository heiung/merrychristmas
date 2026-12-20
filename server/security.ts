import crypto from 'node:crypto';
import type { ServerClock } from './clock.js';

export interface HashClientIpOptions {
  clock: ServerClock;
  salt?: string;
  scope?: string;
}

const HEX_REGEX = /^[a-f0-9]+$/i;

export function extractClientIp(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string,
): string {
  const forwarded = headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  } else if (Array.isArray(forwarded)) {
    const first = forwarded[0]?.split(',')[0]?.trim();
    if (first) return first;
  }

  return remoteAddress || 'unknown';
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashClientIp(ip: string, options: HashClientIpOptions): string {
  const dayBucket = options.clock.nowIso().slice(0, 10);
  const salt = options.salt || 'default-dev-salt';
  const payload = options.scope
    ? `${options.scope}|${ip}|${dayBucket}|${salt}`
    : `${ip}|${dayBucket}|${salt}`;
  return sha256Hex(payload);
}

export function generateRandomToken(byteLength = 12): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length || a.length % 2 !== 0) {
    return false;
  }
  if (!HEX_REGEX.test(a) || !HEX_REGEX.test(b)) {
    return false;
  }

  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.byteLength !== bufB.byteLength) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
