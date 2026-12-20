import {
  COOKIE_MAX_AGE_400_DAYS,
  isSecureRequest,
  serializeCookie,
  type RequestLikeForSecurity,
} from './cookies.js';
import type { ApiRequest } from './http.js';
import { generateRandomToken, sha256Hex } from './security.js';

export const DEVICE_COOKIE_NAME = 'ct_device';
export const DEVICE_TOKEN_BYTE_LENGTH = 20;
export const DEVICE_TOKEN_REGEX = /^[A-Za-z0-9_-]{22,128}$/;

export type RequestWithDeviceCookies = Pick<ApiRequest, 'cookies'>;
export type RequestForDeviceCookieHeader = Pick<
  ApiRequest,
  'cookies' | 'headers' | 'encrypted'
>;

export interface DeviceIdentity {
  token: string;
  deviceHash: string;
  isNew: boolean;
  setCookieHeader: string;
}

export function parseDeviceToken(rawValue: string | undefined): string | null {
  if (typeof rawValue !== 'string' || !DEVICE_TOKEN_REGEX.test(rawValue)) {
    return null;
  }
  return rawValue;
}

export function getDeviceTokenFromRequest(req: RequestWithDeviceCookies): string | null {
  return parseDeviceToken(req.cookies[DEVICE_COOKIE_NAME]);
}

export function hashDeviceToken(
  token: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const salt =
    env.DEVICE_HASH_SALT?.trim() || env.RATE_LIMIT_SALT?.trim() || 'default-dev-device-salt';
  return sha256Hex(`device|${token}|${salt}`);
}

export function buildSetDeviceCookieHeader(
  req: RequestLikeForSecurity,
  token: string,
  env: Record<string, string | undefined> = process.env,
): string {
  if (!DEVICE_TOKEN_REGEX.test(token)) {
    throw new TypeError('Invalid device token for device cookie.');
  }

  return serializeCookie(DEVICE_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(req, env),
    sameSite: 'Lax',
    path: '/',
    maxAge: COOKIE_MAX_AGE_400_DAYS,
  });
}

export function resolveOrMintDeviceIdentity(
  req: RequestForDeviceCookieHeader,
  env: Record<string, string | undefined> = process.env,
): DeviceIdentity {
  const existingToken = getDeviceTokenFromRequest(req);
  const isNew = existingToken === null;
  const token = existingToken ?? generateRandomToken(DEVICE_TOKEN_BYTE_LENGTH);

  return {
    token,
    deviceHash: hashDeviceToken(token, env),
    isNew,
    setCookieHeader: buildSetDeviceCookieHeader(req, token, env),
  };
}
