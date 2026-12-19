import { PGlite } from '@electric-sql/pglite';
import {
  applySupabaseMigrations as applyMigrations,
  DEFAULT_MIGRATIONS_DIR,
} from '../../server/db/migrations';

export interface TestDatabase {
  db: PGlite;
  appliedMigrations: string[];
  close: () => Promise<void>;
}

export async function applySupabaseMigrations(
  db: PGlite,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<string[]> {
  return applyMigrations(db, migrationsDir);
}

export async function createTestDatabase(
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<TestDatabase> {
  const db = new PGlite();
  const appliedMigrations = await applySupabaseMigrations(db, migrationsDir);

  return {
    db,
    appliedMigrations,
    close: async () => {
      if (!db.closed) {
        await db.close();
      }
    },
  };
}
