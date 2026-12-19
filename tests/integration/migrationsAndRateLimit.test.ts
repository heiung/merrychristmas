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

    const rlsResult = await testDb.db.query<{ relname: string; relrowsecurity: boolean }>(
      `
        select c.relname, c.relrowsecurity
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('letters', 'api_rate_limits', 'trees')
        order by c.relname
      `,
    );

    expect(rlsResult.rows).toEqual([
      { relname: 'api_rate_limits', relrowsecurity: true },
      { relname: 'letters', relrowsecurity: true },
      { relname: 'trees', relrowsecurity: true },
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

    const privResult = await testDb.db.query<{ service_can_exec: boolean; anon_can_exec: boolean }>(
      `
        select
          has_function_privilege('service_role', 'public.check_and_increment_rate_limit(text, integer, integer)', 'EXECUTE') as service_can_exec,
          has_function_privilege('anon', 'public.check_and_increment_rate_limit(text, integer, integer)', 'EXECUTE') as anon_can_exec
      `,
    );

    expect(privResult.rows[0]).toEqual({
      service_can_exec: true,
      anon_can_exec: false,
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
});
