import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { applySupabaseMigrations, DEFAULT_MIGRATIONS_DIR } from './migrations.js';
import { createPgStore } from './pgStore.js';
import type { ApiStore } from './store.js';

export interface CreatePgliteStoreOptions {
  /**
   * Filesystem directory for persistent local dev storage (e.g., ".pglite-dev"),
   * or "memory" / undefined for an isolated in-memory Postgres database.
   */
  dataDir?: string;
  migrationsDir?: string;
}

export interface PgliteStoreHandle {
  db: PGlite;
  store: ApiStore;
  appliedMigrations: string[];
  close: () => Promise<void>;
}

export async function createPgliteStore(
  options: CreatePgliteStoreOptions = {},
): Promise<PgliteStoreHandle> {
  const isMemory = !options.dataDir || options.dataDir === 'memory' || options.dataDir === ':memory:';

  if (!isMemory && options.dataDir) {
    await fs.mkdir(options.dataDir, { recursive: true });
  }

  const db = isMemory ? new PGlite() : new PGlite(options.dataDir);
  try {
    const appliedMigrations = await applySupabaseMigrations(
      db,
      options.migrationsDir ?? DEFAULT_MIGRATIONS_DIR,
    );

    return {
      db,
      store: createPgStore(db),
      appliedMigrations,
      close: async () => {
        if (!db.closed) {
          await db.close();
        }
      },
    };
  } catch (error) {
    if (!db.closed) {
      await db.close().catch(() => {});
    }
    throw error;
  }
}
