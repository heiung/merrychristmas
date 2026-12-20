import fs from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../../server/app';
import { createSystemClock } from '../../server/clock';
import { DEFAULT_MIGRATIONS_DIR } from '../../server/db/migrations';
import { createPgStore } from '../../server/db/pgStore';
import type { ApiRequest } from '../../server/http';
import { createTestDatabase, type TestDatabase } from '../helpers/testDb';

function makeApiRequest(method: string, pathname: string): ApiRequest {
  return {
    method,
    pathname,
    searchParams: new URLSearchParams(),
    headers: {},
    cookies: {},
    remoteAddress: '127.0.0.1',
    encrypted: false,
    readJsonBody: async () => ({ ok: true, data: {} }),
  };
}

describe('Postgres migrations, legacy cleanup (004), and rate-limit SQL function', () => {
  let testDb: TestDatabase | null = null;
  let manualDb: PGlite | null = null;

  afterEach(async () => {
    if (testDb) {
      await testDb.close();
      testDb = null;
    }
    if (manualDb) {
      if (!manualDb.closed) {
        await manualDb.close();
      }
      manualDb = null;
    }
  });

  it('applies all SQL migrations (001–004) onto a fresh Postgres database, drops legacy letters, and preserves RLS & role grants', async () => {
    testDb = await createTestDatabase();

    expect(testDb.appliedMigrations).toContain('001_create_letters.sql');
    expect(testDb.appliedMigrations).toContain('002_create_trees.sql');
    expect(testDb.appliedMigrations).toContain('003_create_wishes.sql');
    expect(testDb.appliedMigrations).toContain('004_drop_legacy_letters.sql');
    expect(testDb.appliedMigrations).toContain('005_grant_service_role.sql');

    // Legacy table public.letters and RPC public.get_letter_by_slug must no longer exist
    const legacyTableCheck = await testDb.db.query<{ exists: boolean }>(
      `
        select exists (
          select 1
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relname = 'letters'
        ) as exists
      `,
    );
    expect(legacyTableCheck.rows[0]?.exists).toBe(false);

    const legacyFnCheck = await testDb.db.query<{ exists: boolean }>(
      `
        select exists (
          select 1
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname = 'get_letter_by_slug'
        ) as exists
      `,
    );
    expect(legacyFnCheck.rows[0]?.exists).toBe(false);

    const rlsResult = await testDb.db.query<{ relname: string; relrowsecurity: boolean }>(
      `
        select c.relname, c.relrowsecurity
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('letters', 'api_rate_limits', 'trees', 'wishes')
        order by c.relname
      `,
    );

    expect(rlsResult.rows).toEqual([
      { relname: 'api_rate_limits', relrowsecurity: true },
      { relname: 'trees', relrowsecurity: true },
      { relname: 'wishes', relrowsecurity: true },
    ]);

    const treesPrivResult = await testDb.db.query<{
      anon_select: boolean;
      anon_insert: boolean;
      auth_select: boolean;
      auth_insert: boolean;
    }>(
      `
        select
          has_table_privilege('anon', 'public.trees', 'SELECT') as anon_select,
          has_table_privilege('anon', 'public.trees', 'INSERT') as anon_insert,
          has_table_privilege('authenticated', 'public.trees', 'SELECT') as auth_select,
          has_table_privilege('authenticated', 'public.trees', 'INSERT') as auth_insert
      `,
    );

    expect(treesPrivResult.rows[0]).toEqual({
      anon_select: false,
      anon_insert: false,
      auth_select: false,
      auth_insert: false,
    });

    const wishesPrivResult = await testDb.db.query<{
      anon_select: boolean;
      anon_insert: boolean;
      auth_select: boolean;
      auth_insert: boolean;
    }>(
      `
        select
          has_table_privilege('anon', 'public.wishes', 'SELECT') as anon_select,
          has_table_privilege('anon', 'public.wishes', 'INSERT') as anon_insert,
          has_table_privilege('authenticated', 'public.wishes', 'SELECT') as auth_select,
          has_table_privilege('authenticated', 'public.wishes', 'INSERT') as auth_insert
      `,
    );

    expect(wishesPrivResult.rows[0]).toEqual({
      anon_select: false,
      anon_insert: false,
      auth_select: false,
      auth_insert: false,
    });

    const privResult = await testDb.db.query<{
      rate_service_exec: boolean;
      rate_anon_exec: boolean;
      wish_service_exec: boolean;
      wish_anon_exec: boolean;
      wish_auth_exec: boolean;
    }>(
      `
        select
          has_function_privilege('service_role', 'public.check_and_increment_rate_limit(text, integer, integer)', 'EXECUTE') as rate_service_exec,
          has_function_privilege('anon', 'public.check_and_increment_rate_limit(text, integer, integer)', 'EXECUTE') as rate_anon_exec,
          has_function_privilege('service_role', 'public.insert_wish(text, text, text, text, text, integer, integer, timestamptz)', 'EXECUTE') as wish_service_exec,
          has_function_privilege('anon', 'public.insert_wish(text, text, text, text, text, integer, integer, timestamptz)', 'EXECUTE') as wish_anon_exec,
          has_function_privilege('authenticated', 'public.insert_wish(text, text, text, text, text, integer, integer, timestamptz)', 'EXECUTE') as wish_auth_exec
      `,
    );

    expect(privResult.rows[0]).toEqual({
      rate_service_exec: true,
      rate_anon_exec: false,
      wish_service_exec: true,
      wish_anon_exec: false,
      wish_auth_exec: false,
    });
  });

  it('005_grant_service_role.sql grants service_role the table privileges the API needs, without widening anon/authenticated', async () => {
    testDb = await createTestDatabase();

    const result = await testDb.db.query<Record<string, boolean>>(
      `
        select
          has_table_privilege('service_role', 'public.trees', 'SELECT') as trees_select,
          has_table_privilege('service_role', 'public.trees', 'INSERT') as trees_insert,
          has_table_privilege('service_role', 'public.wishes', 'SELECT') as wishes_select,
          has_table_privilege('service_role', 'public.wishes', 'UPDATE') as wishes_update,
          has_table_privilege('anon', 'public.trees', 'SELECT') as anon_trees_select,
          has_table_privilege('authenticated', 'public.wishes', 'SELECT') as auth_wishes_select
      `,
    );

    expect(result.rows[0]).toEqual({
      trees_select: true,
      trees_insert: true,
      wishes_select: true,
      wishes_update: true,
      anon_trees_select: false,
      auth_wishes_select: false,
    });
  });

  it('004_drop_legacy_letters.sql clears existing legacy letters & stale rate-limit rows while keeping rate limiting functional', async () => {
    manualDb = new PGlite();
    await manualDb.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
    `);

    for (const filename of [
      '001_create_letters.sql',
      '002_create_trees.sql',
      '003_create_wishes.sql',
    ]) {
      const sql = await fs.readFile(path.join(DEFAULT_MIGRATIONS_DIR, filename), 'utf8');
      await manualDb.exec(sql);
    }

    // Seed legacy letter row and legacy rate-limit rows prior to migration 004
    await manualDb.query(
      `
        insert into public.letters (slug, sender, recipient, body, template)
        values ($1, $2, $3, $4, $5)
      `,
      ['legacySlug_00001', 'Bảo Khang', 'Minh Anh', 'Thư cũ sẽ bị xóa.', 'velvet-red'],
    );
    await manualDb.query(
      'select public.check_and_increment_rate_limit($1, $2, $3)',
      ['c'.repeat(64), 1, 900],
    );
    const rateCountBefore = await manualDb.query<{ count: string }>(
      'select count(*)::text as count from public.api_rate_limits',
    );
    expect(rateCountBefore.rows[0]?.count).toBe('1');

    // Run 004_drop_legacy_letters.sql
    const dropSql = await fs.readFile(
      path.join(DEFAULT_MIGRATIONS_DIR, '004_drop_legacy_letters.sql'),
      'utf8',
    );
    await manualDb.exec(dropSql);

    // Old rate-limit rows are cleared, but table and function keep working
    const rateCountAfter = await manualDb.query<{ count: string }>(
      'select count(*)::text as count from public.api_rate_limits',
    );
    expect(rateCountAfter.rows[0]?.count).toBe('0');

    const freshRateCheck = await manualDb.query<{ allowed: boolean }>(
      'select public.check_and_increment_rate_limit($1, $2, $3) as allowed',
      ['c'.repeat(64), 1, 900],
    );
    expect(freshRateCheck.rows[0]?.allowed).toBe(true);

    // Querying dropped public.letters or get_letter_by_slug fails
    await expect(manualDb.query('select * from public.letters')).rejects.toThrow();
    await expect(
      manualDb.query('select * from public.get_letter_by_slug($1)', ['legacySlug_00001']),
    ).rejects.toThrow();
  });

  it('check_and_increment_rate_limit allows exactly N calls in a window and blocks subsequent calls', async () => {
    testDb = await createTestDatabase();

    const keyHashA = 'a'.repeat(64);
    const keyHashB = 'b'.repeat(64);
    const limit = 3;
    const windowSeconds = 900;

    const callRateLimit = async (keyHash: string): Promise<boolean> => {
      const res = await testDb!.db.query<{ allowed: boolean }>(
        'select public.check_and_increment_rate_limit($1, $2, $3) as allowed',
        [keyHash, limit, windowSeconds],
      );
      return Boolean(res.rows[0]?.allowed);
    };

    expect(await callRateLimit(keyHashA)).toBe(true);
    expect(await callRateLimit(keyHashA)).toBe(true);
    expect(await callRateLimit(keyHashA)).toBe(true);
    expect(await callRateLimit(keyHashA)).toBe(false);
    expect(await callRateLimit(keyHashA)).toBe(false);

    // Different key hashes have independent buckets
    expect(await callRateLimit(keyHashB)).toBe(true);

    // Key hashes shorter than 16 characters are rejected immediately
    expect(await callRateLimit('too-short')).toBe(false);
  });

  it('returns 404 with Cache-Control: no-store for removed /api/letters endpoints', async () => {
    testDb = await createTestDatabase();
    const app = createApiApp({
      getStore: () => createPgStore(testDb!.db),
      clock: createSystemClock(() => Date.parse('2026-12-20T12:00:00.000Z')),
      env: {},
    });

    for (const req of [
      makeApiRequest('POST', '/api/letters'),
      makeApiRequest('GET', '/api/letters'),
      makeApiRequest('GET', '/api/letters/sample-velvet-01'),
    ]) {
      const res = await app.handleRequest(req);
      expect(res?.status).toBe(404);
      expect(res?.headers?.['Cache-Control']).toBe('no-store');
    }
  });

  it('insert_wish atomically allocates slots 0..13, enforces capacity & optional device limit, and rejects 5001-char bodies', async () => {
    testDb = await createTestDatabase();

    const missingRes = await testDb.db.query<{ status: string }>(
      `select status from public.insert_wish('missingSlug_1234', 'An', 'Chúc vui!', 'kraft', '', 14, null)`,
    );
    expect(missingRes.rows[0]?.status).toBe('not_found');

    await testDb.db.query(
      `
        insert into public.trees (slug, owner_name, greeting, unlock_date, owner_timezone, unlock_at, owner_secret_hash)
        values ($1, $2, $3, $4::date, $5, $6::timestamptz, $7)
      `,
      [
        'wishSqlSlug_0001',
        'Duy',
        'Viết lời chúc nhé',
        '2026-12-25',
        'Asia/Ho_Chi_Minh',
        '2026-12-24T17:00:00.000Z',
        'a'.repeat(64),
      ],
    );

    // 5000 Unicode chars with Vietnamese + astral emoji passes SQL char_length check
    const body5000 = `${'ữ🎄'.repeat(2500)}`;
    const first = await testDb.db.query<{
      status: string;
      slot: number;
      guest_name: string | null;
      template: string;
    }>(
      `
        select status, slot, guest_name, template
        from public.insert_wish($1, $2, $3, $4, $5, $6, $7)
      `,
      ['wishSqlSlug_0001', 'Minh Anh', body5000, 'velvet-red', 'dev-hash-a', 14, 2],
    );
    expect(first.rows[0]).toEqual({
      status: 'ok',
      slot: 0,
      guest_name: 'Minh Anh',
      template: 'velvet-red',
    });

    // Anonymous wish stores NULL in guest_name and gets slot 1
    const second = await testDb.db.query<{
      status: string;
      slot: number;
      guest_name: string | null;
    }>(
      `
        select status, slot, guest_name
        from public.insert_wish($1, $2, $3, $4, $5, $6, $7)
      `,
      ['wishSqlSlug_0001', null, 'Ẩn danh gửi yêu thương', 'snowfall', 'dev-hash-a', 14, 2],
    );
    expect(second.rows[0]).toEqual({
      status: 'ok',
      slot: 1,
      guest_name: null,
    });

    // Optional device_limit check rejects 3rd wish for same device when p_max_per_device = 2
    const deviceBlocked = await testDb.db.query<{ status: string }>(
      `select status from public.insert_wish($1, $2, $3, $4, $5, $6, $7)`,
      ['wishSqlSlug_0001', 'Lượt 3', 'Thử vượt giới hạn', 'kraft', 'dev-hash-a', 14, 2],
    );
    expect(deviceBlocked.rows[0]?.status).toBe('device_limit');

    // 5001 chars rejected by SQL check constraint
    await expect(
      testDb.db.query(
        `select status from public.insert_wish($1, $2, $3, $4, '', 14, null)`,
        ['wishSqlSlug_0001', 'Quá dài', `${body5000}ữ`, 'kraft'],
      ),
    ).rejects.toThrow();

    // Fill slots 2..13 and confirm 15th returns tree_full
    for (let slot = 2; slot < 14; slot += 1) {
      const res = await testDb.db.query<{ status: string; slot: number }>(
        `select status, slot from public.insert_wish($1, $2, $3, $4, '', 14, null)`,
        ['wishSqlSlug_0001', `Khách ${slot}`, `Lời chúc ${slot}`, 'ivory-gold'],
      );
      expect(res.rows[0]).toEqual({ status: 'ok', slot });
    }

    const fullRes = await testDb.db.query<{ status: string }>(
      `select status from public.insert_wish($1, $2, $3, $4, '', 14, null)`,
      ['wishSqlSlug_0001', 'Khách 15', 'Tràn cây', 'parchment'],
    );
    expect(fullRes.rows[0]?.status).toBe('tree_full');
  });
});
