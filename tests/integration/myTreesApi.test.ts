import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import myTreesHandler from '../../api/me/trees';
import type { CreateTreeResponse, GetMyTreesResponse } from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { handleVercelApiRequest } from '../../server/adapters/vercel';
import { createSystemClock } from '../../server/clock';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import { OWNER_COOKIE_NAME } from '../../server/ownerCookies';
import { sha256Hex } from '../../server/security';
import { startDevServer } from '../helpers/devServer';

interface ApiTarget {
  baseUrl: string;
  dbHandle?: PgliteStoreHandle;
  advanceClock: (ms: number) => Promise<void>;
  close: () => Promise<void>;
}

const INITIAL_NOW_ISO = '2026-12-20T05:00:00.000Z';

const TARGET_FACTORIES: Array<{ name: string; create: () => Promise<ApiTarget> }> = [
  {
    name: 'Vite dev server (persisted local PGlite store)',
    create: async () => {
      const server = await startDevServer({
        env: {
          ENABLE_TEST_CLOCK: '1',
        },
      });
      const pinRes = await fetch(`${server.baseUrl}/api/__test/clock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetIso: INITIAL_NOW_ISO }),
      });
      if (!pinRes.ok) {
        await server.close();
        throw new Error(`Failed to pin test clock on dev server: ${pinRes.status}`);
      }

      return {
        baseUrl: server.baseUrl,
        advanceClock: async (ms: number) => {
          const res = await fetch(`${server.baseUrl}/api/__test/clock`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ advanceMs: ms }),
          });
          if (!res.ok) {
            throw new Error(`Failed to advance dev server clock: ${res.status}`);
          }
        },
        close: () => server.close(),
      };
    },
  },
  {
    name: 'Shared API core directly over fresh Postgres (PGlite migrations)',
    create: async () => {
      const dbHandle = await createPgliteStore({ dataDir: 'memory' });
      let currentTimeMs = Date.parse(INITIAL_NOW_ISO);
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
        throw new Error('Could not bind direct Postgres API HTTP server');
      }

      return {
        baseUrl: `http://127.0.0.1:${address.port}`,
        dbHandle,
        advanceClock: async (ms: number) => {
          currentTimeMs += ms;
        },
        close: async () => {
          await new Promise<void>((resolve) => server.close(() => resolve()));
          await dbHandle.close();
        },
      };
    },
  },
];

describe.each(TARGET_FACTORIES)('HTTP API GET /api/me/trees — $name', ({ create }) => {
  let target: ApiTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('returns an empty list with Cache-Control: no-store and Vary: Cookie when no owner cookie is sent', async () => {
    const res = await fetch(`${target.baseUrl}/api/me/trees`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('vary')).toContain('Cookie');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const body = (await res.json()) as GetMyTreesResponse;
    expect(body).toEqual({ trees: [] });
  });

  it('returns exactly the 2 Trees owned by the cookie (newest first) without ever leaking ownerSecret or ownerSecretHash', async () => {
    // Create Tree 1
    const res1 = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.120',
      },
      body: JSON.stringify({
        ownerName: 'Bảo Khang',
        greeting: 'Viết cho mình nhé!',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(res1.status).toBe(201);
    const created1 = (await res1.json()) as CreateTreeResponse;
    const cookie1 = (res1.headers.get('set-cookie') ?? '').split(';')[0];
    expect(cookie1).toContain(`${OWNER_COOKIE_NAME}=`);

    await target.advanceClock(60_000);

    // Create Tree 2 carrying Tree 1's cookie -> cookie now contains both trees
    const res2 = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.120',
        Cookie: cookie1,
      },
      body: JSON.stringify({
        ownerName: 'Minh Anh',
        greeting: 'Chúc mừng năm mới!',
        unlockDate: '2027-01-01',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(res2.status).toBe(201);
    const created2 = (await res2.json()) as CreateTreeResponse;
    const cookieBoth = (res2.headers.get('set-cookie') ?? '').split(';')[0];

    await target.advanceClock(60_000);

    // Create Tree 3 on a DIFFERENT device (no cookie) -> must NOT appear for Device 1
    const res3 = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.121',
      },
      body: JSON.stringify({
        ownerName: 'Người Khác',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(res3.status).toBe(201);
    const created3 = (await res3.json()) as CreateTreeResponse;

    const myTreesRes = await fetch(`${target.baseUrl}/api/me/trees`, {
      headers: { Cookie: cookieBoth },
    });
    expect(myTreesRes.status).toBe(200);
    expect(myTreesRes.headers.get('cache-control')).toBe('no-store');
    expect(myTreesRes.headers.get('vary')).toContain('Cookie');
    expect(myTreesRes.headers.get('x-content-type-options')).toBe('nosniff');

    const rawText = await myTreesRes.text();
    expect(rawText).not.toContain(created1.ownerSecret);
    expect(rawText).not.toContain(created2.ownerSecret);
    expect(rawText).not.toContain(created3.tree.slug);
    expect(rawText).not.toContain('ownerSecret');
    expect(rawText).not.toContain('owner_secret');

    const payload = JSON.parse(rawText) as GetMyTreesResponse & {
      trees: Array<Record<string, unknown>>;
    };
    expect(payload.trees).toEqual([created2.tree, created1.tree]);
    for (const item of payload.trees) {
      expect('ownerSecret' in item).toBe(false);
      expect('ownerSecretHash' in item).toBe(false);
      expect('owner_secret_hash' in item).toBe(false);
      expect('id' in item).toBe(false);
    }
  });

  it('strictly excludes forged/wrong secrets, unknown slugs, and malformed cookies, and rejects non-GET methods with 405', async () => {
    // Create Tree A and Tree B independently
    const resA = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.130',
      },
      body: JSON.stringify({
        ownerName: 'Tree A',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(resA.status).toBe(201);
    const createdA = (await resA.json()) as CreateTreeResponse;

    const resB = await fetch(`${target.baseUrl}/api/trees`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.131',
      },
      body: JSON.stringify({
        ownerName: 'Tree B',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      }),
    });
    expect(resB.status).toBe(201);
    const createdB = (await resB.json()) as CreateTreeResponse;

    const wrongSecret = 'ForgedSecret_0123456789ABCDEF';
    const mixedCookie = `${OWNER_COOKIE_NAME}=${createdB.tree.slug}.${wrongSecret}~missingSlug_1234.${wrongSecret}~${createdA.tree.slug}.${createdA.ownerSecret}`;

    const mixedRes = await fetch(`${target.baseUrl}/api/me/trees`, {
      headers: { Cookie: mixedCookie },
    });
    expect(mixedRes.status).toBe(200);
    expect(mixedRes.headers.get('cache-control')).toBe('no-store');
    expect(mixedRes.headers.get('vary')).toContain('Cookie');

    const mixedText = await mixedRes.text();
    expect(mixedText).not.toContain(createdA.ownerSecret);
    expect(mixedText).not.toContain(createdB.ownerSecret);
    expect(mixedText).not.toContain(sha256Hex(createdA.ownerSecret));
    expect(mixedText).not.toContain(sha256Hex(createdB.ownerSecret));

    const mixedBody = JSON.parse(mixedText) as GetMyTreesResponse;
    expect(mixedBody.trees).toEqual([createdA.tree]);

    // Cookie with ONLY a forged secret -> empty list
    const forgedOnlyRes = await fetch(`${target.baseUrl}/api/me/trees`, {
      headers: { Cookie: `${OWNER_COOKIE_NAME}=${createdB.tree.slug}.${wrongSecret}` },
    });
    expect(forgedOnlyRes.status).toBe(200);
    expect(forgedOnlyRes.headers.get('cache-control')).toBe('no-store');
    expect((await forgedOnlyRes.json()) as GetMyTreesResponse).toEqual({ trees: [] });

    // Malformed cookie -> empty list
    const malformedRes = await fetch(`${target.baseUrl}/api/me/trees`, {
      headers: { Cookie: `${OWNER_COOKIE_NAME}=not-a-valid-entry!!!` },
    });
    expect(malformedRes.status).toBe(200);
    expect(malformedRes.headers.get('cache-control')).toBe('no-store');
    expect((await malformedRes.json()) as GetMyTreesResponse).toEqual({ trees: [] });

    // Non-GET method -> 405 Method Not Allowed with Allow: GET
    const postRes = await fetch(`${target.baseUrl}/api/me/trees`, { method: 'POST' });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get('allow')).toBe('GET');
    expect(postRes.headers.get('cache-control')).toBe('no-store');
  });
});

describe('Vercel api/me/trees serverless entrypoint', () => {
  it('handles no-cookie, missing Supabase env (503), and valid multi-tree owner cookie through handleVercelApiRequest', async () => {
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
      return {
        res,
        getStatus: () => statusCode,
        headers,
        getRawBody: () => bodyText,
        getBody: () => JSON.parse(bodyText),
      };
    };

    const createMockReq = (init: {
      method: string;
      url: string;
      headers?: Record<string, string>;
      body?: unknown;
    }) =>
      Object.assign(new EventEmitter(), {
        method: init.method,
        url: init.url,
        headers: init.headers ?? {},
        query: {},
        socket: { remoteAddress: '203.0.113.60' },
        readableEnded: true,
        body: init.body,
      }) as unknown as VercelRequest;

    const dbHandle = await createPgliteStore({ dataDir: 'memory' });
    try {
      // 1. Direct Vercel entrypoint with NO cookie -> 200 { trees: [] } without even touching Supabase
      const noCookieRes = createMockRes();
      await myTreesHandler(
        createMockReq({ method: 'GET', url: '/api/me/trees' }),
        noCookieRes.res,
      );
      expect(noCookieRes.getStatus()).toBe(200);
      expect(noCookieRes.headers['cache-control']).toBe('no-store');
      expect(String(noCookieRes.headers['vary'] ?? '')).toContain('Cookie');
      expect(noCookieRes.getBody()).toEqual({ trees: [] });

      // 2. Direct Vercel entrypoint WITH owner cookie when Supabase env vars missing -> 503
      const missingEnvRes = createMockRes();
      await myTreesHandler(
        createMockReq({
          method: 'GET',
          url: '/api/me/trees',
          headers: {
            cookie: `${OWNER_COOKIE_NAME}=treeSlug_1234567.ValidShapeSecret_0123456789AB`,
          },
        }),
        missingEnvRes.res,
      );
      expect(missingEnvRes.getStatus()).toBe(503);
      expect(missingEnvRes.headers['cache-control']).toBe('no-store');

      // 3. Through handleVercelApiRequest with shared API core & PGlite store
      let nowMs = Date.parse(INITIAL_NOW_ISO);
      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => nowMs),
        env: {},
      });

      const createRes1 = createMockRes();
      await handleVercelApiRequest(
        createMockReq({
          method: 'POST',
          url: '/api/trees',
          body: {
            ownerName: 'Lan',
            unlockDate: '2026-12-25',
            timeZone: 'Asia/Ho_Chi_Minh',
          },
        }),
        createRes1.res,
        { routePath: '/api/trees', app },
      );
      expect(createRes1.getStatus()).toBe(201);
      const tree1 = createRes1.getBody() as CreateTreeResponse;
      const cookie1 = String(
        Array.isArray(createRes1.headers['set-cookie'])
          ? createRes1.headers['set-cookie'][0]
          : createRes1.headers['set-cookie'],
      ).split(';')[0];

      nowMs += 30_000;
      const createRes2 = createMockRes();
      await handleVercelApiRequest(
        createMockReq({
          method: 'POST',
          url: '/api/trees',
          headers: { cookie: cookie1 },
          body: {
            ownerName: 'Hùng',
            unlockDate: '2027-01-01',
            timeZone: 'Asia/Ho_Chi_Minh',
          },
        }),
        createRes2.res,
        { routePath: '/api/trees', app },
      );
      expect(createRes2.getStatus()).toBe(201);
      const tree2 = createRes2.getBody() as CreateTreeResponse;
      const cookieBoth = String(
        Array.isArray(createRes2.headers['set-cookie'])
          ? createRes2.headers['set-cookie'][0]
          : createRes2.headers['set-cookie'],
      ).split(';')[0];

      const listRes = createMockRes();
      await handleVercelApiRequest(
        createMockReq({
          method: 'GET',
          url: '/api/me/trees',
          headers: { cookie: cookieBoth },
        }),
        listRes.res,
        { routePath: '/api/me/trees', app },
      );
      expect(listRes.getStatus()).toBe(200);
      expect(listRes.headers['cache-control']).toBe('no-store');
      expect(String(listRes.headers['vary'] ?? '')).toContain('Cookie');
      expect(listRes.getRawBody()).not.toContain(tree1.ownerSecret);
      expect(listRes.getRawBody()).not.toContain(tree2.ownerSecret);
      expect(listRes.getBody()).toEqual({ trees: [tree2.tree, tree1.tree] });
    } finally {
      await dbHandle.close();
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
    }
  });
});
