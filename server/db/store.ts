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

export interface CreateTreeParams {
  slug: string;
  ownerName: string;
  greeting: string;
  unlockDate: string;
  ownerTimezone: string;
  unlockAt: string;
  ownerSecretHash: string;
  createdAt: string;
}

export interface StoredTreeRecord {
  id: string;
  slug: string;
  ownerName: string;
  greeting: string;
  unlockDate: string;
  ownerTimezone: string;
  unlockAt: string;
  ownerSecretHash: string;
  createdAt: string;
}

export type InsertTreeResult =
  | { ok: true; tree: StoredTreeRecord }
  | { ok: false; code: 'duplicate_slug' | 'db_error'; cause?: unknown };

export interface CreateWishParams {
  treeSlug: string;
  guestName: string | null;
  body: string;
  template: TemplateId;
  deviceHash?: string;
  maxCapacity?: number;
  maxPerDevice?: number | null;
  createdAt: string;
}

export interface StoredWishMetadata {
  id: string;
  slot: number;
  guestName: string | null;
  template: TemplateId;
  createdAt: string;
}

export interface StoredWishEnvelope extends StoredWishMetadata {
  readAt: string | null;
}

export interface StoredWishFull extends StoredWishMetadata {
  body: string;
  readAt: string;
}

export type InsertWishResult =
  | {
      ok: true;
      wish: StoredWishMetadata;
      deviceWishCount: number;
    }
  | {
      ok: false;
      code: 'not_found' | 'tree_full' | 'device_limit' | 'db_error';
      deviceWishCount?: number;
      cause?: unknown;
    };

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

  insertTree(params: CreateTreeParams): Promise<InsertTreeResult>;

  getTreeBySlug(slug: string): Promise<StoredTreeRecord | null>;

  getTreesBySlugs(slugs: string[]): Promise<StoredTreeRecord[]>;

  insertWish(params: CreateWishParams): Promise<InsertWishResult>;

  listWishesForTree(treeId: string): Promise<StoredWishEnvelope[]>;

  readWishAndMarkRead(
    treeId: string,
    wishId: string,
    readAtIso: string,
  ): Promise<StoredWishFull | null>;

  countWishesForDevice(treeId: string, deviceHash: string): Promise<number>;
}

export function normalizeIsoDate(value: Date | string): string {
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return match ? match[1] : value;
  }
  const year = String(value.getUTCFullYear()).padStart(4, '0');
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeIsoTimestamp(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}
