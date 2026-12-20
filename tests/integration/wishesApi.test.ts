import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import treeWishesHandler from '../../api/trees/[slug]/wishes';
import {
  countUnicodeChars,
  TREE_LIMITS,
  type CreateTreeResponse,
  type CreateWishResponse,
  type GetTreeResponse,
} from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { handleVercelApiRequest } from '../../server/adapters/vercel';
import { createSystemClock } from '../../server/clock';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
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

async function createTreeForTest(
  baseUrl: string,
  ownerName: string,
  ip: string,
): Promise<{ tree: CreateTreeResponse['tree']; ownerCookie: string }> {
  const res = await fetch(`${baseUrl}/api/trees`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: JSON.stringify({
      ownerName,
      greeting: 'Chúc Giáng sinh vui vẻ!',
      unlockDate: '2026-12-25',
      timeZone: 'Asia/Ho_Chi_Minh',
    }),
  });
  expect(res.status).toBe(201);
  const data = (await res.json()) as CreateTreeResponse;
  const ownerCookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  return { tree: data.tree, ownerCookie };
}

describe.each(TARGET_FACTORIES)('HTTP API /api/trees/:slug/wishes — $name', ({ create }) => {
  let target: ApiTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('stores named & anonymous wishes (NULL guest_name), assigns fixed ascending slots, and NEVER returns wish body in any response', async () => {
    const { tree, ownerCookie } = await createTreeForTest(
      target.baseUrl,
      'Bảo Khang',
      '198.51.100.11',
    );

    const secretBody1 = 'SENTINEL_SECRET_BODY_ALPHA_ữ_ỡ_ặ_ẫ_9911';
    const secretBody2 = 'SENTINEL_SECRET_BODY_BETA_ẩn_danh_7722';
    const secretBody3 = 'SENTINEL_SECRET_BODY_GAMMA_slot2_5533';

    // 1. Named wish -> slot 0
    const res1 = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.21',
      },
      body: JSON.stringify({
        guestName: '  Minh Anh  ',
        anonymous: false,
        body: secretBody1,
        template: 'velvet-red',
      }),
    });
    expect(res1.status).toBe(201);
    expect(res1.headers.get('cache-control')).toBe('no-store');
    expect(res1.headers.get('x-content-type-options')).toBe('nosniff');

    const rawPost1 = await res1.text();
    expect(rawPost1).not.toContain(secretBody1);
    expect(rawPost1).not.toContain('deviceHash');
    expect(rawPost1).not.toContain('device_hash');

    const post1 = JSON.parse(rawPost1) as CreateWishResponse;
    expect(post1.wish.slot).toBe(0);
    expect(post1.wish.guestName).toBe('Minh Anh');
    expect(post1.wish.template).toBe('velvet-red');
    expect('body' in (post1.wish as unknown as Record<string, unknown>)).toBe(false);

    // 2. Anonymous wish (even if client sends a guestName alongside anonymous: true) -> slot 1, guestName === null
    const res2 = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.21',
      },
      body: JSON.stringify({
        guestName: 'Không Được Lưu Tên Này',
        anonymous: true,
        body: secretBody2,
        template: 'snowfall',
      }),
    });
    expect(res2.status).toBe(201);
    const rawPost2 = await res2.text();
    expect(rawPost2).not.toContain(secretBody2);
    expect(rawPost2).not.toContain('Không Được Lưu Tên Này');

    const post2 = JSON.parse(rawPost2) as CreateWishResponse;
    expect(post2.wish.slot).toBe(1);
    expect(post2.wish.guestName).toBeNull();
    expect(post2.wish.template).toBe('snowfall');

    // 3. Third wish -> slot 2, previous slots 0 and 1 stay immutable
    const res3 = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.21',
      },
      body: JSON.stringify({
        guestName: 'Hoàng Nam',
        body: secretBody3,
        template: 'forest-green',
      }),
    });
    expect(res3.status).toBe(201);
    const post3 = (await res3.json()) as CreateWishResponse;
    expect(post3.wish.slot).toBe(2);
    expect(post3.wish.guestName).toBe('Hoàng Nam');

    // Verify GET /api/trees/:slug for BOTH Guest and Owner never leaks wish body or device_hash
    for (const headers of [{} as Record<string, string>, { Cookie: ownerCookie }]) {
      const getRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}`, { headers });
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get('cache-control')).toBe('no-store');
      const rawGet = await getRes.text();
      expect(rawGet).not.toContain(secretBody1);
      expect(rawGet).not.toContain(secretBody2);
      expect(rawGet).not.toContain(secretBody3);
      expect(rawGet).not.toContain('Không Được Lưu Tên Này');
      expect(rawGet).not.toContain('deviceHash');
      expect(rawGet).not.toContain('device_hash');

      const getData = JSON.parse(rawGet) as GetTreeResponse;
      expect(getData.wishes).toEqual([
        post1.wish,
        post2.wish,
        post3.wish,
      ]);
      for (const w of getData.wishes) {
        expect('body' in (w as unknown as Record<string, unknown>)).toBe(false);
        expect('read' in (w as unknown as Record<string, unknown>)).toBe(false);
      }
    }

    // Verify directly in Postgres (when accessible) that anonymous wish really stored NULL in guest_name
    if (target.dbHandle) {
      const rows = await target.dbHandle.db.query<{
        slot: number;
        guest_name: string | null;
        body: string;
      }>(
        `
          SELECT w.slot, w.guest_name, w.body
          FROM public.wishes w
          JOIN public.trees t ON t.id = w.tree_id
          WHERE t.slug = $1
          ORDER BY w.slot ASC
        `,
        [tree.slug],
      );
      expect(rows.rows).toEqual([
        { slot: 0, guest_name: 'Minh Anh', body: secretBody1 },
        { slot: 1, guest_name: null, body: secretBody2 },
        { slot: 2, guest_name: 'Hoàng Nam', body: secretBody3 },
      ]);
    }
  });

  it('accepts 5000-char Vietnamese+emoji wish, rejects 5001 chars with 400, and rejects >32KB payloads with 413', async () => {
    const { tree } = await createTreeForTest(target.baseUrl, 'Thu Hà', '198.51.100.12');

    const unit = 'Chúc Giáng sinh an lành ữ ỡ ặ ẫ 🎄🎉 ';
    const unitLen = countUnicodeChars(unit);
    const repeats = Math.floor(5000 / unitLen);
    const remainder = 5000 - repeats * unitLen;
    const body5000 = `${unit.repeat(repeats)}${'ữ'.repeat(remainder)}`;
    expect(countUnicodeChars(body5000)).toBe(5000);

    const okRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.22',
      },
      body: JSON.stringify({
        guestName: 'Ngọc Mai',
        body: body5000,
        template: 'parchment',
      }),
    });
    expect(okRes.status).toBe(201);
    const okRaw = await okRes.text();
    expect(okRaw).not.toContain('Chúc Giáng sinh an lành');

    const over5001Res = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.22',
      },
      body: JSON.stringify({
        guestName: 'Ngọc Mai',
        body: `${body5000}🎄`,
        template: 'parchment',
      }),
    });
    expect(over5001Res.status).toBe(400);
    const overBody = (await over5001Res.json()) as { error?: string };
    expect(overBody.error).toContain('5000');

    // Payload exceeding 32 KB is rejected with 413
    const hugeRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.22',
      },
      body: JSON.stringify({
        guestName: 'Ngọc Mai',
        body: 'a'.repeat(34 * 1024),
        template: 'kraft',
      }),
    });
    expect(hugeRes.status).toBe(413);
    expect(hugeRes.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects the 15th wish on a full tree with 409 tree_full while keeping slots 0..13 intact', async () => {
    const { tree } = await createTreeForTest(target.baseUrl, 'Quốc Bảo', '198.51.100.13');

    for (let slot = 0; slot < TREE_LIMITS.capacity; slot += 1) {
      const res = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.23',
        },
        body: JSON.stringify({
          guestName: `Bạn số ${slot + 1}`,
          body: `Lời chúc thứ ${slot + 1}`,
          template: 'ivory-gold',
        }),
      });
      expect(res.status).toBe(201);
      const data = (await res.json()) as CreateWishResponse;
      expect(data.wish.slot).toBe(slot);
    }

    const overflowRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.23',
      },
      body: JSON.stringify({
        guestName: 'Bạn số 15',
        body: 'Chỗ thứ 15 phải bị từ chối!',
        template: 'kraft',
      }),
    });
    expect(overflowRes.status).toBe(409);
    expect(overflowRes.headers.get('cache-control')).toBe('no-store');
    const overflowData = (await overflowRes.json()) as { code?: string; error?: string };
    expect(overflowData.code).toBe('tree_full');
    expect(overflowData.error).toBe(
      'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.',
    );

    const getRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}`);
    const getData = (await getRes.json()) as GetTreeResponse;
    expect(getData.wishes).toHaveLength(14);
    expect(getData.wishes.map((w) => w.slot)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
  });

  it('rejects bad slugs (400), unknown trees (404), invalid payloads (400), and wrong methods (405)', async () => {
    const { tree } = await createTreeForTest(target.baseUrl, 'Hải Đăng', '198.51.100.14');

    const badSlugRes = await fetch(`${target.baseUrl}/api/trees/abc/wishes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.24' },
      body: JSON.stringify({ guestName: 'An', body: 'Hi', template: 'kraft' }),
    });
    expect(badSlugRes.status).toBe(400);

    const missingTreeRes = await fetch(
      `${target.baseUrl}/api/trees/khong-ton-tai-999/wishes`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.24' },
        body: JSON.stringify({ guestName: 'An', body: 'Hi', template: 'kraft' }),
      },
    );
    expect(missingTreeRes.status).toBe(404);

    const missingNameRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.24' },
      body: JSON.stringify({ guestName: '   ', anonymous: false, body: 'Chúc vui', template: 'kraft' }),
    });
    expect(missingNameRes.status).toBe(400);
    expect(((await missingNameRes.json()) as { error?: string }).error).toBe(
      'Nhập tên hoặc chọn ẩn danh nhé.',
    );

    const emptyBodyRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.24' },
      body: JSON.stringify({ guestName: 'An', body: '  ', template: 'kraft' }),
    });
    expect(emptyBodyRes.status).toBe(400);
    expect(((await emptyBodyRes.json()) as { error?: string }).error).toBe(
      'Viết đôi dòng lời chúc trước đã.',
    );

    const wrongMethodRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
      method: 'GET',
    });
    expect(wrongMethodRes.status).toBe(405);
    expect(wrongMethodRes.headers.get('allow')).toBe('POST');
    expect(wrongMethodRes.headers.get('cache-control')).toBe('no-store');
  });

  it('enforces 30 wishes / 15 minutes rate limit per IP while allowing another IP', async () => {
    const treeA = (await createTreeForTest(target.baseUrl, 'Rate A', '198.51.100.15')).tree;
    const treeB = (await createTreeForTest(target.baseUrl, 'Rate B', '198.51.100.15')).tree;
    const treeC = (await createTreeForTest(target.baseUrl, 'Rate C', '198.51.100.15')).tree;
    const slugs = [treeA.slug, treeB.slug, treeC.slug];

    const exhaustedIp = '198.51.100.240';
    const freshIp = '198.51.100.241';

    for (let i = 0; i < 30; i += 1) {
      const slug = slugs[Math.floor(i / 10)];
      const res = await fetch(`${target.baseUrl}/api/trees/${slug}/wishes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': exhaustedIp,
        },
        body: JSON.stringify({
          guestName: `Khách ${i + 1}`,
          body: `Lời chúc ${i + 1}`,
          template: 'kraft',
        }),
      });
      expect(res.status).toBe(201);
    }

    const blockedRes = await fetch(`${target.baseUrl}/api/trees/${treeC.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': exhaustedIp,
      },
      body: JSON.stringify({
        guestName: 'Khách 31',
        body: 'Vượt rate limit',
        template: 'kraft',
      }),
    });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBe('900');
    expect(blockedRes.headers.get('cache-control')).toBe('no-store');
    expect(((await blockedRes.json()) as { code?: string }).code).toBe('rate_limited');

    const freshRes = await fetch(`${target.baseUrl}/api/trees/${treeC.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': freshIp,
      },
      body: JSON.stringify({
        guestName: 'IP mới',
        body: 'Vẫn gửi bình thường',
        template: 'snowfall',
      }),
    });
    expect(freshRes.status).toBe(201);
  });
});

describe('Vercel api/trees/[slug]/wishes serverless entrypoint', () => {
  it('returns 503 when Supabase env vars are missing and 201 through handleVercelApiRequest', async () => {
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

    const dbHandle = await createPgliteStore({ dataDir: 'memory' });
    try {
      const missingRes = createMockRes();
      const missingReq = Object.assign(new EventEmitter(), {
        method: 'POST',
        url: '/api/trees/validSlug_123456/wishes',
        headers: {},
        query: { slug: 'validSlug_123456' },
        socket: { remoteAddress: '203.0.113.60' },
        readableEnded: true,
        body: { guestName: 'An', body: 'Chúc Giáng sinh!', template: 'kraft' },
      }) as unknown as VercelRequest;
      await treeWishesHandler(missingReq, missingRes.res);
      expect(missingRes.getStatus()).toBe(503);
      expect(missingRes.headers['cache-control']).toBe('no-store');

      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => Date.parse(FIXED_NOW_ISO)),
        env: {},
      });

      const createTreeRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'POST',
          url: '/api/trees',
          headers: {},
          query: {},
          socket: { remoteAddress: '203.0.113.60' },
          readableEnded: true,
          body: {
            ownerName: 'Duy',
            unlockDate: '2026-12-25',
            timeZone: 'Asia/Ho_Chi_Minh',
          },
        }) as unknown as VercelRequest,
        createTreeRes.res,
        { routePath: '/api/trees', app },
      );
      expect(createTreeRes.getStatus()).toBe(201);
      const createdTree = createTreeRes.getBody() as CreateTreeResponse;

      const postWishRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'POST',
          url: `/api/trees/${createdTree.tree.slug}/wishes`,
          headers: {},
          query: { slug: createdTree.tree.slug },
          socket: { remoteAddress: '203.0.113.60' },
          readableEnded: true,
          body: {
            guestName: null,
            anonymous: true,
            body: 'Lời chúc bí mật qua Vercel adapter',
            template: 'velvet-red',
          },
        }) as unknown as VercelRequest,
        postWishRes.res,
        {
          routePath: `/api/trees/${encodeURIComponent(createdTree.tree.slug)}/wishes`,
          app,
        },
      );
      expect(postWishRes.getStatus()).toBe(201);
      expect(postWishRes.headers['cache-control']).toBe('no-store');
      const wishBody = postWishRes.getBody() as CreateWishResponse;
      expect(wishBody.wish.slot).toBe(0);
      expect(wishBody.wish.guestName).toBeNull();
      expect('body' in (wishBody.wish as unknown as Record<string, unknown>)).toBe(false);
    } finally {
      await dbHandle.close();
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
    }
  });
});
