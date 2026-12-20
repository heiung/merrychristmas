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

  it('inserts wishes atomically and lists public wish envelopes ordered by slot on both PGlite and SupabaseStore', async () => {
    const handle = await createPgliteStore({ dataDir: 'memory' });
    handlesToClose.push(handle);

    expect(handle.appliedMigrations).toContain('003_create_wishes.sql');

    const createdTree = await handle.store.insertTree({
      slug: 'treeWishStore_01',
      ownerName: 'Duy',
      greeting: 'Viết lời chúc nhé!',
      unlockDate: '2026-12-25',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-24T17:00:00.000Z',
      ownerSecretHash: 'b'.repeat(64),
      createdAt: '2026-12-20T05:00:00.000Z',
    });
    expect(createdTree.ok).toBe(true);
    if (!createdTree.ok) return;

    const missing = await handle.store.insertWish({
      treeSlug: 'missingSlug_9999',
      guestName: 'An',
      body: 'Không tồn tại',
      template: 'kraft',
      createdAt: '2026-12-20T06:00:00.000Z',
    });
    expect(missing).toEqual({ ok: false, code: 'not_found', deviceWishCount: 0 });

    const first = await handle.store.insertWish({
      treeSlug: 'treeWishStore_01',
      guestName: 'Minh Anh',
      body: 'Bí mật số 1',
      template: 'velvet-red',
      createdAt: '2026-12-20T06:00:00.000Z',
    });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.wish.slot).toBe(0);
      expect(first.wish.guestName).toBe('Minh Anh');
      expect(first.wish.template).toBe('velvet-red');
      expect(first.wish.createdAt).toBe('2026-12-20T06:00:00.000Z');
      expect('body' in first.wish).toBe(false);
      expect('deviceHash' in first.wish).toBe(false);
    }

    const second = await handle.store.insertWish({
      treeSlug: 'treeWishStore_01',
      guestName: null,
      body: 'Bí mật số 2',
      template: 'snowfall',
      createdAt: '2026-12-20T06:05:00.000Z',
    });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.wish.slot).toBe(1);
      expect(second.wish.guestName).toBeNull();
    }

    const listed = await handle.store.listWishesForTree(createdTree.tree.id);
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({
      slot: 0,
      guestName: 'Minh Anh',
      template: 'velvet-red',
      createdAt: '2026-12-20T06:00:00.000Z',
      readAt: null,
    });
    expect(listed[1]).toMatchObject({
      slot: 1,
      guestName: null,
      template: 'snowfall',
      createdAt: '2026-12-20T06:05:00.000Z',
      readAt: null,
    });
    expect('body' in listed[0]).toBe(false);
    expect('deviceHash' in listed[0]).toBe(false);

    // SupabaseStore delegation check for insertWish + listWishesForTree
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const selectedColumns: string[] = [];
    let rpcMode: 'ok' | 'tree_full' | 'device_limit' | 'not_found' = 'ok';
    const supaWishRow = {
      id: '22222222-3333-4444-5555-666666666666',
      slot: 0,
      guest_name: 'Lan',
      template: 'forest-green',
      created_at: '2026-12-20T08:00:00+00:00',
      read_at: null,
    };

    const supaClient: SupabaseLikeClient = {
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (rpcMode === 'ok') {
          return {
            data: [
              {
                status: 'ok',
                id: supaWishRow.id,
                slot: supaWishRow.slot,
                guest_name: supaWishRow.guest_name,
                template: supaWishRow.template,
                created_at: supaWishRow.created_at,
                device_wish_count: 1,
              },
            ],
            error: null,
          };
        }
        return {
          data: [
            {
              status: rpcMode,
              id: null,
              slot: null,
              guest_name: null,
              template: null,
              created_at: null,
              device_wish_count: rpcMode === 'device_limit' ? 2 : 0,
            },
          ],
          error: null,
        };
      },
      from: (table) => {
        expect(table).toBe('wishes');
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: null, error: null }),
            }),
          }),
          select: (columns: string) => {
            selectedColumns.push(columns);
            return {
              eq: (_col: string, _value: string) => ({
                maybeSingle: async () => ({ data: null, error: null }),
                order: async () => ({ data: [supaWishRow], error: null }),
              }),
            };
          },
        };
      },
    };

    const supaStore = createSupabaseStore(supaClient);
    const supaInserted = await supaStore.insertWish({
      treeSlug: 'treeWishStore_01',
      guestName: 'Lan',
      body: 'Chúc Giáng sinh!',
      template: 'forest-green',
      deviceHash: 'd'.repeat(64),
      maxCapacity: 14,
      maxPerDevice: 2,
      createdAt: '2026-12-20T08:00:00.000Z',
    });
    expect(supaInserted).toEqual({
      ok: true,
      wish: {
        id: supaWishRow.id,
        slot: 0,
        guestName: 'Lan',
        template: 'forest-green',
        createdAt: '2026-12-20T08:00:00.000Z',
      },
      deviceWishCount: 1,
    });
    expect(rpcCalls[0]).toEqual({
      fn: 'insert_wish',
      args: {
        p_tree_slug: 'treeWishStore_01',
        p_guest_name: 'Lan',
        p_body: 'Chúc Giáng sinh!',
        p_template: 'forest-green',
        p_device_hash: 'd'.repeat(64),
        p_max_capacity: 14,
        p_max_per_device: 2,
        p_created_at: '2026-12-20T08:00:00.000Z',
      },
    });

    rpcMode = 'tree_full';
    expect(
      await supaStore.insertWish({
        treeSlug: 'treeWishStore_01',
        guestName: null,
        body: 'Full',
        template: 'kraft',
        createdAt: '2026-12-20T08:05:00.000Z',
      }),
    ).toEqual({ ok: false, code: 'tree_full', deviceWishCount: 0 });

    rpcMode = 'device_limit';
    expect(
      await supaStore.insertWish({
        treeSlug: 'treeWishStore_01',
        guestName: null,
        body: 'Limit',
        template: 'kraft',
        createdAt: '2026-12-20T08:06:00.000Z',
      }),
    ).toEqual({ ok: false, code: 'device_limit', deviceWishCount: 2 });

    const supaListed = await supaStore.listWishesForTree('11111111-2222-3333-4444-555555555555');
    expect(selectedColumns[0]).not.toContain('body');
    expect(selectedColumns[0]).not.toContain('device_hash');
    expect(supaListed).toEqual([
      {
        id: supaWishRow.id,
        slot: 0,
        guestName: 'Lan',
        template: 'forest-green',
        createdAt: '2026-12-20T08:00:00.000Z',
        readAt: null,
      },
    ]);
  });

  it('reads wish content and atomically marks read_at once on both PGlite and SupabaseStore without exposing device_hash', async () => {
    const handle = await createPgliteStore({ dataDir: 'memory' });
    handlesToClose.push(handle);

    const treeA = await handle.store.insertTree({
      slug: 'readWishTree_A01',
      ownerName: 'Bảo Khang',
      greeting: '',
      unlockDate: '2026-12-25',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-24T17:00:00.000Z',
      ownerSecretHash: 'c'.repeat(64),
      createdAt: '2026-12-20T05:00:00.000Z',
    });
    const treeB = await handle.store.insertTree({
      slug: 'readWishTree_B02',
      ownerName: 'Minh Anh',
      greeting: '',
      unlockDate: '2026-12-25',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-24T17:00:00.000Z',
      ownerSecretHash: 'd'.repeat(64),
      createdAt: '2026-12-20T05:01:00.000Z',
    });
    expect(treeA.ok && treeB.ok).toBe(true);
    if (!treeA.ok || !treeB.ok) return;

    const createdWish = await handle.store.insertWish({
      treeSlug: treeA.tree.slug,
      guestName: 'Ngọc Mai',
      body: 'Chúc Giáng sinh an lành ữ ỡ ặ ẫ! 🎄',
      template: 'parchment',
      deviceHash: 'e'.repeat(64),
      createdAt: '2026-12-20T07:00:00.000Z',
    });
    expect(createdWish.ok).toBe(true);
    if (!createdWish.ok) return;

    // Wrong tree ID -> null and does NOT mark read
    expect(
      await handle.store.readWishAndMarkRead(
        treeB.tree.id,
        createdWish.wish.id,
        '2026-12-25T00:00:01.000Z',
      ),
    ).toBeNull();

    // Missing or malformed wish ID -> null (never throws)
    expect(
      await handle.store.readWishAndMarkRead(
        treeA.tree.id,
        '00000000-0000-0000-0000-000000000000',
        '2026-12-25T00:00:01.000Z',
      ),
    ).toBeNull();
    expect(
      await handle.store.readWishAndMarkRead(
        treeA.tree.id,
        'not-a-valid-uuid',
        '2026-12-25T00:00:01.000Z',
      ),
    ).toBeNull();

    // Still unread after failed lookups
    const beforeReadList = await handle.store.listWishesForTree(treeA.tree.id);
    expect(beforeReadList[0]?.readAt).toBeNull();

    // First read sets read_at atomically and returns full content without device_hash
    const firstReadAt = '2026-12-25T00:05:00.000Z';
    const firstRead = await handle.store.readWishAndMarkRead(
      treeA.tree.id,
      createdWish.wish.id,
      firstReadAt,
    );
    expect(firstRead).toEqual({
      id: createdWish.wish.id,
      slot: 0,
      guestName: 'Ngọc Mai',
      body: 'Chúc Giáng sinh an lành ữ ỡ ặ ẫ! 🎄',
      template: 'parchment',
      createdAt: '2026-12-20T07:00:00.000Z',
      readAt: firstReadAt,
    });
    expect('deviceHash' in (firstRead as unknown as Record<string, unknown>)).toBe(false);
    expect('device_hash' in (firstRead as unknown as Record<string, unknown>)).toBe(false);

    // Subsequent read preserves the original read_at timestamp (COALESCE)
    const secondRead = await handle.store.readWishAndMarkRead(
      treeA.tree.id,
      createdWish.wish.id,
      '2026-12-25T01:30:00.000Z',
    );
    expect(secondRead?.readAt).toBe(firstReadAt);

    // listWishesForTree reflects persisted read_at
    const afterReadList = await handle.store.listWishesForTree(treeA.tree.id);
    expect(afterReadList[0]?.readAt).toBe(firstReadAt);

    // SupabaseStore delegation check for readWishAndMarkRead (unread -> marks once, already read -> preserves original read_at)
    const supaTreeId = '11111111-2222-3333-4444-555555555555';
    const supaWishId = '66666666-7777-8888-9999-aaaaaaaaaaaa';
    const supaRow: {
      id: string;
      tree_id: string;
      slot: number;
      guest_name: string | null;
      body: string;
      template: 'ivory-gold';
      created_at: string;
      read_at: string | null;
    } = {
      id: supaWishId,
      tree_id: supaTreeId,
      slot: 2,
      guest_name: null,
      body: 'Lời chúc bí mật qua Supabase!',
      template: 'ivory-gold',
      created_at: '2026-12-20T09:00:00+00:00',
      read_at: null,
    };
    const requestedColumns: string[] = [];

    const supaClient: SupabaseLikeClient = {
      rpc: async () => ({ data: true, error: null }),
      from: (table) => {
        expect(table).toBe('wishes');
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: null, error: null }),
            }),
          }),
          update: (values: Record<string, unknown>) => {
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: (col: string, value: string) => {
                filters[col] = value;
                return chain;
              },
              is: (col: string, value: null) => {
                filters[col] = value;
                return chain;
              },
              select: (columns: string) => {
                requestedColumns.push(columns);
                return {
                  maybeSingle: async () => {
                    const matches =
                      filters.tree_id === supaRow.tree_id &&
                      filters.id === supaRow.id &&
                      filters.read_at === null &&
                      supaRow.read_at === null;
                    if (!matches) {
                      return { data: null, error: null };
                    }
                    supaRow.read_at = String(values.read_at);
                    return {
                      data: {
                        id: supaRow.id,
                        slot: supaRow.slot,
                        guest_name: supaRow.guest_name,
                        body: supaRow.body,
                        template: supaRow.template,
                        created_at: supaRow.created_at,
                        read_at: supaRow.read_at,
                      },
                      error: null,
                    };
                  },
                };
              },
              maybeSingle: async () => ({ data: null, error: null }),
            };
            return {
              eq: (col: string, value: string) => chain.eq(col, value),
            };
          },
          select: (columns: string) => {
            requestedColumns.push(columns);
            const filters: Record<string, unknown> = {};
            const chain = {
              eq: (col: string, value: string) => {
                filters[col] = value;
                return chain;
              },
              maybeSingle: async () => {
                if (filters.tree_id === supaRow.tree_id && filters.id === supaRow.id) {
                  return {
                    data: {
                      id: supaRow.id,
                      slot: supaRow.slot,
                      guest_name: supaRow.guest_name,
                      body: supaRow.body,
                      template: supaRow.template,
                      created_at: supaRow.created_at,
                      read_at: supaRow.read_at,
                    },
                    error: null,
                  };
                }
                return { data: null, error: null };
              },
            };
            return {
              eq: (col: string, value: string) => chain.eq(col, value),
            };
          },
        };
      },
    };

    const supaStore = createSupabaseStore(supaClient);
    const supaFirst = await supaStore.readWishAndMarkRead(
      supaTreeId,
      supaWishId,
      '2026-12-25T00:10:00.000Z',
    );
    expect(supaFirst).toEqual({
      id: supaWishId,
      slot: 2,
      guestName: null,
      body: 'Lời chúc bí mật qua Supabase!',
      template: 'ivory-gold',
      createdAt: '2026-12-20T09:00:00.000Z',
      readAt: '2026-12-25T00:10:00.000Z',
    });

    // Second read preserves original read_at via fallback SELECT
    const supaSecond = await supaStore.readWishAndMarkRead(
      supaTreeId,
      supaWishId,
      '2026-12-25T02:00:00.000Z',
    );
    expect(supaSecond?.readAt).toBe('2026-12-25T00:10:00.000Z');

    // Missing wish returns null
    expect(
      await supaStore.readWishAndMarkRead(
        supaTreeId,
        '00000000-0000-0000-0000-000000000000',
        '2026-12-25T02:00:00.000Z',
      ),
    ).toBeNull();

    for (const cols of requestedColumns) {
      expect(cols).not.toContain('device_hash');
    }
  });

  it('counts wishes per (treeId, deviceHash) independently across trees on both PGlite and SupabaseStore', async () => {
    const handle = await createPgliteStore({ dataDir: 'memory' });
    handlesToClose.push(handle);

    const treeA = await handle.store.insertTree({
      slug: 'treeCountDev_001',
      ownerName: 'Duy',
      greeting: '',
      unlockDate: '2026-12-25',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-24T17:00:00.000Z',
      ownerSecretHash: 'a'.repeat(64),
      createdAt: '2026-12-20T05:00:00.000Z',
    });
    const treeB = await handle.store.insertTree({
      slug: 'treeCountDev_002',
      ownerName: 'Lan',
      greeting: '',
      unlockDate: '2026-12-25',
      ownerTimezone: 'Asia/Ho_Chi_Minh',
      unlockAt: '2026-12-24T17:00:00.000Z',
      ownerSecretHash: 'b'.repeat(64),
      createdAt: '2026-12-20T05:00:00.000Z',
    });
    expect(treeA.ok).toBe(true);
    expect(treeB.ok).toBe(true);
    if (!treeA.ok || !treeB.ok) return;

    const deviceHash1 = '1'.repeat(64);
    const deviceHash2 = '2'.repeat(64);

    // Empty device hash always returns 0 without counting empty-hash rows
    expect(await handle.store.countWishesForDevice(treeA.tree.id, '')).toBe(0);
    expect(await handle.store.countWishesForDevice(treeA.tree.id, deviceHash1)).toBe(0);

    await handle.store.insertWish({
      treeSlug: treeA.tree.slug,
      guestName: 'Khách 1',
      body: 'Chúc 1',
      template: 'kraft',
      deviceHash: deviceHash1,
      maxPerDevice: 2,
      createdAt: '2026-12-20T06:00:00.000Z',
    });
    await handle.store.insertWish({
      treeSlug: treeA.tree.slug,
      guestName: 'Khách 1 lần 2',
      body: 'Chúc 2',
      template: 'snowfall',
      deviceHash: deviceHash1,
      maxPerDevice: 2,
      createdAt: '2026-12-20T06:01:00.000Z',
    });
    await handle.store.insertWish({
      treeSlug: treeB.tree.slug,
      guestName: 'Khách 1 cây B',
      body: 'Chúc cây B',
      template: 'velvet-red',
      deviceHash: deviceHash1,
      maxPerDevice: 2,
      createdAt: '2026-12-20T06:02:00.000Z',
    });

    expect(await handle.store.countWishesForDevice(treeA.tree.id, deviceHash1)).toBe(2);
    expect(await handle.store.countWishesForDevice(treeA.tree.id, deviceHash2)).toBe(0);
    expect(await handle.store.countWishesForDevice(treeB.tree.id, deviceHash1)).toBe(1);

    // SupabaseStore delegation check for countWishesForDevice
    const countQueries: Array<{
      table: string;
      columns: string;
      options: unknown;
      filters: Array<[string, string]>;
    }> = [];

    const supaClient: SupabaseLikeClient = {
      rpc: async () => ({ data: null, error: null }),
      from: (table) => ({
        insert: () => ({
          select: () => ({
            single: async () => ({ data: null, error: null }),
          }),
        }),
        select: (columns: string, options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }) => ({
          eq: (col1: string, val1: string) => ({
            maybeSingle: async () => ({ data: null, error: null }),
            eq: async (col2: string, val2: string) => {
              countQueries.push({
                table,
                columns,
                options,
                filters: [
                  [col1, val1],
                  [col2, val2],
                ],
              });
              return { data: null, count: 2, error: null };
            },
          }),
        }),
      }),
    };

    const supaStore = createSupabaseStore(supaClient);
    expect(await supaStore.countWishesForDevice(treeA.tree.id, '')).toBe(0);
    expect(countQueries).toHaveLength(0);

    expect(await supaStore.countWishesForDevice(treeA.tree.id, deviceHash1)).toBe(2);
    expect(countQueries).toEqual([
      {
        table: 'wishes',
        columns: 'id',
        options: { count: 'exact', head: true },
        filters: [
          ['tree_id', treeA.tree.id],
          ['device_hash', deviceHash1],
        ],
      },
    ]);
  });
});
