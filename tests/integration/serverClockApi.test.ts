import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { createRuntimeClock } from '../../server/clock';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';
import { startDevServer, type RunningDevServer } from '../helpers/devServer';

interface RunningCoreServer {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startDirectApiServer(
  env: Record<string, string | undefined>,
): Promise<RunningCoreServer> {
  const dbHandle: PgliteStoreHandle = await createPgliteStore({ dataDir: 'memory' });
  const { clock, adjustable } = createRuntimeClock(env);
  const app = createApiApp({
    getStore: () => dbHandle.store,
    clock,
    adjustableClock: adjustable,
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

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test HTTP server');
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await dbHandle.close();
    },
  };
}

describe('Injectable server clock HTTP API & production lock', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const close = closers.pop()!;
      await close();
    }
  });

  it('shifts server clock by offset (keeps ticking) and resets via /api/__test/clock when ENABLE_TEST_CLOCK=1', async () => {
    const devServer: RunningDevServer = await startDevServer({
      env: { ENABLE_TEST_CLOCK: '1', LOCAL_DB_DIR: 'memory' },
    });
    closers.push(() => devServer.close());

    const initialRes = await fetch(`${devServer.baseUrl}/api/__test/clock`);
    expect(initialRes.status).toBe(200);
    expect(initialRes.headers.get('cache-control')).toBe('no-store');
    const initialBody = (await initialRes.json()) as { serverNow: string; offsetMs: number };
    expect(initialBody.offsetMs).toBe(0);

    // Jump to 2027-12-25T00:00:00.000Z (future Christmas unlock time)
    const targetIso = '2027-12-25T00:00:00.000Z';
    const shiftRes = await fetch(`${devServer.baseUrl}/api/__test/clock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetIso }),
    });
    expect(shiftRes.status).toBe(200);
    expect(shiftRes.headers.get('cache-control')).toBe('no-store');
    const shifted = (await shiftRes.json()) as { serverNow: string; offsetMs: number };
    const firstShiftedMs = Date.parse(shifted.serverNow);
    expect(Math.abs(firstShiftedMs - Date.parse(targetIso))).toBeLessThan(2000);

    // Wait briefly and verify the shifted clock keeps ticking (offset, NOT frozen)
    await new Promise((resolve) => setTimeout(resolve, 120));
    const afterWaitRes = await fetch(`${devServer.baseUrl}/api/__test/clock`);
    const afterWait = (await afterWaitRes.json()) as { serverNow: string; offsetMs: number };
    expect(Date.parse(afterWait.serverNow)).toBeGreaterThan(firstShiftedMs + 50);

    // Creating a Tree uses the shifted server clock (2027-12-25 -> unlock 2028-12-25 is valid)
    const treeRes = await fetch(`${devServer.baseUrl}/api/trees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerName: 'Minh Anh',
        greeting: 'Giáng sinh 2027!',
        unlockDate: '2028-12-25',
        timeZone: 'UTC',
      }),
    });
    expect(treeRes.status).toBe(201);
    const treeData = (await treeRes.json()) as { tree: { createdAt: string } };
    expect(treeData.tree.createdAt.startsWith('2027-12-25T')).toBe(true);

    // Advance by another 60s
    const advanceRes = await fetch(`${devServer.baseUrl}/api/__test/clock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ advanceMs: 60_000 }),
    });
    expect(advanceRes.status).toBe(200);
    const advanced = (await advanceRes.json()) as { serverNow: string; offsetMs: number };
    expect(Date.parse(advanced.serverNow) - Date.parse(afterWait.serverNow)).toBeGreaterThanOrEqual(
      59_000,
    );

    // Invalid payload returns 400
    const badRes = await fetch(`${devServer.baseUrl}/api/__test/clock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetIso: 'invalid-date' }),
    });
    expect(badRes.status).toBe(400);

    // Reset back to real time
    const resetRes = await fetch(`${devServer.baseUrl}/api/__test/clock`, {
      method: 'DELETE',
    });
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as { serverNow: string; offsetMs: number };
    expect(resetBody.offsetMs).toBe(0);
    expect(Math.abs(Date.parse(resetBody.serverNow) - Date.now())).toBeLessThan(5000);
  });

  it('returns 404 for /api/__test/clock by default when ENABLE_TEST_CLOCK is not set', async () => {
    const devServer = await startDevServer({
      env: { ENABLE_TEST_CLOCK: undefined, LOCAL_DB_DIR: 'memory' },
    });
    closers.push(() => devServer.close());

    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const res = await fetch(`${devServer.baseUrl}/api/__test/clock`, {
        method,
        headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body: method === 'POST' ? JSON.stringify({ offsetMs: 86_400_000 }) : undefined,
      });
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('prevents shifting clock via any route or header when NODE_ENV=production or VERCEL_ENV=production', async () => {
    const prodEnvs: Array<Record<string, string | undefined>> = [
      { ENABLE_TEST_CLOCK: '1', NODE_ENV: 'production' },
      { ENABLE_TEST_CLOCK: '1', VERCEL_ENV: 'production' },
    ];

    for (const env of prodEnvs) {
      const srv = await startDirectApiServer(env);
      closers.push(() => srv.close());

      // All methods on /api/__test/clock must return 404
      for (const method of ['GET', 'POST', 'DELETE'] as const) {
        const res = await fetch(`${srv.baseUrl}/api/__test/clock`, {
          method,
          headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
          body:
            method === 'POST'
              ? JSON.stringify({ targetIso: '2030-12-25T00:00:00.000Z' })
              : undefined,
        });
        expect(res.status).toBe(404);
        expect(res.headers.get('cache-control')).toBe('no-store');
      }

      // Forged time headers cannot shift the server clock either
      const beforeRealMs = Date.now();
      const tomorrowUtc = new Date(beforeRealMs + 2 * 86_400_000).toISOString().slice(0, 10);
      const createRes = await fetch(`${srv.baseUrl}/api/trees`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Test-Clock': '2030-12-25T00:00:00.000Z',
          'X-Clock-Offset': '99999999999',
          'X-Server-Now': '2030-12-25T00:00:00.000Z',
          'X-Mock-Time': '2030-12-25T00:00:00.000Z',
        },
        body: JSON.stringify({
          ownerName: 'Minh Anh',
          greeting: 'Kiểm tra bảo vệ đồng hồ production.',
          unlockDate: tomorrowUtc,
          timeZone: 'UTC',
        }),
      });
      const afterRealMs = Date.now();

      expect(createRes.status).toBe(201);
      const data = (await createRes.json()) as { tree: { createdAt: string } };
      const createdMs = Date.parse(data.tree.createdAt);
      expect(createdMs).toBeGreaterThanOrEqual(beforeRealMs - 2000);
      expect(createdMs).toBeLessThanOrEqual(afterRealMs + 2000);
    }
  });
});
