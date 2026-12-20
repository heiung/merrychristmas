import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import treesHandler from '../../api/trees';
import treeBySlugHandler from '../../api/trees/[slug]';
import {
  OWNER_SECRET_REGEX,
  TREE_LIMITS,
  TREE_SLUG_REGEX,
  type CreateTreeResponse,
  type GetTreeResponse,
} from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { handleVercelApiRequest } from '../../server/adapters/vercel';
import { createSystemClock } from '../../server/clock';
import { COOKIE_MAX_AGE_400_DAYS, parseCookies } from '../../server/cookies';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import { OWNER_COOKIE_NAME, parseOwnerCookie } from '../../server/ownerCookies';
import { sha256Hex } from '../../server/security';
import { startDevServer } from '../helpers/devServer';

interface ApiTarget {
  baseUrl: string;
  dbHandle?: PgliteStoreHandle;
  close: () => Promise<void>;
}

const FIXED_NOW_ISO = '2026-12-20T05:00:00.000Z';

const TARGET_FACTORIES: Array<{ name: string; create: () => Promise<ApiTarget> }> = [
  {
    name: 'Vite dev server (persisted local PGlite store)',
    create: async () => {
      const server = await startDevServer({
        env: {
          ENABLE_TEST_CLOCK: '1',
        },
      });
      // Pin dev server clock to 2026-12-20T05:00:00Z for deterministic date boundary checks
      const shiftRes = await fetch(`${server.baseUrl}/api/__test/clock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetIso: FIXED_NOW_ISO }),
      });
      if (!shiftRes.ok) {
        await server.close();
        throw new Error(`Failed to pin test clock on dev server: ${shiftRes.status}`);
      }
      return {
        baseUrl: server.baseUrl,
        close: () => server.close(),
      };
    },
  },
  {
    name: 'Shared API core directly over fresh Postgres (PGlite migrations)',
    create: async () => {
      const dbHandle = await createPgliteStore({ dataDir: 'memory' });
      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => Date.parse(FIXED_NOW_ISO)),
        env: {},
      });
      const handler = createNodeApiHandler(app);
      const server = http.createServer((req, res) => {
        void handler(req, res);
      });

      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve());
      });

      const address = server.address();
      if (!address || typeof address === 'string') {
        await dbHandle.close();
        throw new Error('Could not bind direct Postgres API HTTP server');
      }

      return {
        baseUrl: `http://127.0.0.1:${address.port}`,
        dbHandle,
        close: async () => {
          await new Promise<void>((resolve) => server.close(() => resolve()));
          await dbHandle.close();
        },
      };
    },
  },
];

describe.each(TARGET_FACTORIES)('HTTP API /api/trees — $name', ({ create }) => {
  let target: ApiTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('creates a valid Tree, computes unlockAt by timezone, returns ownerSecret once, and sets an HttpOnly owner cookie', async () => {
    const res = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.101',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({
        ownerName: '  Bảo Khang  ',
        greeting: 'Viết cho mình vài dòng nhé!',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });

    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const payload = (await res.json()) as CreateTreeResponse & {
      tree: Record<string, unknown>;
    };
    expect(TREE_SLUG_REGEX.test(payload.tree.slug)).toBe(true);
    expect(OWNER_SECRET_REGEX.test(payload.ownerSecret)).toBe(true);
    expect(payload.tree.ownerName).toBe('Bảo Khang');
    expect(payload.tree.greeting).toBe('Viết cho mình vài dòng nhé!');
    expect(payload.tree.unlockDate).toBe('2026-12-25');
    expect(payload.tree.ownerTimezone).toBe('Asia/Ho_Chi_Minh');
    expect(payload.tree.unlockAt).toBe('2026-12-24T17:00:00.000Z');
    expect(Number.isNaN(Date.parse(payload.tree.createdAt))).toBe(false);
    // Secret hash must never leak in API response
    expect('ownerSecretHash' in payload.tree).toBe(false);
    expect('owner_secret_hash' in payload.tree).toBe(false);

    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${OWNER_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);

    const parsedCookies = parseCookies(setCookie.split(';')[0]);
    const ownerMap = parseOwnerCookie(parsedCookies[OWNER_COOKIE_NAME]);
    expect(ownerMap.get(payload.tree.slug)).toBe(payload.ownerSecret);

    // Creating a second tree on the same device (with negative timezone) preserves BOTH trees in cookie
    const res2 = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.101',
        Cookie: setCookie.split(';')[0],
      },
      body: JSON.stringify({
        ownerName: 'Minh Anh',
        unlockDate: '2026-12-25',
        timeZone: 'America/New_York',
      }),
    });

    expect(res2.status).toBe(201);
    const payload2 = (await res2.json()) as CreateTreeResponse;
    expect(payload2.tree.greeting).toBe('');
    expect(payload2.tree.unlockAt).toBe('2026-12-25T05:00:00.000Z');

    const setCookie2 = res2.headers.get('set-cookie') ?? '';
    const parsedCookies2 = parseCookies(setCookie2.split(';')[0]);
    const ownerMap2 = parseOwnerCookie(parsedCookies2[OWNER_COOKIE_NAME]);
    expect(ownerMap2.get(payload.tree.slug)).toBe(payload.ownerSecret);
    expect(ownerMap2.get(payload2.tree.slug)).toBe(payload2.ownerSecret);

    // Verify directly against Postgres (when accessible) that ownerSecret is NEVER stored plaintext
    if (target.dbHandle) {
      const dbRow = await target.dbHandle.db.query<{
        slug: string;
        owner_secret_hash: string;
      }>('SELECT slug, owner_secret_hash FROM public.trees WHERE slug = $1', [
        payload.tree.slug,
      ]);

      expect(dbRow.rows).toHaveLength(1);
      expect(dbRow.rows[0].owner_secret_hash).toBe(sha256Hex(payload.ownerSecret));
      expect(dbRow.rows[0].owner_secret_hash).not.toBe(payload.ownerSecret);

      const plaintextScan = await target.dbHandle.db.query<{ count: string }>(
        `
          SELECT count(*)::text AS count
          FROM public.trees
          WHERE owner_name LIKE $1
             OR greeting LIKE $1
             OR owner_secret_hash LIKE $1
             OR slug LIKE $1
        `,
        [`%${payload.ownerSecret}%`],
      );
      expect(plaintextScan.rows[0]?.count).toBe('0');
    }
  });

  it('rejects invalid input (empty name, past/today/>1yr/bad date, invalid timezone, bad JSON) with 400 and Vietnamese messages', async () => {
    const cases: Array<{ body: unknown; expectedField: string; expectedSubstring: string }> = [
      {
        body: {
          ownerName: '   ',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'ownerName',
        expectedSubstring: 'tên',
      },
      {
        body: {
          ownerName: 'A'.repeat(61),
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'ownerName',
        expectedSubstring: '60',
      },
      {
        body: {
          ownerName: 'Duy',
          greeting: 'x'.repeat(301),
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'greeting',
        expectedSubstring: '300',
      },
      {
        body: {
          ownerName: 'Duy',
          unlockDate: '2026-12-20', // today in Asia/Ho_Chi_Minh
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'unlockDate',
        expectedSubstring: 'tương lai',
      },
      {
        body: {
          ownerName: 'Duy',
          unlockDate: '2026-12-19', // past
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'unlockDate',
        expectedSubstring: 'tương lai',
      },
      {
        body: {
          ownerName: 'Duy',
          unlockDate: '2027-12-21', // > 1 year
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'unlockDate',
        expectedSubstring: '1 năm',
      },
      {
        body: {
          ownerName: 'Duy',
          unlockDate: '2027-02-30', // invalid calendar date
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        expectedField: 'unlockDate',
        expectedSubstring: 'không hợp lệ',
      },
      {
        body: {
          ownerName: 'Duy',
          unlockDate: '2026-12-25',
          timeZone: 'Not/A_Zone',
        },
        expectedField: 'timeZone',
        expectedSubstring: 'Múi giờ',
      },
    ];

    for (const testCase of cases) {
      const res = await fetch(`${target.baseUrl}/api/trees`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.102',
        },
        body: JSON.stringify(testCase.body),
      });

      expect(res.status).toBe(400);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('set-cookie')).toBeNull();
      const payload = (await res.json()) as {
        error?: string;
        fieldErrors?: Record<string, string[]>;
      };
      expect(payload.error?.toLowerCase()).toContain(testCase.expectedSubstring.toLowerCase());
      expect(payload.fieldErrors?.[testCase.expectedField]?.length).toBeGreaterThan(0);
    }

    const malformedRes = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.102',
      },
      body: '{invalid-json',
    });
    expect(malformedRes.status).toBe(400);

    const getRes = await fetch(`${target.baseUrl}/api/trees`);
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get('allow')).toBe('POST');
    expect(getRes.headers.get('cache-control')).toBe('no-store');
  });

  it('blocks the 11th tree creation within 15 minutes from the same IP with 429 while allowing another IP', async () => {
    const ipExhausted = '198.51.100.210';
    const ipFresh = '198.51.100.211';

    for (let i = 0; i < 10; i += 1) {
      const res = await fetch(`${target.baseUrl}/api/trees`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': ipExhausted,
        },
        body: JSON.stringify({
          ownerName: `Chủ cây ${i + 1}`,
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        }),
      });
      expect(res.status).toBe(201);
    }

    const blocked = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': ipExhausted,
      },
      body: JSON.stringify({
        ownerName: 'Chủ cây 11',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('900');
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    expect(blocked.headers.get('set-cookie')).toBeNull();
    const blockedBody = (await blocked.json()) as { error?: string };
    expect(blockedBody.error).toContain('15 phút');

    const otherIpRes = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': ipFresh,
      },
      body: JSON.stringify({
        ownerName: 'IP khác',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(otherIpRes.status).toBe(201);
  });

  it('GET /api/trees/:slug identifies Owner vs Guest via owner cookie, refreshes owner cookie TTL, never caches, and never leaks secret hashes', async () => {
    const createRes = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.150',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({
        ownerName: 'Thảo Vy',
        greeting: 'Viết lời chúc cho mình nhé!',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as CreateTreeResponse;
    const ownerCookiePair = (createRes.headers.get('set-cookie') ?? '').split(';')[0];
    expect(ownerCookiePair).toContain(`${OWNER_COOKIE_NAME}=`);

    // 1. Owner request with valid owner cookie -> viewer: 'owner' + cookie refresh + Cache-Control: no-store
    const ownerRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}`, {
      headers: {
        Cookie: ownerCookiePair,
        'X-Forwarded-Proto': 'https',
      },
    });
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.headers.get('cache-control')).toBe('no-store');
    expect(ownerRes.headers.get('x-content-type-options')).toBe('nosniff');

    const refreshedCookie = ownerRes.headers.get('set-cookie') ?? '';
    expect(refreshedCookie).toContain(`${OWNER_COOKIE_NAME}=`);
    expect(refreshedCookie).toContain('HttpOnly');
    expect(refreshedCookie).toContain('Secure');
    expect(refreshedCookie).toContain('SameSite=Lax');
    expect(refreshedCookie).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);

    const ownerBody = (await ownerRes.json()) as GetTreeResponse & {
      tree: Record<string, unknown>;
    };
    expect(ownerBody.viewer).toBe('owner');
    expect(ownerBody.unlocked).toBe(false);
    expect(ownerBody.capacity).toBe(TREE_LIMITS.capacity);
    expect(ownerBody.wishes).toEqual([]);
    expect(ownerBody.unlockAt).toBe('2026-12-24T17:00:00.000Z');
    expect(ownerBody.tree).toEqual(created.tree);
    expect(Number.isNaN(Date.parse(ownerBody.serverNow))).toBe(false);
    expect(Math.abs(Date.parse(ownerBody.serverNow) - Date.parse(FIXED_NOW_ISO))).toBeLessThan(
      30_000,
    );
    expect('ownerSecretHash' in ownerBody.tree).toBe(false);
    expect('owner_secret_hash' in ownerBody.tree).toBe(false);
    expect('ownerSecret' in (ownerBody as unknown as Record<string, unknown>)).toBe(false);

    // 2. Guest request without cookie -> viewer: 'guest', no Set-Cookie, Cache-Control: no-store
    const guestRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}`);
    expect(guestRes.status).toBe(200);
    expect(guestRes.headers.get('cache-control')).toBe('no-store');
    expect(guestRes.headers.get('set-cookie')).toBeNull();

    const guestBody = (await guestRes.json()) as GetTreeResponse;
    expect(guestBody.viewer).toBe('guest');
    expect(guestBody.unlocked).toBe(false);
    expect(guestBody.capacity).toBe(TREE_LIMITS.capacity);
    expect(guestBody.wishes).toEqual([]);
    expect(guestBody.tree).toEqual(created.tree);
    expect(guestBody.unlockAt).toBe(created.tree.unlockAt);
    expect(Number.isNaN(Date.parse(guestBody.serverNow))).toBe(false);

    // 3. Request with wrong secret in owner cookie -> viewer: 'guest' and no Set-Cookie
    const wrongCookieRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}`, {
      headers: {
        Cookie: `${OWNER_COOKIE_NAME}=${created.tree.slug}.WrongSecret_0123456789ABCDEF`,
      },
    });
    expect(wrongCookieRes.status).toBe(200);
    expect(wrongCookieRes.headers.get('cache-control')).toBe('no-store');
    expect(wrongCookieRes.headers.get('set-cookie')).toBeNull();
    const wrongCookieBody = (await wrongCookieRes.json()) as GetTreeResponse;
    expect(wrongCookieBody.viewer).toBe('guest');
  });

  it('GET /api/trees/:slug returns 400 for malformed slugs, 404 for unknown slugs, and 405 for unsupported methods (all no-store)', async () => {
    const shortRes = await fetch(`${target.baseUrl}/api/trees/abc`);
    expect(shortRes.status).toBe(400);
    expect(shortRes.headers.get('cache-control')).toBe('no-store');
    const shortBody = (await shortRes.json()) as { error?: string };
    expect(shortBody.error).toContain('không hợp lệ');

    const badCharRes = await fetch(`${target.baseUrl}/api/trees/invalid!slug$1234`);
    expect(badCharRes.status).toBe(400);
    expect(badCharRes.headers.get('cache-control')).toBe('no-store');

    const missingRes = await fetch(`${target.baseUrl}/api/trees/khong-ton-tai-123`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get('cache-control')).toBe('no-store');
    const missingBody = (await missingRes.json()) as { error?: string };
    expect(missingBody.error).toContain('Không tìm thấy');

    const postRes = await fetch(`${target.baseUrl}/api/trees/khong-ton-tai-123`, {
      method: 'POST',
    });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get('allow')).toBe('GET');
    expect(postRes.headers.get('cache-control')).toBe('no-store');
  });
});

describe('GET /api/trees/:slug server-clock unlock boundary', () => {
  it('computes unlocked strictly from the server clock against tree.unlockAt', async () => {
    const dbHandle = await createPgliteStore({ dataDir: 'memory' });
    let currentTimeMs = Date.parse('2026-12-20T05:00:00.000Z');
    const app = createApiApp({
      getStore: () => dbHandle.store,
      clock: createSystemClock(() => currentTimeMs),
      env: {},
    });
    const handler = createNodeApiHandler(app);
    const server = http.createServer((req, res) => {
      void handler(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      await dbHandle.close();
      throw new Error('Could not bind server');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      const createRes = await fetch(`${baseUrl}/api/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerName: 'Duy',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as CreateTreeResponse;
      expect(created.tree.unlockAt).toBe('2026-12-24T17:00:00.000Z');

      // 1ms before unlockAt -> still locked
      currentTimeMs = Date.parse('2026-12-24T16:59:59.999Z');
      const beforeRes = await fetch(`${baseUrl}/api/trees/${created.tree.slug}`);
      const beforeBody = (await beforeRes.json()) as GetTreeResponse;
      expect(beforeBody.unlocked).toBe(false);
      expect(beforeBody.serverNow).toBe('2026-12-24T16:59:59.999Z');

      // Exact unlockAt instant -> unlocked!
      currentTimeMs = Date.parse('2026-12-24T17:00:00.000Z');
      const atRes = await fetch(`${baseUrl}/api/trees/${created.tree.slug}`);
      const atBody = (await atRes.json()) as GetTreeResponse;
      expect(atBody.unlocked).toBe(true);
      expect(atBody.serverNow).toBe('2026-12-24T17:00:00.000Z');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await dbHandle.close();
    }
  });
});

describe('Vercel api/trees serverless entrypoint', () => {
  it('returns 503 when Supabase env vars are missing and 201 + owner cookie through handleVercelApiRequest', async () => {
    const origUrl = process.env.SUPABASE_URL;
    const origKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const createMockRes = () => {
      const headers: Record<string, string | string[]> = {};
      let statusCode = 200;
      let bodyText = '';
      const res = {
        get statusCode() {
          return statusCode;
        },
        set statusCode(code: number) {
          statusCode = code;
        },
        setHeader(name: string, value: string | number | readonly string[]) {
          headers[name.toLowerCase()] = Array.isArray(value) ? [...value] : String(value);
          return res;
        },
        end(chunk?: string | Buffer) {
          if (chunk !== undefined) {
            bodyText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
          }
          return res;
        },
      } as unknown as VercelResponse;
      return { res, getStatus: () => statusCode, headers, getBody: () => JSON.parse(bodyText) };
    };

    const createMockReq = (body: unknown, headers: Record<string, string> = {}) =>
      Object.assign(new EventEmitter(), {
        method: 'POST',
        url: '/api/trees',
        headers,
        query: {},
        socket: { remoteAddress: '203.0.113.50' },
        readableEnded: true,
        body,
      }) as unknown as VercelRequest;

    const dbHandle = await createPgliteStore({ dataDir: 'memory' });
    try {
      const missingRes = createMockRes();
      await treesHandler(
        createMockReq({
          ownerName: 'Duy',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        }),
        missingRes.res,
      );
      expect(missingRes.getStatus()).toBe(503);
      expect(missingRes.headers['cache-control']).toBe('no-store');

      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => Date.parse(FIXED_NOW_ISO)),
        env: {},
      });
      const okRes = createMockRes();
      await handleVercelApiRequest(
        createMockReq(
          {
            ownerName: 'Duy',
            greeting: 'Chúc Giáng sinh!',
            unlockDate: '2026-12-25',
            timeZone: 'Asia/Ho_Chi_Minh',
          },
          { 'x-forwarded-proto': 'https' },
        ),
        okRes.res,
        { routePath: '/api/trees', app },
      );

      expect(okRes.getStatus()).toBe(201);
      expect(okRes.headers['cache-control']).toBe('no-store');
      const setCookie = okRes.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      expect(cookieHeader).toContain(`${OWNER_COOKIE_NAME}=`);
      expect(cookieHeader).toContain('HttpOnly');
      expect(cookieHeader).toContain('Secure');
      const body = okRes.getBody() as CreateTreeResponse;
      expect(body.tree.unlockAt).toBe('2026-12-24T17:00:00.000Z');
      expect(OWNER_SECRET_REGEX.test(body.ownerSecret)).toBe(true);

      // Missing Supabase env on api/trees/[slug] -> 503 with Cache-Control: no-store
      const missingGetRes = createMockRes();
      const missingGetReq = Object.assign(new EventEmitter(), {
        method: 'GET',
        url: `/api/trees/${body.tree.slug}`,
        headers: {},
        query: { slug: body.tree.slug },
        socket: { remoteAddress: '203.0.113.50' },
        readableEnded: true,
      }) as unknown as VercelRequest;
      await treeBySlugHandler(missingGetReq, missingGetRes.res);
      expect(missingGetRes.getStatus()).toBe(503);
      expect(missingGetRes.headers['cache-control']).toBe('no-store');

      // GET /api/trees/:slug through Vercel adapter with owner cookie -> 200 owner + no-store
      const ownerGetRes = createMockRes();
      const ownerGetReq = Object.assign(new EventEmitter(), {
        method: 'GET',
        url: `/api/trees/${body.tree.slug}`,
        headers: {
          cookie: String(cookieHeader).split(';')[0],
          'x-forwarded-proto': 'https',
        },
        query: { slug: body.tree.slug },
        socket: { remoteAddress: '203.0.113.50' },
        readableEnded: true,
      }) as unknown as VercelRequest;
      await handleVercelApiRequest(ownerGetReq, ownerGetRes.res, {
        routePath: `/api/trees/${encodeURIComponent(body.tree.slug)}`,
        app,
      });
      expect(ownerGetRes.getStatus()).toBe(200);
      expect(ownerGetRes.headers['cache-control']).toBe('no-store');
      const getBody = ownerGetRes.getBody() as GetTreeResponse;
      expect(getBody.viewer).toBe('owner');
      expect(getBody.tree.slug).toBe(body.tree.slug);
      expect(getBody.capacity).toBe(TREE_LIMITS.capacity);
    } finally {
      await dbHandle.close();
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
    }
  });
});
