import type { LetterRecord, TemplateId } from '../../shared/letterValidation';

export interface CreateLetterParams {
  slug: string;
  sender: string;
  recipient: string;
  body: string;
  template: TemplateId;
  createdAt: string;
}

export type InsertLetterResult =
  | { ok: true; letter: LetterRecord }
  | { ok: false; code: 'duplicate_slug' | 'db_error'; cause?: unknown };

export interface PgQueryable {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
}

/**
 * Thin persistence seam shared across both the local Postgres (PGlite) store
 * and the production Supabase service_role store. Business rules stay in SQL
 * migrations and the shared API handlers — never duplicated per adapter.
 */
export interface ApiStore {
  checkAndIncrementRateLimit(
    keyHash: string,
    limit: number,
    windowSeconds: number,
  ): Promise<boolean>;

  insertLetter(params: CreateLetterParams): Promise<InsertLetterResult>;

  getLetterBySlug(slug: string): Promise<LetterRecord | null>;
}

export function normalizeIsoTimestamp(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}
