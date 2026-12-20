import type { AdjustableClock, ServerClock } from './clock';
import type { ApiStore } from './db/store';
import { handleClaimTree } from './handlers/claimTree';
import { handleCreateLetter, handleGetLetterBySlug } from './handlers/letters';
import { handleGetMyTrees } from './handlers/myTrees';
import { handleReadWish } from './handlers/readWish';
import { handleTestClock } from './handlers/testClock';
import { handleCreateTree, handleGetTreeBySlug } from './handlers/trees';
import { handleCreateWish } from './handlers/wishes';
import { jsonResponse, type ApiRequest, type ApiResponse } from './http';

export interface ApiAppDeps {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
  clock: ServerClock;
  /** Non-null only when test clock shifting is enabled outside production. */
  adjustableClock?: AdjustableClock | null;
  env?: Record<string, string | undefined>;
}

export interface ApiApp {
  /**
   * Routes a request to the matching API handler.
   * Returns null for non-/api paths so Vite can continue serving SPA routes/assets.
   */
  handleRequest(req: ApiRequest): Promise<ApiResponse | null>;
}

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function createApiApp(deps: ApiAppDeps): ApiApp {
  const env = deps.env ?? process.env;
  const adjustableClock = deps.adjustableClock ?? null;

  return {
    async handleRequest(req: ApiRequest): Promise<ApiResponse | null> {
      const normalizedPath = normalizePathname(req.pathname);

      if (normalizedPath !== '/api' && !normalizedPath.startsWith('/api/')) {
        return null;
      }

      if (normalizedPath === '/api/__test/clock') {
        return handleTestClock(req, {
          clock: deps.clock,
          adjustableClock,
          env,
        });
      }

      if (normalizedPath === '/api/me/trees') {
        return handleGetMyTrees(req, {
          getStore: deps.getStore,
        });
      }

      if (normalizedPath === '/api/trees') {
        return handleCreateTree(req, {
          getStore: deps.getStore,
          clock: deps.clock,
          env,
        });
      }

      if (normalizedPath.startsWith('/api/trees/')) {
        const subPath = normalizedPath.slice('/api/trees/'.length);
        const segments = subPath.split('/');
        if (segments.length === 1 && segments[0]) {
          return handleGetTreeBySlug(req, segments[0], {
            getStore: deps.getStore,
            clock: deps.clock,
            env,
          });
        }
        if (segments.length === 2 && segments[0] && segments[1] === 'wishes') {
          return handleCreateWish(req, segments[0], {
            getStore: deps.getStore,
            clock: deps.clock,
            env,
          });
        }
        if (segments.length === 3 && segments[0] && segments[1] === 'wishes' && segments[2]) {
          return handleReadWish(req, segments[0], segments[2], {
            getStore: deps.getStore,
            clock: deps.clock,
            env,
          });
        }
        if (segments.length === 2 && segments[0] && segments[1] === 'claim') {
          return handleClaimTree(req, segments[0], {
            getStore: deps.getStore,
            clock: deps.clock,
            env,
          });
        }
      }

      if (normalizedPath === '/api/letters') {
        return handleCreateLetter(req, {
          getStore: deps.getStore,
          clock: deps.clock,
          env,
        });
      }

      if (normalizedPath.startsWith('/api/letters/')) {
        const segment = normalizedPath.slice('/api/letters/'.length);
        if (!segment.includes('/')) {
          return handleGetLetterBySlug(req, segment, {
            getStore: deps.getStore,
            clock: deps.clock,
            env,
          });
        }
      }

      return jsonResponse(404, { error: 'Không tìm thấy đường dẫn API.' });
    },
  };
}
