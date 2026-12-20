import { afterEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../helpers/testDb';

describe('Postgres migrations and rate-limit SQL function', () => {
  let testDb: TestDatabase | null = null;

  afterEach(async () => {
    if (testDb) {
      await testDb.close();
      testDb = null;
    }
  });

  it('applies all SQL migrations verbatim onto a fresh Postgres database with RLS and role grants', async () => {
    testDb = await createTestDatabase();

    expect(testDb.appliedMigrations).toContain('001_create_letters.sql');
    expect(testDb.appliedMigrations).toContain('002_create_trees.sql');
    expect(testDb.appliedMigrations).toContain('003_create_wishes.sql');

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
      { relname: 'letters', relrowsecurity: true },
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

  it('isolates database state across runs and enforces letters table constraints', async () => {
    testDb = await createTestDatabase();

    const countBefore = await testDb.db.query<{ count: string }>(
      'select count(*)::text as count from public.api_rate_limits',
    );
    expect(countBefore.rows[0]?.count).toBe('0');

    await testDb.db.query(
      `
        insert into public.letters (slug, sender, recipient, body, template)
        values ($1, $2, $3, $4, $5)
      `,
      ['testSlug_1234567', 'Bảo Khang', 'Minh Anh', 'Chúc Giáng sinh an lành!', 'velvet-red'],
    );

    const fetched = await testDb.db.query<{
      slug: string;
      sender: string;
      recipient: string;
      body: string;
      template: string;
    }>('select slug, sender, recipient, body, template from public.get_letter_by_slug($1)', [
      'testSlug_1234567',
    ]);

    expect(fetched.rows).toEqual([
      {
        slug: 'testSlug_1234567',
        sender: 'Bảo Khang',
        recipient: 'Minh Anh',
        body: 'Chúc Giáng sinh an lành!',
        template: 'velvet-red',
      },
    ]);

    await expect(
      testDb.db.query(
        `
          insert into public.letters (slug, sender, recipient, body, template)
          values ($1, $2, $3, $4, $5)
        `,
        ['testSlug_invalid1', 'An', 'Bình', 'Chúc vui!', 'invalid-template'],
      ),
    ).rejects.toThrow();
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
