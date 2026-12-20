import type { ServerClock } from './clock.js';
import type { ApiStore } from './db/store.js';
import { jsonResponse, type ApiRequest, type ApiResponse } from './http.js';
import { extractClientIp, hashClientIp } from './security.js';

export interface RateLimitPolicy {
  limit: number;
  windowSeconds: number;
  scope?: string;
  exceededMessage: string;
  errorMessage?: string;
}

export interface RateLimitContext {
  store: ApiStore;
  clock: ServerClock;
  env: Record<string, string | undefined>;
}

/**
 * Shared IP-based rate-limit check backed by Postgres check_and_increment_rate_limit.
 * Returns null when the request is allowed, or a ready 429/500 ApiResponse when blocked.
 */
export async function enforceIpRateLimit(
  req: ApiRequest,
  ctx: RateLimitContext,
  policy: RateLimitPolicy,
): Promise<ApiResponse | null> {
  const clientIp = extractClientIp(req.headers, req.remoteAddress);
  const keyHash = hashClientIp(clientIp, {
    clock: ctx.clock,
    salt: ctx.env.RATE_LIMIT_SALT,
    scope: policy.scope,
  });

  let isAllowed: boolean;
  try {
    isAllowed = await ctx.store.checkAndIncrementRateLimit(
      keyHash,
      policy.limit,
      policy.windowSeconds,
    );
  } catch {
    return jsonResponse(500, {
      error:
        policy.errorMessage ??
        'Không thể kiểm tra giới hạn truy cập lúc này. Vui lòng thử lại sau.',
    });
  }

  if (!isAllowed) {
    return jsonResponse(
      429,
      { error: policy.exceededMessage, code: 'rate_limited' },
      { headers: { 'Retry-After': String(policy.windowSeconds) } },
    );
  }

  return null;
}
