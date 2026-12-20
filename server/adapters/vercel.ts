import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createApiApp, type ApiApp } from '../app.js';
import { createRuntimeClock } from '../clock.js';
import { createSupabaseStoreFromEnv } from '../db/supabaseStore.js';
import { jsonResponse } from '../http.js';
import { toApiRequest, writeApiResponse } from './node.js';

export interface HandleVercelApiOptions {
  /** Canonical API path (e.g., '/api/trees' or '/api/trees/<slug>'). */
  routePath?: string;
  env?: Record<string, string | undefined>;
  /** Optional custom ApiApp override (used in tests). */
  app?: ApiApp;
}

export function createVercelApiApp(
  env: Record<string, string | undefined> = process.env,
): ApiApp {
  const { clock, adjustable } = createRuntimeClock(env);

  return createApiApp({
    getStore: () => createSupabaseStoreFromEnv(env),
    clock,
    adjustableClock: adjustable,
    env,
  });
}

/**
 * Shared Vercel Functions adapter. Thin `api/*.ts` entrypoints delegate directly
 * here so Vercel production and Vite dev share one single request pipeline.
 * Notice: this module deliberately avoids importing @electric-sql/pglite so
 * production serverless bundles stay lean.
 */
export async function handleVercelApiRequest(
  req: VercelRequest,
  res: VercelResponse,
  options: HandleVercelApiOptions = {},
): Promise<void> {
  const app = options.app ?? createVercelApiApp(options.env ?? process.env);

  try {
    const apiReq = toApiRequest(req, { routePath: options.routePath });
    const apiRes = await app.handleRequest(apiReq);
    writeApiResponse(
      res,
      apiRes ?? jsonResponse(404, { error: 'Không tìm thấy đường dẫn API.' }),
    );
  } catch {
    writeApiResponse(
      res,
      jsonResponse(500, { error: 'Máy chủ gặp lỗi nội bộ. Vui lòng thử lại sau.' }),
    );
  }
}
