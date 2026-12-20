import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../supabase/migrations');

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

const MIGRATION_TRACKING_DDL = `
CREATE SCHEMA IF NOT EXISTS _local_dev;
CREATE TABLE IF NOT EXISTS _local_dev.applied_migrations (
  filename text primary key,
  applied_at timestamptz not null default now()
);
`;

/**
 * Ensures Supabase roles exist and applies all SQL files in `supabase/migrations/`
 * verbatim in lexical order. Already-applied migrations are skipped safely so
 * persisted local dev databases can restart cleanly and pick up new migrations.
 */
export async function applySupabaseMigrations(
  db: PGlite,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<string[]> {
  await db.exec(SUPABASE_ROLES_PREAMBLE);
  await db.exec(MIGRATION_TRACKING_DDL);

  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (sqlFiles.length === 0) {
    throw new Error(`No SQL migration files found in ${migrationsDir}`);
  }

  const existing = await db.query<{ filename: string }>(
    'SELECT filename FROM _local_dev.applied_migrations',
  );
  const alreadyApplied = new Set(existing.rows.map((row) => row.filename));

  for (const filename of sqlFiles) {
    if (alreadyApplied.has(filename)) {
      continue;
    }
    const fullPath = path.join(migrationsDir, filename);
    const sql = await fs.readFile(fullPath, 'utf8');
    await db.exec(sql);
    await db.query(
      'INSERT INTO _local_dev.applied_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
      [filename],
    );
  }

  return sqlFiles;
}
