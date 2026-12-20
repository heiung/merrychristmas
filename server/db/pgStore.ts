import type { LetterRecord, TemplateId } from '../../shared/letterValidation';
import {
  normalizeIsoDate,
  normalizeIsoTimestamp,
  type ApiStore,
  type CreateLetterParams,
  type CreateTreeParams,
  type InsertLetterResult,
  type InsertTreeResult,
  type PgQueryable,
  type StoredTreeRecord,
} from './store';

interface LetterRow {
  slug: string;
  sender: string;
  recipient: string;
  body: string;
  template: TemplateId;
  created_at: Date | string;
}

interface TreeRow {
  id: string;
  slug: string;
  owner_name: string;
  greeting: string;
  unlock_date: Date | string;
  owner_timezone: string;
  unlock_at: Date | string;
  owner_secret_hash: string;
  created_at: Date | string;
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const candidate = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof candidate.code === 'string') {
    return candidate.code;
  }
  if (typeof candidate.cause?.code === 'string') {
    return candidate.cause.code;
  }
  return undefined;
}

function mapLetterRow(row: LetterRow): LetterRecord {
  return {
    slug: row.slug,
    sender: row.sender,
    recipient: row.recipient,
    body: row.body,
    template: row.template,
    created_at: normalizeIsoTimestamp(row.created_at),
  };
}

function mapTreeRow(row: TreeRow): StoredTreeRecord {
  return {
    id: row.id,
    slug: row.slug,
    ownerName: row.owner_name,
    greeting: row.greeting,
    unlockDate: normalizeIsoDate(row.unlock_date),
    ownerTimezone: row.owner_timezone,
    unlockAt: normalizeIsoTimestamp(row.unlock_at),
    ownerSecretHash: row.owner_secret_hash,
    createdAt: normalizeIsoTimestamp(row.created_at),
  };
}

/**
 * Direct SQL ApiStore adapter compatible with both @electric-sql/pglite and
 * standard node-postgres clients/pools.
 */
export function createPgStore(db: PgQueryable): ApiStore {
  return {
    async checkAndIncrementRateLimit(
      keyHash: string,
      limit: number,
      windowSeconds: number,
    ): Promise<boolean> {
      const result = await db.query<{ allowed: boolean }>(
        'SELECT public.check_and_increment_rate_limit($1, $2, $3) AS allowed',
        [keyHash, limit, windowSeconds],
      );
      return Boolean(result.rows[0]?.allowed);
    },

    async insertLetter(params: CreateLetterParams): Promise<InsertLetterResult> {
      try {
        const result = await db.query<LetterRow>(
          `
            INSERT INTO public.letters (slug, sender, recipient, body, template, created_at)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING slug, sender, recipient, body, template, created_at
          `,
          [
            params.slug,
            params.sender,
            params.recipient,
            params.body,
            params.template,
            params.createdAt,
          ],
        );

        const row = result.rows[0];
        if (!row) {
          return { ok: false, code: 'db_error' };
        }

        return { ok: true, letter: mapLetterRow(row) };
      } catch (error) {
        if (getPgErrorCode(error) === '23505') {
          return { ok: false, code: 'duplicate_slug', cause: error };
        }
        return { ok: false, code: 'db_error', cause: error };
      }
    },

    async getLetterBySlug(slug: string): Promise<LetterRecord | null> {
      const result = await db.query<LetterRow>(
        `
          SELECT slug, sender, recipient, body, template, created_at
          FROM public.letters
          WHERE slug = $1
          LIMIT 1
        `,
        [slug],
      );

      const row = result.rows[0];
      return row ? mapLetterRow(row) : null;
    },

    async insertTree(params: CreateTreeParams): Promise<InsertTreeResult> {
      try {
        const result = await db.query<TreeRow>(
          `
            INSERT INTO public.trees (
              slug,
              owner_name,
              greeting,
              unlock_date,
              owner_timezone,
              unlock_at,
              owner_secret_hash,
              created_at
            )
            VALUES ($1, $2, $3, $4::date, $5, $6::timestamptz, $7, $8::timestamptz)
            RETURNING
              id,
              slug,
              owner_name,
              greeting,
              to_char(unlock_date, 'YYYY-MM-DD') AS unlock_date,
              owner_timezone,
              unlock_at,
              owner_secret_hash,
              created_at
          `,
          [
            params.slug,
            params.ownerName,
            params.greeting,
            params.unlockDate,
            params.ownerTimezone,
            params.unlockAt,
            params.ownerSecretHash,
            params.createdAt,
          ],
        );

        const row = result.rows[0];
        if (!row) {
          return { ok: false, code: 'db_error' };
        }

        return { ok: true, tree: mapTreeRow(row) };
      } catch (error) {
        if (getPgErrorCode(error) === '23505') {
          return { ok: false, code: 'duplicate_slug', cause: error };
        }
        return { ok: false, code: 'db_error', cause: error };
      }
    },

    async getTreeBySlug(slug: string): Promise<StoredTreeRecord | null> {
      const result = await db.query<TreeRow>(
        `
          SELECT
            id,
            slug,
            owner_name,
            greeting,
            to_char(unlock_date, 'YYYY-MM-DD') AS unlock_date,
            owner_timezone,
            unlock_at,
            owner_secret_hash,
            created_at
          FROM public.trees
          WHERE slug = $1
          LIMIT 1
        `,
        [slug],
      );

      const row = result.rows[0];
      return row ? mapTreeRow(row) : null;
    },

    async getTreesBySlugs(slugs: string[]): Promise<StoredTreeRecord[]> {
      if (slugs.length === 0) {
        return [];
      }

      const result = await db.query<TreeRow>(
        `
          SELECT
            id,
            slug,
            owner_name,
            greeting,
            to_char(unlock_date, 'YYYY-MM-DD') AS unlock_date,
            owner_timezone,
            unlock_at,
            owner_secret_hash,
            created_at
          FROM public.trees
          WHERE slug = ANY($1::text[])
          ORDER BY created_at DESC
        `,
        [slugs],
      );

      return result.rows.map(mapTreeRow);
    },
  };
}
