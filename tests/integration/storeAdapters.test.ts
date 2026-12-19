import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import {
  createSupabaseStore,
  createSupabaseStoreFromEnv,
  type SupabaseLikeClient,
} from '../../server/db/supabaseStore';

describe('server/db storage adapters', () => {
  const handlesToClose: PgliteStoreHandle[] = [];
  const tempDirsToRemove: string[] = [];

  afterEach(async () => {
    while (handlesToClose.length > 0) {
      const handle = handlesToClose.pop()!;
      await handle.close();
    }
    while (tempDirsToRemove.length > 0) {
      const dir = tempDirsToRemove.pop()!;
      for (let i = 0; i < 5; i += 1) {
        try {
          await fs.rm(dir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }
  });

  it('inserts, reads, enforces unique slugs, and runs SQL rate limits on in-memory PGlite', async () => {
    const handle = await createPgliteStore({ dataDir: 'memory' });
    handlesToClose.push(handle);

    expect(handle.appliedMigrations).toContain('001_create_letters.sql');

    const createdAt = '2026-12-20T12:34:56.000Z';
    const inserted = await handle.store.insertLetter({
      slug: 'storeTestSlug_01',
      sender: 'Bảo Khang',
      recipient: 'Minh Anh',
      body: 'Chúc Giáng sinh an lành!',
      template: 'velvet-red',
      createdAt,
    });

    expect(inserted).toEqual({
      ok: true,
      letter: {
        slug: 'storeTestSlug_01',
        sender: 'Bảo Khang',
        recipient: 'Minh Anh',
        body: 'Chúc Giáng sinh an lành!',
        template: 'velvet-red',
        created_at: createdAt,
      },
    });

    const duplicate = await handle.store.insertLetter({
      slug: 'storeTestSlug_01',
      sender: 'Lan',
      recipient: 'Hùng',
      body: 'Trùng slug',
      template: 'kraft',
      createdAt,
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.code).toBe('duplicate_slug');
    }

    const fetched = await handle.store.getLetterBySlug('storeTestSlug_01');
    expect(fetched).toEqual(inserted.ok ? inserted.letter : null);
    expect(await handle.store.getLetterBySlug('nonexistentSlug99')).toBeNull();

    const keyHash = 'f'.repeat(64);
    expect(await handle.store.checkAndIncrementRateLimit(keyHash, 2, 900)).toBe(true);
    expect(await handle.store.checkAndIncrementRateLimit(keyHash, 2, 900)).toBe(true);
    expect(await handle.store.checkAndIncrementRateLimit(keyHash, 2, 900)).toBe(false);
  });

  it('persists data across restarts on a local PGlite dataDir without re-running applied migrations', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'christmas-tree-pglite-'));
    tempDirsToRemove.push(tempDir);
    const dataDir = path.join(tempDir, '.pglite-dev');

    const first = await createPgliteStore({ dataDir });
    expect(first.appliedMigrations).toContain('001_create_letters.sql');
    await first.store.insertLetter({
      slug: 'persistSlug_1234',
      sender: 'An',
      recipient: 'Bình',
      body: 'Lưu bền vững trên đĩa!',
      template: 'forest-green',
      createdAt: '2026-12-20T09:00:00.000Z',
    });
    await first.close();

    const second = await createPgliteStore({ dataDir });
    handlesToClose.push(second);
    expect(second.appliedMigrations).toContain('001_create_letters.sql');

    const persisted = await second.store.getLetterBySlug('persistSlug_1234');
    expect(persisted).toEqual({
      slug: 'persistSlug_1234',
      sender: 'An',
      recipient: 'Bình',
      body: 'Lưu bền vững trên đĩa!',
      template: 'forest-green',
      created_at: '2026-12-20T09:00:00.000Z',
    });
  });

  it('returns null from createSupabaseStoreFromEnv when required env vars are missing', () => {
    expect(createSupabaseStoreFromEnv({})).toBeNull();
    expect(createSupabaseStoreFromEnv({ SUPABASE_URL: 'https://x.supabase.co' })).toBeNull();
    expect(createSupabaseStoreFromEnv({ SUPABASE_SERVICE_ROLE_KEY: 'secret' })).toBeNull();
  });

  it('delegates SQL/RPC operations cleanly in createSupabaseStore and normalizes timestamps & 23505 collisions', async () => {
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    let insertShouldCollide = false;
    const storedRow = {
      slug: 'supaSlug_1234567',
      sender: 'Bảo Khang',
      recipient: 'Minh Anh',
      body: 'Chúc Giáng sinh!',
      template: 'ivory-gold',
      created_at: '2026-12-20T12:00:00+00:00',
    };

    const fakeClient: SupabaseLikeClient = {
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        return { data: true, error: null };
      },
      from: (table) => {
        expect(table).toBe('letters');
        return {
          insert: () => ({
            select: () => ({
              single: async () =>
                insertShouldCollide
                  ? { data: null, error: { code: '23505', message: 'duplicate key' } }
                  : { data: storedRow, error: null },
            }),
          }),
          select: () => ({
            eq: (_col: string, value: string) => ({
              maybeSingle: async () =>
                value === storedRow.slug
                  ? { data: storedRow, error: null }
                  : { data: null, error: null },
            }),
          }),
        };
      },
    };

    const store = createSupabaseStore(fakeClient);

    expect(await store.checkAndIncrementRateLimit('a'.repeat(64), 10, 900)).toBe(true);
    expect(rpcCalls).toEqual([
      {
        fn: 'check_and_increment_rate_limit',
        args: { p_key_hash: 'a'.repeat(64), p_limit: 10, p_window_seconds: 900 },
      },
    ]);

    const inserted = await store.insertLetter({
      slug: storedRow.slug,
      sender: storedRow.sender,
      recipient: storedRow.recipient,
      body: storedRow.body,
      template: 'ivory-gold',
      createdAt: '2026-12-20T12:00:00.000Z',
    });
    expect(inserted).toEqual({
      ok: true,
      letter: {
        ...storedRow,
        template: 'ivory-gold',
        created_at: '2026-12-20T12:00:00.000Z',
      },
    });

    insertShouldCollide = true;
    const collision = await store.insertLetter({
      slug: storedRow.slug,
      sender: storedRow.sender,
      recipient: storedRow.recipient,
      body: storedRow.body,
      template: 'ivory-gold',
      createdAt: '2026-12-20T12:00:00.000Z',
    });
    expect(collision.ok).toBe(false);
    if (!collision.ok) {
      expect(collision.code).toBe('duplicate_slug');
    }

    expect(await store.getLetterBySlug(storedRow.slug)).toEqual({
      ...storedRow,
      template: 'ivory-gold',
      created_at: '2026-12-20T12:00:00.000Z',
    });
    expect(await store.getLetterBySlug('missingSlug12345')).toBeNull();
  });

  it('inserts, reads, and enforces unique slugs for trees on both PGlite and SupabaseStore', async () => {
    const handle = await createPgliteStore({ dataDir: 'memory' });
    handlesToClose.push(handle);

    expect(handle.appliedMigrations).toContain('002_create_trees.sql');

    const treeInput = {
      slug: 'treeSlug_store01',
      ownerName: 'Duy',
      greeting: 'Viết cho mình vài dòng nhé!',
      unlockDate: '2026-12-25',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-24T17:00:00.000Z',
      ownerSecretHash: 'a'.repeat(64),
      createdAt: '2026-12-20T05:00:00.000Z',
    };

    const inserted = await handle.store.insertTree(treeInput);
    expect(inserted.ok).toBe(true);
    if (inserted.ok) {
      expect(inserted.tree.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(inserted.tree).toEqual({
        id: inserted.tree.id,
        ...treeInput,
      });
    }

    const dup = await handle.store.insertTree({
      ...treeInput,
      ownerName: 'Người khác',
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.code).toBe('duplicate_slug');
    }

    const fetched = await handle.store.getTreeBySlug(treeInput.slug);
    expect(fetched).toEqual(inserted.ok ? inserted.tree : null);
    expect(await handle.store.getTreeBySlug('missingTree_9999')).toBeNull();

    const secondTreeInput = {
      slug: 'treeSlug_store02',
      ownerName: 'Minh Anh',
      greeting: 'Chúc Giáng sinh!',
      unlockDate: '2026-12-31',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-30T17:00:00.000Z',
      ownerSecretHash: 'b'.repeat(64),
      createdAt: '2026-12-20T06:00:00.000Z',
    };
    const insertedSecond = await handle.store.insertTree(secondTreeInput);
    expect(insertedSecond.ok).toBe(true);

    expect(await handle.store.getTreesBySlugs([])).toEqual([]);
    const batchPg = await handle.store.getTreesBySlugs([
      treeInput.slug,
      'missingTree_9999',
      secondTreeInput.slug,
    ]);
    expect(batchPg).toHaveLength(2);
    expect(batchPg.map((t) => t.slug)).toEqual([secondTreeInput.slug, treeInput.slug]);
    expect(batchPg[0]).toEqual(insertedSecond.ok ? insertedSecond.tree : null);
    expect(batchPg[1]).toEqual(inserted.ok ? inserted.tree : null);

    // SupabaseStore delegation check for public.trees
    const storedSupaTreeRow = {
      id: '11111111-2222-3333-4444-555555555555',
      slug: treeInput.slug,
      owner_name: treeInput.ownerName,
      greeting: treeInput.greeting,
      unlock_date: treeInput.unlockDate,
      owner_timezone: treeInput.ownerTimezone,
      unlock_at: '2026-12-24T17:00:00+00:00',
      owner_secret_hash: treeInput.ownerSecretHash,
      created_at: '2026-12-20T05:00:00+00:00',
    };
    const storedSupaTreeRow2 = {
      id: '22222222-3333-4444-5555-666666666666',
      slug: secondTreeInput.slug,
      owner_name: secondTreeInput.ownerName,
      greeting: secondTreeInput.greeting,
      unlock_date: secondTreeInput.unlockDate,
      owner_timezone: secondTreeInput.ownerTimezone,
      unlock_at: '2026-12-30T17:00:00+00:00',
      owner_secret_hash: secondTreeInput.ownerSecretHash,
      created_at: '2026-12-20T06:00:00+00:00',
    };
    const allSupaRows = [storedSupaTreeRow, storedSupaTreeRow2];
    const inCalls: Array<{ col: string; values: string[] }> = [];
    let collide = false;
    const supaClient: SupabaseLikeClient = {
      rpc: async () => ({ data: true, error: null }),
      from: (table) => {
        expect(table).toBe('trees');
        return {
          insert: () => ({
            select: () => ({
              single: async () =>
                collide
                  ? { data: null, error: { code: '23505', message: 'duplicate key' } }
                  : { data: storedSupaTreeRow, error: null },
            }),
          }),
          select: () => ({
            eq: (_col: string, value: string) => ({
              maybeSingle: async () =>
                value === storedSupaTreeRow.slug
                  ? { data: storedSupaTreeRow, error: null }
                  : { data: null, error: null },
            }),
            in: async (col: string, values: string[]) => {
              inCalls.push({ col, values });
              return {
                data: allSupaRows.filter((row) => values.includes(row.slug)),
                error: null,
              };
            },
          }),
        };
      },
    };

    const supaStore = createSupabaseStore(supaClient);
    const supaInserted = await supaStore.insertTree(treeInput);
    expect(supaInserted).toEqual({
      ok: true,
      tree: {
        id: storedSupaTreeRow.id,
        ...treeInput,
      },
    });

    collide = true;
    const supaCollision = await supaStore.insertTree(treeInput);
    expect(supaCollision.ok).toBe(false);
    if (!supaCollision.ok) {
      expect(supaCollision.code).toBe('duplicate_slug');
    }

    expect(await supaStore.getTreeBySlug(treeInput.slug)).toEqual({
      id: storedSupaTreeRow.id,
      ...treeInput,
    });
    expect(await supaStore.getTreeBySlug('missingTree_9999')).toBeNull();

    expect(await supaStore.getTreesBySlugs([])).toEqual([]);
    expect(inCalls).toHaveLength(0);

    const batchSupa = await supaStore.getTreesBySlugs([
      treeInput.slug,
      'missingTree_9999',
      secondTreeInput.slug,
    ]);
    expect(inCalls).toEqual([
      { col: 'slug', values: [treeInput.slug, 'missingTree_9999', secondTreeInput.slug] },
    ]);
    expect(batchSupa).toEqual([
      { id: storedSupaTreeRow.id, ...treeInput },
      { id: storedSupaTreeRow2.id, ...secondTreeInput },
    ]);
  });
});
