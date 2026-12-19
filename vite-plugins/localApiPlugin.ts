import path from 'node:path';
import type { Connect, Plugin } from 'vite';
import { createApiApp } from '../server/app';
import { createNodeApiHandler } from '../server/adapters/node';
import { createRuntimeClock } from '../server/clock';
import { createPgliteStore, type PgliteStoreHandle } from '../server/db/pgliteStore';
import type { ApiStore } from '../server/db/store';
import { createSupabaseStoreFromEnv } from '../server/db/supabaseStore';

const DEFAULT_DEV_DB_DIR = '.pglite-dev';

function resolveLocalDbDir(env: Record<string, string | undefined>): string {
  const configured = env.LOCAL_DB_DIR?.trim();
  if (!configured) {
    return path.resolve(process.cwd(), DEFAULT_DEV_DB_DIR);
  }
  if (configured === 'memory' || configured === ':memory:') {
    return 'memory';
  }
  return path.resolve(process.cwd(), configured);
}

function createServerRuntime(env: Record<string, string | undefined>): {
  middleware: Connect.NextHandleFunction;
  close: () => Promise<void>;
} {
  let pglitePromise: Promise<PgliteStoreHandle> | null = null;

  const getStore = async (): Promise<ApiStore | null> => {
    const supabaseStore = createSupabaseStoreFromEnv(env);
    if (supabaseStore) {
      return supabaseStore;
    }

    if (!pglitePromise) {
      const dataDir = resolveLocalDbDir(env);
      pglitePromise = createPgliteStore({ dataDir }).catch((error) => {
        pglitePromise = null;
        throw error;
      });
    }

    const handle = await pglitePromise;
    return handle.store;
  };

  const { clock, adjustable } = createRuntimeClock(env);
  const app = createApiApp({
    getStore,
    clock,
    adjustableClock: adjustable,
    env,
  });

  const nodeHandler = createNodeApiHandler(app);
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    void nodeHandler(req, res, next);
  };

  const close = async (): Promise<void> => {
    if (!pglitePromise) {
      return;
    }
    const pending = pglitePromise;
    pglitePromise = null;
    try {
      const handle = await pending;
      await handle.close();
    } catch {
      // Ignore shutdown errors if initialization failed
    }
  };

  return { middleware, close };
}

/**
 * Vite dev & preview plugin backed by the exact same shared API core as Vercel.
 * When SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are unset, lazily boots an
 * embedded Postgres (@electric-sql/pglite) store executing supabase/migrations/*.sql
 * verbatim (persisted to .pglite-dev by default, or in-memory via LOCAL_DB_DIR=memory).
 */
export function localApiPlugin(): Plugin {
  return {
    name: 'shared-local-api',
    configureServer(server) {
      const runtime = createServerRuntime(process.env);
      server.middlewares.use(runtime.middleware);
      server.httpServer?.once('close', () => {
        void runtime.close();
      });
    },
    configurePreviewServer(server) {
      const runtime = createServerRuntime(process.env);
      server.middlewares.use(runtime.middleware);
      server.httpServer?.once('close', () => {
        void runtime.close();
      });
    },
  };
}
