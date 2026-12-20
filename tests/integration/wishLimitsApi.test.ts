import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TREE_LIMITS,
  type CreateTreeResponse,
  type CreateWishResponse,
  type GetTreeResponse,
} from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { createSystemClock } from '../../server/clock';
import { COOKIE_MAX_AGE_400_DAYS, parseCookies } from '../../server/cookies';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import {
  DEVICE_COOKIE_NAME,
  DEVICE_TOKEN_REGEX,
  hashDeviceToken,
} from '../../server/deviceCookies';
import { startDevServer } from '../helpers/devServer';

interface ApiTarget {
  baseUrl: string;
  dbHandle?: PgliteStoreHandle;
  env: Record<string, string | undefined>;
  close: () => Promise<void>;
}

const FIXED_NOW_ISO = '2026-12-20T05:00:00.000Z';
const TEST_DEVICE_SALT = 'integration-test-device-salt';

const TARGET_FACTORIES: Array<{ name: string; create: () => Promise<ApiTarget> }> = [
  {
    name: 'Vite dev server (persisted local PGlite store)',
    create: async () => {
      const env = {
        ENABLE_TEST_CLOCK: '1',
        DEVICE_HASH_SALT: TEST_DEVICE_SALT,
      };
      const server = await startDevServer({ env });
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
        env,
        close: () => server.close(),
      };
    },
  },
  {
    name: 'Shared API core directly over fresh Postgres (PGlite migrations)',
    create: async () => {
      const env = {
        DEVICE_HASH_SALT: TEST_DEVICE_SALT,
      };
      const dbHandle = await createPgliteStore({ dataDir: 'memory' });
      const app = createApiApp({
        getStore: () => dbHandle.store,
        clock: createSystemClock(() => Date.parse(FIXED_NOW_ISO)),
        env,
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
        env,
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
): Promise<CreateTreeResponse['tree']> {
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
  return data.tree;
}

function extractDeviceCookie(res: Response): {
  header: string;
  cookiePair: string;
  token: string;
} {
  const header = res.headers.get('set-cookie') ?? '';
  const cookiePair = header.split(';')[0] ?? '';
  const parsed = parseCookies(cookiePair);
  const token = parsed[DEVICE_COOKIE_NAME] ?? '';
  return { header, cookiePair, token };
}

describe.each(TARGET_FACTORIES)('Wish limits & device cookie — $name', ({ create }) => {
  let target: ApiTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('enforces 2 wishes per device per Tree, allows the same device on another Tree, and NEVER leaks raw device token or hash', async () => {
    const treeA = await createTreeForTest(target.baseUrl, 'Chủ Cây A', '198.51.100.41');
    const treeB = await createTreeForTest(target.baseUrl, 'Chủ Cây B', '198.51.100.41');

    // Guest without device cookie sees guestWishesUsed: 0 and gets no Set-Cookie on GET
    const initialGet = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`);
    expect(initialGet.status).toBe(200);
    expect(initialGet.headers.get('set-cookie')).toBeNull();
    const initialData = (await initialGet.json()) as GetTreeResponse;
    expect(initialData.viewer).toBe('guest');
    expect(initialData.guestWishesUsed).toBe(0);

    // Malformed device cookie on GET is ignored safely -> guestWishesUsed: 0
    const badCookieGet = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, {
      headers: { Cookie: `${DEVICE_COOKIE_NAME}=invalid!short` },
    });
    expect(badCookieGet.status).toBe(200);
    const badCookieData = (await badCookieGet.json()) as GetTreeResponse;
    expect(badCookieData.guestWishesUsed).toBe(0);

    // 1st wish on Tree A (no cookie yet) -> mints HttpOnly SameSite=Lax Max-Age=400d cookie
    const res1 = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.51',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({
        guestName: 'Lan',
        body: 'Lời chúc thứ 1 cho cây A',
        template: 'velvet-red',
      }),
    });
    expect(res1.status).toBe(201);
    expect(res1.headers.get('cache-control')).toBe('no-store');

    const { header: setCookie1, cookiePair, token: deviceToken } = extractDeviceCookie(res1);
    expect(DEVICE_TOKEN_REGEX.test(deviceToken)).toBe(true);
    expect(setCookie1).toContain(`${DEVICE_COOKIE_NAME}=${deviceToken}`);
    expect(setCookie1).toContain('HttpOnly');
    expect(setCookie1).toContain('Secure');
    expect(setCookie1).toContain('SameSite=Lax');
    expect(setCookie1).toContain('Path=/');
    expect(setCookie1).toContain(`Max-Age=${COOKIE_MAX_AGE_400_DAYS}`);

    const expectedHash = hashDeviceToken(deviceToken, target.env);
    const rawPost1 = await res1.text();
    expect(rawPost1).not.toContain(deviceToken);
    expect(rawPost1).not.toContain(expectedHash);
    expect(rawPost1).not.toContain('deviceHash');
    expect(rawPost1).not.toContain('device_hash');
    expect(rawPost1).not.toContain('deviceToken');

    const post1 = JSON.parse(rawPost1) as CreateWishResponse;
    expect(post1.wish.slot).toBe(0);
    expect(post1.guestWishesUsed).toBe(1);

    // GET Tree A with device cookie reflects guestWishesUsed: 1 and never leaks token or hash
    const getAfter1 = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, {
      headers: { Cookie: cookiePair },
    });
    expect(getAfter1.status).toBe(200);
    const rawGetAfter1 = await getAfter1.text();
    expect(rawGetAfter1).not.toContain(deviceToken);
    expect(rawGetAfter1).not.toContain(expectedHash);
    expect(rawGetAfter1).not.toContain('deviceHash');
    expect(rawGetAfter1).not.toContain('device_hash');
    expect((JSON.parse(rawGetAfter1) as GetTreeResponse).guestWishesUsed).toBe(1);

    // 2nd wish on Tree A with same device cookie -> 201, guestWishesUsed: 2, keeps same token
    const res2 = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.51',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        guestName: null,
        anonymous: true,
        body: 'Lời chúc thứ 2 (ẩn danh) cho cây A',
        template: 'snowfall',
      }),
    });
    expect(res2.status).toBe(201);
    const { token: token2 } = extractDeviceCookie(res2);
    expect(token2).toBe(deviceToken);
    const rawPost2 = await res2.text();
    expect(rawPost2).not.toContain(deviceToken);
    expect(rawPost2).not.toContain(expectedHash);
    const post2 = JSON.parse(rawPost2) as CreateWishResponse;
    expect(post2.wish.slot).toBe(1);
    expect(post2.guestWishesUsed).toBe(2);

    // GET Tree A with same device cookie now reports guestWishesUsed: 2
    const getAfter2 = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}`, {
      headers: { Cookie: cookiePair },
    });
    expect(getAfter2.status).toBe(200);
    const rawGetAfter2 = await getAfter2.text();
    expect(rawGetAfter2).not.toContain(deviceToken);
    expect(rawGetAfter2).not.toContain(expectedHash);
    expect((JSON.parse(rawGetAfter2) as GetTreeResponse).guestWishesUsed).toBe(2);

    // 3rd wish on Tree A with same device cookie -> 409 device_limit with exact copy
    const res3 = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.51',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        guestName: 'Lan',
        body: 'Lời chúc thứ 3 phải bị từ chối!',
        template: 'kraft',
      }),
    });
    expect(res3.status).toBe(409);
    expect(res3.headers.get('cache-control')).toBe('no-store');
    const rawPost3 = await res3.text();
    expect(rawPost3).not.toContain(deviceToken);
    expect(rawPost3).not.toContain(expectedHash);
    expect(rawPost3).not.toContain('deviceHash');
    expect(rawPost3).not.toContain('device_hash');
    const post3 = JSON.parse(rawPost3) as { code?: string; error?: string };
    expect(post3.code).toBe('device_limit');
    expect(post3.error).toBe('Bạn đã gửi 2 lời chúc cho cây này rồi.');

    // Same device cookie on a DIFFERENT Tree (Tree B) -> guestWishesUsed: 0 and POST succeeds (201)
    const getTreeB = await fetch(`${target.baseUrl}/api/trees/${treeB.slug}`, {
      headers: { Cookie: cookiePair },
    });
    expect(getTreeB.status).toBe(200);
    expect(((await getTreeB.json()) as GetTreeResponse).guestWishesUsed).toBe(0);

    const resTreeB = await fetch(`${target.baseUrl}/api/trees/${treeB.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.51',
        Cookie: cookiePair,
      },
      body: JSON.stringify({
        guestName: 'Lan',
        body: 'Cùng thiết bị nhưng gửi cho cây B thì vẫn được!',
        template: 'forest-green',
      }),
    });
    expect(resTreeB.status).toBe(201);
    const rawTreeB = await resTreeB.text();
    expect(rawTreeB).not.toContain(deviceToken);
    expect(rawTreeB).not.toContain(expectedHash);
    const postTreeB = JSON.parse(rawTreeB) as CreateWishResponse;
    expect(postTreeB.wish.slot).toBe(0);
    expect(postTreeB.guestWishesUsed).toBe(1);

    // Different device (fresh cookie) can still submit to Tree A -> slot 2
    const otherDeviceRes = await fetch(`${target.baseUrl}/api/trees/${treeA.slug}/wishes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.51',
      },
      body: JSON.stringify({
        guestName: 'Người bạn khác',
        body: 'Thiết bị mới vẫn gửi được vào cây A!',
        template: 'ivory-gold',
      }),
    });
    expect(otherDeviceRes.status).toBe(201);
    const otherPost = (await otherDeviceRes.json()) as CreateWishResponse;
    expect(otherPost.wish.slot).toBe(2);
    expect(otherPost.guestWishesUsed).toBe(1);

    // Verify directly in Postgres (when accessible) that ONLY device_hash is stored, NEVER raw token
    if (target.dbHandle) {
      const storedRows = await target.dbHandle.db.query<{
        slot: number;
        device_hash: string;
      }>(
        `
          SELECT w.slot, w.device_hash
          FROM public.wishes w
          JOIN public.trees t ON t.id = w.tree_id
          WHERE t.slug = $1
          ORDER BY w.slot ASC
        `,
        [treeA.slug],
      );
      expect(storedRows.rows).toHaveLength(3);
      expect(storedRows.rows[0].device_hash).toBe(expectedHash);
      expect(storedRows.rows[1].device_hash).toBe(expectedHash);
      expect(storedRows.rows[2].device_hash).toMatch(/^[a-f0-9]{64}$/);
      expect(storedRows.rows[2].device_hash).not.toBe(expectedHash);

      const plaintextScan = await target.dbHandle.db.query<{ count: string }>(
        `
          SELECT count(*)::text AS count
          FROM public.wishes
          WHERE device_hash LIKE $1
             OR body LIKE $1
             OR coalesce(guest_name, '') LIKE $1
        `,
        [`%${deviceToken}%`],
      );
      expect(plaintextScan.rows[0]?.count).toBe('0');
    }
  });

  it('handles concurrent race on slot 14 atomically: exactly 1 succeeds (201), all others get 409 tree_full, zero duplicates', async () => {
    const tree = await createTreeForTest(target.baseUrl, 'Cây Đua Chỗ Cuối', '198.51.100.42');

    // Seed 13 wishes from distinct devices (each request has no cookie -> distinct minted device)
    for (let i = 0; i < TREE_LIMITS.capacity - 1; i += 1) {
      const seedRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.52',
        },
        body: JSON.stringify({
          guestName: `Bạn ${i + 1}`,
          body: `Lời chúc mở màn số ${i + 1}`,
          template: 'parchment',
        }),
      });
      expect(seedRes.status).toBe(201);
    }

    // Fire 6 simultaneous requests competing for slot 13 (the 14th & final slot)
    const contenders = Array.from({ length: 6 }, (_, idx) =>
      fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.52',
        },
        body: JSON.stringify({
          guestName: `Người đua #${idx + 1}`,
          body: `Tranh chỗ cuối số ${idx + 1}`,
          template: 'velvet-red',
        }),
      }).then(async (res) => ({
        status: res.status,
        cacheControl: res.headers.get('cache-control'),
        setCookie: res.headers.get('set-cookie') ?? '',
        raw: await res.text(),
      })),
    );

    const results = await Promise.all(contenders);
    const winners = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 409);

    expect(winners).toHaveLength(1);
    expect(rejected).toHaveLength(5);

    const winnerBody = JSON.parse(winners[0].raw) as CreateWishResponse;
    expect(winnerBody.wish.slot).toBe(13);
    expect(winnerBody.guestWishesUsed).toBe(1);

    for (const loss of rejected) {
      expect(loss.cacheControl).toBe('no-store');
      const lossBody = JSON.parse(loss.raw) as { code?: string; error?: string };
      expect(lossBody.code).toBe('tree_full');
      expect(lossBody.error).toBe(
        'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.',
      );
      expect(loss.setCookie).toContain(`${DEVICE_COOKIE_NAME}=`);
    }

    // Tree contains exactly 14 wishes occupying slots 0..13 with zero duplicates
    const getRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}`);
    expect(getRes.status).toBe(200);
    const getData = (await getRes.json()) as GetTreeResponse;
    expect(getData.wishes).toHaveLength(14);
    expect(getData.wishes.map((w) => w.slot)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);

    if (target.dbHandle) {
      const dbStats = await target.dbHandle.db.query<{
        total: string;
        distinct_slots: string;
      }>(
        `
          SELECT
            count(*)::text AS total,
            count(distinct w.slot)::text AS distinct_slots
          FROM public.wishes w
          JOIN public.trees t ON t.id = w.tree_id
          WHERE t.slug = $1
        `,
        [tree.slug],
      );
      expect(dbStats.rows[0]).toEqual({ total: '14', distinct_slots: '14' });
    }
  });

  it('enforces the 2-wish per-device cap even under simultaneous concurrent requests from one device', async () => {
    const tree = await createTreeForTest(target.baseUrl, 'Cây Đua Thiết Bị', '198.51.100.43');
    const sharedCookie = `${DEVICE_COOKIE_NAME}=concurrentDeviceToken_012345`;

    const burst = Array.from({ length: 4 }, (_, idx) =>
      fetch(`${target.baseUrl}/api/trees/${tree.slug}/wishes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.53',
          Cookie: sharedCookie,
        },
        body: JSON.stringify({
          guestName: `Cùng thiết bị #${idx + 1}`,
          body: `Gửi đồng thời lần ${idx + 1}`,
          template: 'kraft',
        }),
      }).then(async (res) => ({
        status: res.status,
        body: (await res.json()) as Record<string, unknown>,
      })),
    );

    const results = await Promise.all(burst);
    const accepted = results.filter((r) => r.status === 201);
    const limited = results.filter((r) => r.status === 409);

    expect(accepted).toHaveLength(2);
    expect(limited).toHaveLength(2);
    for (const item of limited) {
      expect(item.body.code).toBe('device_limit');
      expect(item.body.error).toBe('Bạn đã gửi 2 lời chúc cho cây này rồi.');
    }

    const getRes = await fetch(`${target.baseUrl}/api/trees/${tree.slug}`, {
      headers: { Cookie: sharedCookie },
    });
    const getData = (await getRes.json()) as GetTreeResponse;
    expect(getData.wishes).toHaveLength(2);
    expect(getData.guestWishesUsed).toBe(2);
  });
});
