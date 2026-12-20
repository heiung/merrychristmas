import { EventEmitter } from 'node:events';
import http from 'node:http';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import readWishHandler from '../../api/trees/[slug]/wishes/[id]';
import type {
  CreateTreeResponse,
  CreateWishResponse,
  GetTreeResponse,
  ReadWishResponse,
} from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { handleVercelApiRequest } from '../../server/adapters/vercel';
import { createSystemClock } from '../../server/clock';
import { COOKIE_MAX_AGE_400_DAYS } from '../../server/cookies';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import { OWNER_COOKIE_NAME } from '../../server/ownerCookies';
import { startDevServer } from '../helpers/devServer';

interface ClockControllableTarget {
  baseUrl: string;
  setServerTime: (iso: string) => Promise<void>;
  dbHandle?: PgliteStoreHandle;
  close: () => Promise<void>;
}

const BEFORE_UNLOCK_ISO = '2026-12-20T05:00:00.000Z';
const JUST_BEFORE_UNLOCK_ISO = '2026-12-24T16:59:59.000Z';
const AT_UNLOCK_ISO = '2026-12-24T17:00:00.000Z';
const AFTER_UNLOCK_LATER_ISO = '2026-12-25T03:00:00.000Z';

const TARGET_FACTORIES: Array<{
  name: string;
  create: () => Promise<ClockControllableTarget>;
}> = [
  {
    name: 'Vite dev server (persisted local PGlite store)',
    create: async () => {
      const server = await startDevServer({
        env: {
          ENABLE_TEST_CLOCK: '1',
        },
      });
      const setServerTime = async (iso: string) => {
        const res = await fetch(`${server.baseUrl}/api/__test/clock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetIso: iso }),
        });
        if (!res.ok) {
          throw new Error(`Failed to shift dev server clock to ${iso}: ${res.status}`);
        }
      };

      await setServerTime(BEFORE_UNLOCK_ISO);
      return {
        baseUrl: server.baseUrl,
        setServerTime,
        close: () => server.close(),
      };
    },
  },
  {
    name: 'Shared API core directly over fresh Postgres (PGlite migrations)',
    create: async () => {
      const dbHandle = await createPgliteStore({ dataDir: 'memory' });
      let currentTimeMs = Date.parse(BEFORE_UNLOCK_ISO);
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
        setServerTime: async (iso: string) => {
          currentTimeMs = Date.parse(iso);
        },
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
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({
      ownerName,
      greeting: 'Gửi lời chúc Giáng sinh nhé!',
      unlockDate: '2026-12-25',
      timeZone: 'Asia/Ho_Chi_Minh',
    }),
  });
  expect(res.status).toBe(201);
  const data = (await res.json()) as CreateTreeResponse;
  const ownerCookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  expect(ownerCookie).toContain(`${OWNER_COOKIE_NAME}=`);
  return { tree: data.tree, ownerCookie };
}

async function submitWishForTest(
  baseUrl: string,
  slug: string,
  payload: { guestName: string | null; anonymous?: boolean; body: string; template: string },
  ip: string,
): Promise<{ wish: CreateWishResponse['wish']; guestCookie: string }> {
  const res = await fetch(`${baseUrl}/api/trees/${slug}/wishes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: JSON.stringify(payload),
  });
  expect(res.status).toBe(201);
  const data = (await res.json()) as CreateWishResponse;
  const guestCookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  return { wish: data.wish, guestCookie };
}

describe.each(TARGET_FACTORIES)('HTTP API /api/trees/:slug/wishes/:id — $name', ({ create }) => {
  let target: ClockControllableTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('enforces Owner + Unlock time lock, persists read_at on first read, sets no-store, exposes read state strictly to Owner after unlock, and allows Guests to submit after unlock', async () => {
    await target.setServerTime(BEFORE_UNLOCK_ISO);

    const { tree: treeA, ownerCookie: ownerACookie } = await createTreeForTest(
      target.baseUrl,
      'Bảo Khang',
      '198.51.100.61',
    );
    const { tree: treeB, ownerCookie: ownerBCookie } = await createTreeForTest(
      target.baseUrl,
      'Minh Thư',
      '198.51.100.62',
    );

    const secretBody1 = 'SENTINEL_READ_WISH_1_Giáng_sinh_an_lành_ữ_ỡ_ặ_ẫ_🎄';
    const secretBody2 = 'SENTINEL_READ_WISH_2_bí_mật_ẩn_danh_🎁';
    const secretBodyB = 'SENTINEL_TREE_B_WISH_KHÔNG_ĐƯỢC_RÒ_RỈ';

    const { wish: wish1, guestCookie: submittingGuestCookie } = await submitWishForTest(
      target.baseUrl,
      treeA.slug,
      {
        guestName: 'Minh Anh',
        anonymous: false,
        body: secretBody1,
        template: 'velvet-red',
      },
      '198.51.100.71',
    );
    const { wish: wish2 } = await submitWishForTest(
      target.baseUrl,
      treeA.slug,
      {
        guestName: null,
        anonymous: true,
        body: secretBody2,
        template: 'snowfall',
      },
      '198.51.100.72',
    );
    const { wish: wishOnTreeB } = await submitWishForTest(
      target.baseUrl,
      treeB.slug,
      {
        guestName: 'Hoàng Nam',
        anonymous: false,
        body: secretBodyB,
        template: 'kraft',
      },
      '198.51.100.73',
    );

    // --- PHASE 1: BEFORE UNLOCK TIME ---
    await target.setServerTime(JUST_BEFORE_UNLOCK_ISO);

    // 1a. Owner requesting wish content before unlock -> 403 { code: 'locked' }, no body, no-store
    const lockedOwnerRes = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wish1.id}`,
      {
        headers: { Cookie: ownerACookie },
      },
    );
    expect(lockedOwnerRes.status).toBe(403);
    expect(lockedOwnerRes.headers.get('cache-control')).toBe('no-store');
    expect(lockedOwnerRes.headers.get('vary')).toBe('Cookie');
    const lockedOwnerRaw = await lockedOwnerRes.text();
    expect(lockedOwnerRaw).not.toContain(secretBody1);
    const lockedOwnerBody = JSON.parse(lockedOwnerRaw) as { code?: string; error?: string };
    expect(lockedOwnerBody.code).toBe('locked');
    expect(lockedOwnerBody.error).toBeTruthy();

    // 1b. Guest (including the submitting guest) before unlock -> 403 { code: 'not_owner' }, no body
    const lockedGuestRes = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wish1.id}`,
      {
        headers: submittingGuestCookie ? { Cookie: submittingGuestCookie } : undefined,
      },
    );
    expect(lockedGuestRes.status).toBe(403);
    expect(lockedGuestRes.headers.get('cache-control')).toBe('no-store');
    const lockedGuestRaw = await lockedGuestRes.text();
    expect(lockedGuestRaw).not.toContain(secretBody1);
    expect((JSON.parse(lockedGuestRaw) as { code?: string }).code).toBe('not_owner');

    // 1c. GET /api/trees/:slug before unlock omits `read` for BOTH Owner and Guest, and never exposes body
    for (const headers of [{ Cookie: ownerACookie }, {} as Record<string, string>]) {
      const treeRes = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, { headers });
      expect(treeRes.status).toBe(200);
      const rawTree = await treeRes.text();
      expect(rawTree).not.toContain(secretBody1);
      expect(rawTree).not.toContain(secretBody2);
      const treeData = JSON.parse(rawTree) as GetTreeResponse;
      expect(treeData.unlocked).toBe(false);
      for (const w of treeData.wishes) {
        expect('read' in (w as unknown as Record<string, unknown>)).toBe(false);
        expect('body' in (w as unknown as Record<string, unknown>)).toBe(false);
      }
    }

    // --- PHASE 2: AT / AFTER UNLOCK TIME ---
    await target.setServerTime(AT_UNLOCK_ISO);

    // 2a. GET /api/trees/:slug after unlock:
    // - Owner sees `read: false` on both wishes (the earlier locked attempt did NOT mark read!)
    const ownerUnlockedTreeRes = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, {
      headers: { Cookie: ownerACookie },
    });
    expect(ownerUnlockedTreeRes.status).toBe(200);
    expect(ownerUnlockedTreeRes.headers.get('cache-control')).toBe('no-store');
    expect(ownerUnlockedTreeRes.headers.get('vary')).toBe('Cookie');
    const ownerUnlockedRaw = await ownerUnlockedTreeRes.text();
    expect(ownerUnlockedRaw).not.toContain(secretBody1);
    expect(ownerUnlockedRaw).not.toContain(secretBody2);
    const ownerUnlockedData = JSON.parse(ownerUnlockedRaw) as GetTreeResponse;
    expect(ownerUnlockedData.viewer).toBe('owner');
    expect(ownerUnlockedData.unlocked).toBe(true);
    expect(ownerUnlockedData.wishes).toEqual([
      { ...wish1, read: false },
      { ...wish2, read: false },
    ]);

    // - Guest NEVER sees `read` property even after unlock (and never sees body)
    const guestUnlockedTreeRes = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`);
    expect(guestUnlockedTreeRes.status).toBe(200);
    const guestUnlockedRaw = await guestUnlockedTreeRes.text();
    expect(guestUnlockedRaw).not.toContain(secretBody1);
    expect(guestUnlockedRaw).not.toContain(secretBody2);
    const guestUnlockedData = JSON.parse(guestUnlockedRaw) as GetTreeResponse;
    expect(guestUnlockedData.viewer).toBe('guest');
    expect(guestUnlockedData.unlocked).toBe(true);
    for (const w of guestUnlockedData.wishes) {
      expect('read' in (w as unknown as Record<string, unknown>)).toBe(false);
      expect('body' in (w as unknown as Record<string, unknown>)).toBe(false);
    }

    // 2b. Guest (even the Guest who submitted wish1!) after unlock -> ALWAYS 403 { code: 'not_owner' }, NO body
    const guestReadAfterRes = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wish1.id}`,
      {
        headers: submittingGuestCookie ? { Cookie: submittingGuestCookie } : undefined,
      },
    );
    expect(guestReadAfterRes.status).toBe(403);
    expect(guestReadAfterRes.headers.get('cache-control')).toBe('no-store');
    expect(guestReadAfterRes.headers.get('vary')).toBe('Cookie');
    const guestReadAfterRaw = await guestReadAfterRes.text();
    expect(guestReadAfterRaw).not.toContain(secretBody1);
    expect((JSON.parse(guestReadAfterRaw) as { code?: string }).code).toBe('not_owner');

    // 2c. Owner of Tree B trying to read Tree A's wish -> 403 { code: 'not_owner' }, NO body
    const wrongOwnerRes = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wish1.id}`,
      {
        headers: { Cookie: ownerBCookie },
      },
    );
    expect(wrongOwnerRes.status).toBe(403);
    expect(wrongOwnerRes.headers.get('cache-control')).toBe('no-store');
    const wrongOwnerRaw = await wrongOwnerRes.text();
    expect(wrongOwnerRaw).not.toContain(secretBody1);
    expect((JSON.parse(wrongOwnerRaw) as { code?: string }).code).toBe('not_owner');

    // 2d. Owner of Tree A requesting a wish ID that belongs to Tree B -> 404 { code: 'not_found' }, NO body
    const crossTreeWishRes = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wishOnTreeB.id}`,
      {
        headers: { Cookie: ownerACookie },
      },
    );
    expect(crossTreeWishRes.status).toBe(404);
    expect(crossTreeWishRes.headers.get('cache-control')).toBe('no-store');
    const crossTreeRaw = await crossTreeWishRes.text();
    expect(crossTreeRaw).not.toContain(secretBodyB);
    expect((JSON.parse(crossTreeRaw) as { code?: string }).code).toBe('not_found');

    // 2e. Owner of Tree A reads wish1 -> 200 with exact body, anti-cache headers, cookie refresh, marks read
    const readWish1Res = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wish1.id}`,
      {
        headers: {
          Cookie: ownerACookie,
          'X-Forwarded-Proto': 'https',
        },
      },
    );
    expect(readWish1Res.status).toBe(200);
    expect(readWish1Res.headers.get('cache-control')).toBe('no-store');
    expect(readWish1Res.headers.get('vary')).toBe('Cookie');
    expect(readWish1Res.headers.get('x-content-type-options')).toBe('nosniff');

    const refreshedCookie = readWish1Res.headers.get('set-cookie') ?? '';
    expect(refreshedCookie).toContain(`${OWNER_COOKIE_NAME}=`);
    expect(refreshedCookie).toContain('HttpOnly');
    expect(refreshedCookie).toContain('Secure');
    expect(refreshedCookie).toContain('SameSite=Lax');
    expect(refreshedCookie).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);

    const readWish1Raw = await readWish1Res.text();
    expect(readWish1Raw).not.toContain('deviceHash');
    expect(readWish1Raw).not.toContain('device_hash');
    const readWish1Body = JSON.parse(readWish1Raw) as ReadWishResponse;
    expect(readWish1Body.wish).toMatchObject({
      id: wish1.id,
      slot: 0,
      guestName: 'Minh Anh',
      body: secretBody1,
      template: 'velvet-red',
      createdAt: wish1.createdAt,
    });
    expect(Number.isNaN(Date.parse(readWish1Body.wish.readAt))).toBe(false);
    const firstReadAt = readWish1Body.wish.readAt;

    // 2f. Subsequent GET /api/trees/:slug for Owner reflects wish1 read: true, wish2 read: false
    const afterFirstReadTreeRes = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, {
      headers: { Cookie: ownerACookie },
    });
    expect(afterFirstReadTreeRes.status).toBe(200);
    const afterFirstReadData = (await afterFirstReadTreeRes.json()) as GetTreeResponse;
    expect(afterFirstReadData.wishes).toEqual([
      { ...wish1, read: true },
      { ...wish2, read: false },
    ]);

    // 2g. Re-reading wish1 hours later preserves the original readAt timestamp
    await target.setServerTime(AFTER_UNLOCK_LATER_ISO);
    const rereadRes = await fetch(
      `${target.baseUrl}/api/trees/${treeA.slug}/wishes/${wish1.id}`,
      {
        headers: { Cookie: ownerACookie },
      },
    );
    expect(rereadRes.status).toBe(200);
    const rereadBody = (await rereadRes.json()) as ReadWishResponse;
    expect(rereadBody.wish.readAt).toBe(firstReadAt);
    expect(rereadBody.wish.body).toBe(secretBody1);

    // 2h. Guest can STILL submit a new wish after unlockAt, and Owner sees it as unread (read: false)
    const { wish: postUnlockWish } = await submitWishForTest(
      target.baseUrl,
      treeA.slug,
      {
        guestName: 'Khách Gửi Muộn',
        anonymous: false,
        body: 'Chúc mừng Giáng sinh dù hơi muộn một chút! 🎅',
        template: 'forest-green',
      },
      '198.51.100.74',
    );
    expect(postUnlockWish.slot).toBe(2);

    const treeAfterLateWishRes = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, {
      headers: { Cookie: ownerACookie },
    });
    expect(treeAfterLateWishRes.status).toBe(200);
    const treeAfterLateWish = (await treeAfterLateWishRes.json()) as GetTreeResponse;
    expect(treeAfterLateWish.wishes).toEqual([
      { ...wish1, read: true },
      { ...wish2, read: false },
      { ...postUnlockWish, read: false },
    ]);
  });

  it('rejects bad slugs (400), malformed UUIDs (400, never 500), unknown trees (404), unknown wishes (404), and non-GET methods (405)', async () => {
    await target.setServerTime(BEFORE_UNLOCK_ISO);
    const { tree, ownerCookie } = await createTreeForTest(
      target.baseUrl,
      'Hải Đăng',
      '198.51.100.65',
    );
    await target.setServerTime(AT_UNLOCK_ISO);

    const badSlugRes = await fetch(
      `${target.baseUrl}/api/trees/abc/wishes/11111111-2222-3333-4444-555555555555`,
      { headers: { Cookie: ownerCookie } },
    );
    expect(badSlugRes.status).toBe(400);
    expect(badSlugRes.headers.get('cache-control')).toBe('no-store');

    const badUuidRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes/not-a-uuid`, {
      headers: { Cookie: ownerCookie },
    });
    expect(badUuidRes.status).toBe(400);
    expect(badUuidRes.headers.get('cache-control')).toBe('no-store');

    const missingTreeRes = await fetch(
      `${target.baseUrl}/api/trees/khong-ton-tai-999/wishes/11111111-2222-3333-4444-555555555555`,
      { headers: { Cookie: ownerCookie } },
    );
    expect(missingTreeRes.status).toBe(404);
    expect(missingTreeRes.headers.get('cache-control')).toBe('no-store');

    const missingWishRes = await fetch(
      `${target.baseUrl}/api/trees/${tree.slug}/wishes/11111111-2222-3333-4444-555555555555`,
      { headers: { Cookie: ownerCookie } },
    );
    expect(missingWishRes.status).toBe(404);
    expect(missingWishRes.headers.get('cache-control')).toBe('no-store');

    const wrongMethodRes = await fetch(
      `${target.baseUrl}/api/trees/${tree.slug}/wishes/11111111-2222-3333-4444-555555555555`,
      { method: 'POST', headers: { Cookie: ownerCookie } },
    );
    expect(wrongMethodRes.status).toBe(405);
    expect(wrongMethodRes.headers.get('allow')).toBe('GET');
    expect(wrongMethodRes.headers.get('cache-control')).toBe('no-store');
  });
});

describe('Vercel api/trees/[slug]/wishes/[id] serverless entrypoint', () => {
  it('returns 503 when Supabase env vars are missing and enforces locked/not_owner/200 no-store through handleVercelApiRequest', async () => {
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
        getRaw: () => bodyText,
        getBody: () => JSON.parse(bodyText),
      };
    };

    const dbHandle = await createPgliteStore({ dataDir: 'memory' });
    let currentTimeMs = Date.parse(BEFORE_UNLOCK_ISO);

    try {
      const missingRes = createMockRes();
      const missingReq = Object.assign(new EventEmitter(), {
        method: 'GET',
        url: '/api/trees/validSlug_123456/wishes/11111111-2222-3333-4444-555555555555',
        headers: {},
        query: {
          slug: 'validSlug_123456',
          id: '11111111-2222-3333-4444-555555555555',
        },
        socket: { remoteAddress: '203.0.113.70' },
        readableEnded: true,
      }) as unknown as VercelRequest;
      await readWishHandler(missingReq, missingRes.res);
      expect(missingRes.getStatus()).toBe(503);
      expect(missingRes.headers['cache-control']).toBe('no-store');

      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => currentTimeMs),
        env: {},
      });

      // Create tree
      const createTreeRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'POST',
          url: '/api/trees',
          headers: { 'x-forwarded-proto': 'https' },
          query: {},
          socket: { remoteAddress: '203.0.113.70' },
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
      const setCookieRaw = createTreeRes.headers['set-cookie'];
      const ownerCookiePair = (Array.isArray(setCookieRaw) ? setCookieRaw[0] : setCookieRaw).split(
        ';',
      )[0];

      // Submit wish
      const secretBody = 'Lời chúc Vercel adapter bí mật 🎄';
      const postWishRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'POST',
          url: `/api/trees/${createdTree.tree.slug}/wishes`,
          headers: {},
          query: { slug: createdTree.tree.slug },
          socket: { remoteAddress: '203.0.113.70' },
          readableEnded: true,
          body: {
            guestName: 'Lan',
            anonymous: false,
            body: secretBody,
            template: 'ivory-gold',
          },
        }) as unknown as VercelRequest,
        postWishRes.res,
        {
          routePath: `/api/trees/${encodeURIComponent(createdTree.tree.slug)}/wishes`,
          app,
        },
      );
      expect(postWishRes.getStatus()).toBe(201);
      const createdWish = (postWishRes.getBody() as CreateWishResponse).wish;
      const wishRoutePath = `/api/trees/${encodeURIComponent(createdTree.tree.slug)}/wishes/${encodeURIComponent(createdWish.id)}`;

      // Before unlock: Owner gets 403 locked
      const lockedRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'GET',
          url: wishRoutePath,
          headers: { cookie: ownerCookiePair },
          query: { slug: createdTree.tree.slug, id: createdWish.id },
          socket: { remoteAddress: '203.0.113.70' },
          readableEnded: true,
        }) as unknown as VercelRequest,
        lockedRes.res,
        { routePath: wishRoutePath, app },
      );
      expect(lockedRes.getStatus()).toBe(403);
      expect(lockedRes.headers['cache-control']).toBe('no-store');
      expect(lockedRes.getRaw()).not.toContain(secretBody);
      expect((lockedRes.getBody() as { code?: string }).code).toBe('locked');

      // Shift clock past unlock
      currentTimeMs = Date.parse(AT_UNLOCK_ISO);

      // Guest after unlock -> 403 not_owner
      const guestRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'GET',
          url: wishRoutePath,
          headers: {},
          query: { slug: createdTree.tree.slug, id: createdWish.id },
          socket: { remoteAddress: '203.0.113.70' },
          readableEnded: true,
        }) as unknown as VercelRequest,
        guestRes.res,
        { routePath: wishRoutePath, app },
      );
      expect(guestRes.getStatus()).toBe(403);
      expect(guestRes.headers['cache-control']).toBe('no-store');
      expect(guestRes.getRaw()).not.toContain(secretBody);
      expect((guestRes.getBody() as { code?: string }).code).toBe('not_owner');

      // Owner after unlock -> 200 with body + no-store + Vary: Cookie
      const okRes = createMockRes();
      await handleVercelApiRequest(
        Object.assign(new EventEmitter(), {
          method: 'GET',
          url: wishRoutePath,
          headers: { cookie: ownerCookiePair, 'x-forwarded-proto': 'https' },
          query: { slug: createdTree.tree.slug, id: createdWish.id },
          socket: { remoteAddress: '203.0.113.70' },
          readableEnded: true,
        }) as unknown as VercelRequest,
        okRes.res,
        { routePath: wishRoutePath, app },
      );
      expect(okRes.getStatus()).toBe(200);
      expect(okRes.headers['cache-control']).toBe('no-store');
      expect(okRes.headers['vary']).toBe('Cookie');
      const readData = okRes.getBody() as ReadWishResponse;
      expect(readData.wish.body).toBe(secretBody);
      expect(readData.wish.guestName).toBe('Lan');
      expect(readData.wish.readAt).toBe(AT_UNLOCK_ISO);
    } finally {
      await dbHandle.close();
      if (origUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = origUrl;
      if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
    }
  });
});
