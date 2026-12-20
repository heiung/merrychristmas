import { createClient } from '@supabase/supabase-js';
import type { LetterRecord, TemplateId } from '../../shared/letterValidation';
import {
  normalizeIsoDate,
  normalizeIsoTimestamp,
  type ApiStore,
  type CreateLetterParams,
  type CreateTreeParams,
  type CreateWishParams,
  type InsertLetterResult,
  type InsertTreeResult,
  type InsertWishResult,
  type StoredTreeRecord,
  type StoredWishEnvelope,
  type StoredWishFull,
} from './store';

interface PostgrestErrorLike {
  code?: string;
  message?: string;
}

interface PostgrestResultLike<T> {
  data: T | null;
  error: PostgrestErrorLike | null;
  count?: number | null;
}

export interface SupabaseEqChain {
  eq?(
    column: string,
    value: string,
  ): SupabaseEqChain | PromiseLike<PostgrestResultLike<unknown>>;
  is?(column: string, value: null): SupabaseEqChain;
  select?(columns: string): {
    maybeSingle(): PromiseLike<PostgrestResultLike<unknown>>;
  };
  maybeSingle(): PromiseLike<PostgrestResultLike<unknown>>;
  order?(
    column: string,
    options?: { ascending?: boolean },
  ): PromiseLike<PostgrestResultLike<unknown[]>>;
}

export interface SupabaseLikeClient {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<PostgrestResultLike<unknown>>;
  from(table: string): {
    insert(values: Record<string, unknown>): {
      select(columns: string): {
        single(): PromiseLike<PostgrestResultLike<unknown>>;
      };
    };
    update?(values: Record<string, unknown>): {
      eq(column: string, value: string): SupabaseEqChain;
    };
    select(
      columns: string,
      options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean },
    ): {
      eq(column: string, value: string): SupabaseEqChain;
      in?(column: string, values: string[]): PromiseLike<PostgrestResultLike<unknown>>;
    };
  };
}

interface SupabaseLetterRow {
  slug: string;
  sender: string;
  recipient: string;
  body: string;
  template: TemplateId;
  created_at: string;
}

interface SupabaseTreeRow {
  id: string;
  slug: string;
  owner_name: string;
  greeting: string;
  unlock_date: string;
  owner_timezone: string;
  unlock_at: string;
  owner_secret_hash: string;
  created_at: string;
}

interface SupabaseInsertWishRpcRow {
  status: string;
  id: string | null;
  slot: number | string | null;
  guest_name: string | null;
  template: TemplateId | null;
  created_at: string | null;
  device_wish_count: number | string | null;
}

interface SupabaseWishEnvelopeRow {
  id: string;
  slot: number | string;
  guest_name: string | null;
  template: TemplateId;
  created_at: string;
  read_at: string | null;
}

interface SupabaseWishFullRow extends SupabaseWishEnvelopeRow {
  body: string;
  read_at: string;
}

const TREE_COLUMNS =
  'id, slug, owner_name, greeting, unlock_date, owner_timezone, unlock_at, owner_secret_hash, created_at';
const WISH_ENVELOPE_COLUMNS = 'id, slot, guest_name, template, created_at, read_at';
const WISH_FULL_COLUMNS = 'id, slot, guest_name, body, template, created_at, read_at';

function mapSupabaseLetterRow(row: SupabaseLetterRow): LetterRecord {
  return {
    slug: row.slug,
    sender: row.sender,
    recipient: row.recipient,
    body: row.body,
    template: row.template,
    created_at: normalizeIsoTimestamp(row.created_at),
  };
}

function mapSupabaseTreeRow(row: SupabaseTreeRow): StoredTreeRecord {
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

function mapSupabaseWishEnvelopeRow(row: SupabaseWishEnvelopeRow): StoredWishEnvelope {
  return {
    id: row.id,
    slot: Number(row.slot),
    guestName: row.guest_name,
    template: row.template,
    createdAt: normalizeIsoTimestamp(row.created_at),
    readAt: row.read_at === null ? null : normalizeIsoTimestamp(row.read_at),
  };
}

function mapSupabaseWishFullRow(row: SupabaseWishFullRow): StoredWishFull {
  return {
    id: row.id,
    slot: Number(row.slot),
    guestName: row.guest_name,
    body: row.body,
    template: row.template,
    createdAt: normalizeIsoTimestamp(row.created_at),
    readAt: normalizeIsoTimestamp(row.read_at),
  };
}

function mapSupabaseInsertWishRow(row: SupabaseInsertWishRpcRow | undefined): InsertWishResult {
  if (!row) {
    return { ok: false, code: 'db_error' };
  }

  const deviceWishCount = Number(row.device_wish_count ?? 0);

  if (row.status === 'not_found') {
    return { ok: false, code: 'not_found', deviceWishCount };
  }
  if (row.status === 'tree_full') {
    return { ok: false, code: 'tree_full', deviceWishCount };
  }
  if (row.status === 'device_limit') {
    return { ok: false, code: 'device_limit', deviceWishCount };
  }
  if (
    row.status === 'ok' &&
    row.id !== null &&
    row.slot !== null &&
    row.template !== null &&
    row.created_at !== null
  ) {
    return {
      ok: true,
      wish: {
        id: row.id,
        slot: Number(row.slot),
        guestName: row.guest_name,
        template: row.template,
        createdAt: normalizeIsoTimestamp(row.created_at),
      },
      deviceWishCount,
    };
  }

  return { ok: false, code: 'db_error' };
}

/**
 * Thin Supabase service_role adapter for Vercel production.
 * Delegates straight to Postgres tables and SQL functions with zero duplicated
 * business rules.
 */
export function createSupabaseStore(client: SupabaseLikeClient): ApiStore {
  return {
    async checkAndIncrementRateLimit(
      keyHash: string,
      limit: number,
      windowSeconds: number,
    ): Promise<boolean> {
      const { data, error } = await client.rpc('check_and_increment_rate_limit', {
        p_key_hash: keyHash,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });

      if (error) {
        throw new Error(error.message || 'Rate limit RPC failed');
      }

      return data !== false;
    },

    async insertLetter(params: CreateLetterParams): Promise<InsertLetterResult> {
      const { data, error } = await client
        .from('letters')
        .insert({
          slug: params.slug,
          sender: params.sender,
          recipient: params.recipient,
          body: params.body,
          template: params.template,
          created_at: params.createdAt,
        })
        .select('slug, sender, recipient, body, template, created_at')
        .single();

      if (error) {
        if (error.code === '23505') {
          return { ok: false, code: 'duplicate_slug', cause: error };
        }
        return { ok: false, code: 'db_error', cause: error };
      }

      if (!data) {
        return { ok: false, code: 'db_error' };
      }

      return {
        ok: true,
        letter: mapSupabaseLetterRow(data as SupabaseLetterRow),
      };
    },

    async getLetterBySlug(slug: string): Promise<LetterRecord | null> {
      const { data, error } = await client
        .from('letters')
        .select('slug, sender, recipient, body, template, created_at')
        .eq('slug', slug)
        .maybeSingle();

      if (error) {
        throw new Error(error.message || 'Failed to read letter');
      }

      if (!data) {
        return null;
      }

      return mapSupabaseLetterRow(data as SupabaseLetterRow);
    },

    async insertTree(params: CreateTreeParams): Promise<InsertTreeResult> {
      const { data, error } = await client
        .from('trees')
        .insert({
          slug: params.slug,
          owner_name: params.ownerName,
          greeting: params.greeting,
          unlock_date: params.unlockDate,
          owner_timezone: params.ownerTimezone,
          unlock_at: params.unlockAt,
          owner_secret_hash: params.ownerSecretHash,
          created_at: params.createdAt,
        })
        .select(TREE_COLUMNS)
        .single();

      if (error) {
        if (error.code === '23505') {
          return { ok: false, code: 'duplicate_slug', cause: error };
        }
        return { ok: false, code: 'db_error', cause: error };
      }

      if (!data) {
        return { ok: false, code: 'db_error' };
      }

      return {
        ok: true,
        tree: mapSupabaseTreeRow(data as SupabaseTreeRow),
      };
    },

    async getTreeBySlug(slug: string): Promise<StoredTreeRecord | null> {
      const { data, error } = await client
        .from('trees')
        .select(TREE_COLUMNS)
        .eq('slug', slug)
        .maybeSingle();

      if (error) {
        throw new Error(error.message || 'Failed to read tree');
      }

      if (!data) {
        return null;
      }

      return mapSupabaseTreeRow(data as SupabaseTreeRow);
    },

    async getTreesBySlugs(slugs: string[]): Promise<StoredTreeRecord[]> {
      if (slugs.length === 0) {
        return [];
      }

      const query = client.from('trees').select(TREE_COLUMNS);
      if (typeof query.in !== 'function') {
        throw new Error('Supabase client does not support .in() queries');
      }

      const { data, error } = await query.in('slug', slugs);
      if (error) {
        throw new Error(error.message || 'Failed to read trees');
      }

      if (!Array.isArray(data)) {
        return [];
      }

      return (data as SupabaseTreeRow[]).map(mapSupabaseTreeRow);
    },

    async insertWish(params: CreateWishParams): Promise<InsertWishResult> {
      const { data, error } = await client.rpc('insert_wish', {
        p_tree_slug: params.treeSlug,
        p_guest_name: params.guestName,
        p_body: params.body,
        p_template: params.template,
        p_device_hash: params.deviceHash ?? '',
        p_max_capacity: params.maxCapacity ?? 14,
        p_max_per_device: params.maxPerDevice ?? null,
        p_created_at: params.createdAt,
      });

      if (error) {
        return { ok: false, code: 'db_error', cause: error };
      }

      const rawRow = Array.isArray(data) ? data[0] : data;
      return mapSupabaseInsertWishRow(rawRow as SupabaseInsertWishRpcRow | undefined);
    },

    async listWishesForTree(treeId: string): Promise<StoredWishEnvelope[]> {
      const query = client.from('wishes').select(WISH_ENVELOPE_COLUMNS).eq('tree_id', treeId);
      if (!query.order) {
        throw new Error('Supabase client is missing .order() support');
      }
      const { data, error } = await query.order('slot', { ascending: true });

      if (error) {
        throw new Error(error.message || 'Failed to list wishes');
      }

      if (!Array.isArray(data)) {
        return [];
      }

      return (data as SupabaseWishEnvelopeRow[]).map(mapSupabaseWishEnvelopeRow);
    },

    async readWishAndMarkRead(
      treeId: string,
      wishId: string,
      readAtIso: string,
    ): Promise<StoredWishFull | null> {
      const table = client.from('wishes');
      if (typeof table.update !== 'function') {
        throw new Error('Supabase client is missing .update() support');
      }

      const updateStep1 = table.update({ read_at: readAtIso }).eq('tree_id', treeId);
      if (!updateStep1.eq) {
        throw new Error('Supabase client is missing chained .eq() support');
      }
      const updateStep2 = updateStep1.eq('id', wishId);
      if (!('is' in updateStep2) || !updateStep2.is) {
        throw new Error('Supabase client is missing .is() support');
      }
      const updateStep3 = updateStep2.is('read_at', null);
      if (!updateStep3.select) {
        throw new Error('Supabase client is missing .select() after .update() support');
      }

      const { data: updatedData, error: updateError } = await updateStep3
        .select(WISH_FULL_COLUMNS)
        .maybeSingle();

      if (updateError) {
        if (updateError.code === '22P02') {
          return null;
        }
        throw new Error(updateError.message || 'Failed to mark wish as read');
      }

      if (updatedData) {
        return mapSupabaseWishFullRow(updatedData as SupabaseWishFullRow);
      }

      const selectStep1 = table.select(WISH_FULL_COLUMNS).eq('tree_id', treeId);
      if (!selectStep1.eq) {
        throw new Error('Supabase client is missing chained .eq() support');
      }
      const selectStep2 = selectStep1.eq('id', wishId);
      if (!('maybeSingle' in selectStep2) || typeof selectStep2.maybeSingle !== 'function') {
        throw new Error('Supabase client is missing .maybeSingle() after chained .eq() support');
      }
      const { data: existingData, error: selectError } = await selectStep2.maybeSingle();

      if (selectError) {
        if (selectError.code === '22P02') {
          return null;
        }
        throw new Error(selectError.message || 'Failed to read wish');
      }

      if (!existingData) {
        return null;
      }

      const row = existingData as SupabaseWishFullRow;
      return mapSupabaseWishFullRow({
        ...row,
        read_at: row.read_at ?? readAtIso,
      });
    },

    async countWishesForDevice(treeId: string, deviceHash: string): Promise<number> {
      if (!deviceHash) {
        return 0;
      }

      const query = client
        .from('wishes')
        .select('id', { count: 'exact', head: true })
        .eq('tree_id', treeId);
      if (!query.eq) {
        throw new Error('Supabase client is missing chained .eq() support');
      }

      const countQuery = query.eq('device_hash', deviceHash);
      if (!('then' in countQuery) || typeof countQuery.then !== 'function') {
        throw new Error('Supabase client is missing awaitable chained .eq() support');
      }

      const { count, error } = await countQuery;
      if (error) {
        throw new Error(error.message || 'Failed to count wishes for device');
      }

      return typeof count === 'number' && Number.isFinite(count) ? count : 0;
    },
  };
}

let cachedClientKey = '';
let cachedStore: ApiStore | null = null;

export function createSupabaseStoreFromEnv(
  env: Record<string, string | undefined> = process.env,
): ApiStore | null {
  const supabaseUrl = env.SUPABASE_URL?.trim();
  const supabaseServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return null;
  }

  const key = `${supabaseUrl}|${supabaseServiceRoleKey}`;
  if (cachedStore && cachedClientKey === key) {
    return cachedStore;
  }

  const client = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  cachedClientKey = key;
  cachedStore = createSupabaseStore(client as unknown as SupabaseLikeClient);
  return cachedStore;
}
