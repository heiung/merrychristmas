import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../supabase/migrations');

const SUPABASE_ROLES_PREAMBLE = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;
`;

export interface TestDatabase {
  db: PGlite;
  appliedMigrations: string[];
  close: () => Promise<void>;
}

export async function applySupabaseMigrations(
  db: PGlite,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<string[]> {
  await db.exec(SUPABASE_ROLES_PREAMBLE);

  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (sqlFiles.length === 0) {
    throw new Error(`No SQL migration files found in ${migrationsDir}`);
  }

  for (const filename of sqlFiles) {
    const fullPath = path.join(migrationsDir, filename);
    const sql = await fs.readFile(fullPath, 'utf8');
    await db.exec(sql);
  }

  return sqlFiles;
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
      await db.close();
    },
  };
}
