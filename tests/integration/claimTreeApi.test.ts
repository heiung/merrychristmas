import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import claimTreeHandler from '../../api/trees/[slug]/claim';
import type { CreateTreeResponse, GetTreeResponse } from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { handleVercelApiRequest } from '../../server/adapters/vercel';
import { createSystemClock } from '../../server/clock';
import { COOKIE_MAX_AGE_400_DAYS, parseCookies } from '../../server/cookies';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import { OWNER_COOKIE_NAME, parseOwnerCookie } from '../../server/ownerCookies';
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

async function createSampleTree(
  baseUrl: string,
  ownerName: string,
  ip: string,
): Promise<{ created: CreateTreeResponse; ownerCookiePair: string }> {
  const res = await fetch(`${baseUrl}/api/trees`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({
      ownerName,
      greeting: `Lời nhắn của ${ownerName}`,
      unlockDate: '2026-12-25',
      timeZone: 'Asia/Ho_Chi_Minh',
    }),
  });
  expect(res.status).toBe(201);
  const created = (await res.json()) as CreateTreeResponse;
  const ownerCookiePair = (res.headers.get('set-cookie') ?? '').split(';')[0];
  return { created, ownerCookiePair };
}

describe.each(TARGET_FACTORIES)('HTTP API POST /api/trees/:slug/claim — $name', ({ create }) => {
  let target: ApiTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('sets HttpOnly multi-tree owner cookie on valid secret (204 no-store) and grants viewer: owner on subsequent GET', async () => {
    const { created: tree1 } = await createSampleTree(target.baseUrl, 'Bảo Khang', '198.51.100.11');
    const { created: tree2, ownerCookiePair: tree2CookiePair } = await createSampleTree(
      target.baseUrl,
      'Minh Anh',
      '198.51.100.12',
    );

    // Before claiming, a device owning only tree2 is a Guest on tree1
    const beforeGet = await fetch(`${target.baseUrl}/api/trees/${tree1.tree.slug}`, {
      headers: { Cookie: tree2CookiePair },
    });
    expect(beforeGet.status).toBe(200);
    expect(((await beforeGet.json()) as GetTreeResponse).viewer).toBe('guest');

    // Claim tree1 with its valid ownerSecret while carrying tree2's owner cookie
    const claimRes = await fetch(`${target.baseUrl}/api/trees/${tree1.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: tree2CookiePair,
        'X-Forwarded-For': '198.51.100.13',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({ ownerSecret: tree1.ownerSecret }),
    });

    expect(claimRes.status).toBe(204);
    expect(await claimRes.text()).toBe('');
    expect(claimRes.headers.get('cache-control')).toBe('no-store');
    expect(claimRes.headers.get('x-content-type-options')).toBe('nosniff');

    const setCookie = claimRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${OWNER_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);

    const claimedCookiePair = setCookie.split(';')[0];
    const ownerMap = parseOwnerCookie(parseCookies(claimedCookiePair)[OWNER_COOKIE_NAME]);
    expect(ownerMap.get(tree1.tree.slug)).toBe(tree1.ownerSecret);
    expect(ownerMap.get(tree2.tree.slug)).toBe(tree2.ownerSecret);

    // Subsequent GET /api/trees/:slug with claimed cookie returns viewer: 'owner' for BOTH trees
    const afterGet1 = await fetch(`${target.baseUrl}/api/trees/${tree1.tree.slug}`, {
      headers: { Cookie: claimedCookiePair },
    });
    expect(afterGet1.status).toBe(200);
    expect(((await afterGet1.json()) as GetTreeResponse).viewer).toBe('owner');

    const afterGet2 = await fetch(`${target.baseUrl}/api/trees/${tree2.tree.slug}`, {
      headers: { Cookie: claimedCookiePair },
    });
    expect(afterGet2.status).toBe(200);
    expect(((await afterGet2.json()) as GetTreeResponse).viewer).toBe('owner');
  });

  it('rejects wrong secret and missing tree with generic 403 and sets NO cookie', async () => {
    const { created } = await createSampleTree(target.baseUrl, 'Thảo Vy', '198.51.100.21');

    // 1. Valid-length wrong secret
    const wrongLongRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.22',
      },
      body: JSON.stringify({ ownerSecret: 'WrongOwnerSecret_0123456789ABCDEF' }),
    });
    expect(wrongLongRes.status).toBe(403);
    expect(wrongLongRes.headers.get('cache-control')).toBe('no-store');
    expect(wrongLongRes.headers.get('set-cookie')).toBeNull();
    const wrongLongBody = (await wrongLongRes.json()) as { error?: string };
    expect(wrongLongBody.error).toBe('Link chủ cây không đúng');

    // 2. Short wrong secret (e.g. 21 chars like "sai-bi-mat-1234567890")
    const wrongShortRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.22',
      },
      body: JSON.stringify({ ownerSecret: 'sai-bi-mat-1234567890' }),
    });
    expect(wrongShortRes.status).toBe(403);
    expect(wrongShortRes.headers.get('set-cookie')).toBeNull();
    const wrongShortBody = (await wrongShortRes.json()) as { error?: string };
    expect(wrongShortBody.error).toBe('Link chủ cây không đúng');

    // 3. Missing tree with valid slug format -> identical generic 403 (does not leak existence)
    const missingTreeRes = await fetch(`${target.baseUrl}/api/trees/khong-ton-tai-123/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.22',
      },
      body: JSON.stringify({ ownerSecret: created.ownerSecret }),
    });
    expect(missingTreeRes.status).toBe(403);
    expect(missingTreeRes.headers.get('cache-control')).toBe('no-store');
    expect(missingTreeRes.headers.get('set-cookie')).toBeNull();
    const missingTreeBody = (await missingTreeRes.json()) as { error?: string };
    expect(missingTreeBody.error).toBe('Link chủ cây không đúng');
  });

  it('rejects malformed slugs, invalid request bodies, and non-POST methods without setting cookies', async () => {
    const { created } = await createSampleTree(target.baseUrl, 'Hải Đăng', '198.51.100.31');

    const getRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`);
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get('allow')).toBe('POST');
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(getRes.headers.get('set-cookie')).toBeNull();

    const badSlugRes = await fetch(`${target.baseUrl}/api/trees/abc/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.32',
      },
      body: JSON.stringify({ ownerSecret: created.ownerSecret }),
    });
    expect(badSlugRes.status).toBe(400);
    expect(badSlugRes.headers.get('set-cookie')).toBeNull();

    const nonStringSecretRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.32',
      },
      body: JSON.stringify({ ownerSecret: 123456 }),
    });
    expect(nonStringSecretRes.status).toBe(400);
    expect(nonStringSecretRes.headers.get('set-cookie')).toBeNull();

    const emptySecretRes = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.32',
      },
      body: JSON.stringify({ ownerSecret: '   ' }),
    });
    expect(emptySecretRes.status).toBe(400);
    expect(emptySecretRes.headers.get('set-cookie')).toBeNull();
  });

  it('blocks the 11th claim attempt within 15 minutes from the same IP with 429 while allowing another IP', async () => {
    const { created } = await createSampleTree(target.baseUrl, 'Gia Huy', '198.51.100.40');
    const exhaustedIp = '198.51.100.41';
    const freshIp = '198.51.100.42';

    for (let i = 0; i < 10; i += 1) {
      const attempt = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': exhaustedIp,
        },
        body: JSON.stringify({ ownerSecret: `wrong-attempt-${i}-0123456789` }),
      });
      expect(attempt.status).toBe(403);
      expect(attempt.headers.get('set-cookie')).toBeNull();
    }

    // 11th attempt from the same IP is blocked even with the valid secret
    const blocked = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': exhaustedIp,
      },
      body: JSON.stringify({ ownerSecret: created.ownerSecret }),
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('900');
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    expect(blocked.headers.get('set-cookie')).toBeNull();
    const blockedBody = (await blocked.json()) as { error?: string };
    expect(blockedBody.error).toContain('15 phút');

    // A different IP is unaffected and succeeds with 204
    const otherIp = await fetch(`${target.baseUrl}/api/trees/${created.tree.slug}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': freshIp,
      },
      body: JSON.stringify({ ownerSecret: created.ownerSecret }),
    });
    expect(otherIp.status).toBe(204);
    expect(otherIp.headers.get('set-cookie')).toContain(`${OWNER_COOKIE_NAME}=`);
  });
});

describe('Vercel api/trees/[slug]/claim serverless entrypoint', () => {
  it('returns 503 when Supabase env vars are missing and 204 + owner cookie through handleVercelApiRequest', async () => {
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
      return { res, getStatus: () => statusCode, headers, getBodyText: () => bodyText };
    };

    const dbHandle = await createPgliteStore({ dataDir: 'memory' });
    try {
      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => Date.parse(FIXED_NOW_ISO)),
        env: {},
      });

      // Create tree first via Vercel adapter
      const createRes = createMockRes();
      const createReq = Object.assign(new EventEmitter(), {
        method: 'POST',
        url: '/api/trees',
        headers: { 'x-forwarded-proto': 'https' },
        query: {},
        socket: { remoteAddress: '203.0.113.60' },
        readableEnded: true,
        body: {
          ownerName: 'Lan',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
      }) as unknown as VercelRequest;
      await handleVercelApiRequest(createReq, createRes.res, { routePath: '/api/trees', app });
      expect(createRes.getStatus()).toBe(201);
      const created = JSON.parse(createRes.getBodyText()) as CreateTreeResponse;

      // Missing Supabase env on api/trees/[slug]/claim -> 503 with Cache-Control: no-store
      const missingRes = createMockRes();
      const missingReq = Object.assign(new EventEmitter(), {
        method: 'POST',
        url: `/api/trees/${created.tree.slug}/claim`,
        headers: {},
        query: { slug: created.tree.slug },
        socket: { remoteAddress: '203.0.113.61' },
        readableEnded: true,
        body: { ownerSecret: created.ownerSecret },
      }) as unknown as VercelRequest;
      await claimTreeHandler(missingReq, missingRes.res);
      expect(missingRes.getStatus()).toBe(503);
      expect(missingRes.headers['cache-control']).toBe('no-store');

      // Valid claim through Vercel adapter -> 204 + HttpOnly Secure cookie
      const okRes = createMockRes();
      const okReq = Object.assign(new EventEmitter(), {
        method: 'POST',
        url: `/api/trees/${created.tree.slug}/claim`,
        headers: { 'x-forwarded-proto': 'https' },
        query: { slug: created.tree.slug },
        socket: { remoteAddress: '203.0.113.61' },
        readableEnded: true,
        body: { ownerSecret: created.ownerSecret },
      }) as unknown as VercelRequest;
      await handleVercelApiRequest(okReq, okRes.res, {
        routePath: `/api/trees/${encodeURIComponent(created.tree.slug)}/claim`,
        app,
      });
      expect(okRes.getStatus()).toBe(204);
      expect(okRes.getBodyText()).toBe('');
      expect(okRes.headers['cache-control']).toBe('no-store');
      const setCookie = okRes.headers['set-cookie'];
      const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      expect(cookieHeader).toContain(`${OWNER_COOKIE_NAME}=`);
      expect(cookieHeader).toContain('HttpOnly');
      expect(cookieHeader).toContain('Secure');
    } finally {
      await dbHandle.close();
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
    }
  });
});
