import { EventEmitter } from 'node:events';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, describe, expect, it } from 'vitest';
import treesCollectionHandler from '../../api/trees';
import treeBySlugHandler from '../../api/trees/[slug]';
import type { CreateTreeResponse, GetTreeResponse } from '../../shared/treeValidation';
import { createApiApp } from '../../server/app';
import { handleVercelApiRequest } from '../../server/adapters/vercel';
import { createSystemClock } from '../../server/clock';
import { createPgliteStore, type PgliteStoreHandle } from '../../server/db/pgliteStore';

interface CapturedResponse {
  statusCode: number;
  headers: Record<string, string | string[]>;
  bodyText: string;
  json(): unknown;
}

function createMockVercelRes(): { res: VercelResponse; capture: () => CapturedResponse } {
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
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        bodyText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
      return res;
    },
    json(payload: unknown) {
      headers['content-type'] = 'application/json; charset=utf-8';
      bodyText = JSON.stringify(payload);
      return res;
    },
  } as unknown as VercelResponse;

  return {
    res,
    capture: () => ({
      statusCode,
      headers,
      bodyText,
      json: () => JSON.parse(bodyText),
    }),
  };
}

function createMockVercelReq(init: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string | string[]>;
  body?: unknown;
  throwOnBodyRead?: boolean;
}): VercelRequest {
  const emitter = new EventEmitter();
  const req = Object.assign(emitter, {
    method: init.method,
    url: init.url,
    headers: init.headers ?? {},
    query: init.query ?? {},
    socket: { remoteAddress: '203.0.113.10' },
    readableEnded: true,
  });

  if (init.throwOnBodyRead) {
    Object.defineProperty(req, 'body', {
      enumerable: true,
      get() {
        throw new SyntaxError('Invalid JSON');
      },
    });
  } else if ('body' in init) {
    Object.defineProperty(req, 'body', {
      enumerable: true,
      value: init.body,
    });
  }

  return req as unknown as VercelRequest;
}

describe('Vercel adapter & api/trees serverless endpoints', () => {
  let dbHandle: PgliteStoreHandle | null = null;
  const origSupabaseUrl = process.env.SUPABASE_URL;
  const origSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  afterEach(async () => {
    if (origSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = origSupabaseUrl;
    if (origSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = origSupabaseKey;

    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('returns 503 with Vietnamese message when Supabase env vars are missing on api/trees routes', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const postReq = createMockVercelReq({
      method: 'POST',
      url: '/api/trees',
      body: {
        ownerName: 'Minh Anh',
        greeting: 'Viết lời chúc cho mình nhé!',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      },
    });
    const postRes = createMockVercelRes();
    await treesCollectionHandler(postReq, postRes.res);

    const postOut = postRes.capture();
    expect(postOut.statusCode).toBe(503);
    expect(postOut.headers['cache-control']).toBe('no-store');
    expect((postOut.json() as { error: string }).error).toContain('SUPABASE_URL');

    const getReq = createMockVercelReq({
      method: 'GET',
      url: '/api/trees/validSlug_123456',
      query: { slug: 'validSlug_123456' },
    });
    const getRes = createMockVercelRes();
    await treeBySlugHandler(getReq, getRes.res);

    const getOut = getRes.capture();
    expect(getOut.statusCode).toBe(503);
    expect(getOut.headers['cache-control']).toBe('no-store');
    expect((getOut.json() as { error: string }).error).toContain('SUPABASE_URL');
  });

  it('runs the shared API core through handleVercelApiRequest with pre-parsed bodies, cookies, and throwing JSON getters', async () => {
    dbHandle = await createPgliteStore({ dataDir: 'memory' });
    const app = createApiApp({
      getStore: () => dbHandle!.store,
      clock: createSystemClock(() => Date.parse('2026-12-20T15:00:00.000Z')),
      env: {},
    });

    // Malformed JSON where Vercel req.body getter throws -> 400
    const badJsonReq = createMockVercelReq({
      method: 'POST',
      url: '/api/trees',
      throwOnBodyRead: true,
    });
    const badJsonRes = createMockVercelRes();
    await handleVercelApiRequest(badJsonReq, badJsonRes.res, {
      routePath: '/api/trees',
      app,
    });
    expect(badJsonRes.capture().statusCode).toBe(400);
    expect(badJsonRes.capture().headers['cache-control']).toBe('no-store');

    // Valid POST /api/trees with pre-parsed object body -> 201 + owner cookie
    const postReq = createMockVercelReq({
      method: 'POST',
      url: '/api/trees',
      body: {
        ownerName: 'Minh Anh',
        greeting: 'Chúc Giáng sinh an lành từ Vercel adapter!',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      },
    });
    const postRes = createMockVercelRes();
    await handleVercelApiRequest(postReq, postRes.res, {
      routePath: '/api/trees',
      app,
    });

    const createdOut = postRes.capture();
    expect(createdOut.statusCode).toBe(201);
    expect(createdOut.headers['cache-control']).toBe('no-store');
    expect(createdOut.headers['x-content-type-options']).toBe('nosniff');
    const created = createdOut.json() as CreateTreeResponse;
    expect(created.tree.createdAt).toBe('2026-12-20T15:00:00.000Z');
    expect(created.tree.unlockAt).toBe('2026-12-24T17:00:00.000Z');

    const rawSetCookie = createdOut.headers['set-cookie'];
    const ownerCookieHeader = Array.isArray(rawSetCookie) ? rawSetCookie[0] : rawSetCookie;
    expect(ownerCookieHeader).toContain('ct_owners=');
    const cookiePair = String(ownerCookieHeader).split(';')[0];

    // Read back via GET /api/trees/:slug with owner cookie -> 200 viewer: owner & Cache-Control: no-store
    const getReq = createMockVercelReq({
      method: 'GET',
      url: `/api/trees/${created.tree.slug}`,
      headers: { cookie: cookiePair },
      query: { slug: created.tree.slug },
    });
    const getRes = createMockVercelRes();
    await handleVercelApiRequest(getReq, getRes.res, {
      routePath: `/api/trees/${encodeURIComponent(created.tree.slug)}`,
      app,
    });

    const fetchedOut = getRes.capture();
    expect(fetchedOut.statusCode).toBe(200);
    expect(fetchedOut.headers['cache-control']).toBe('no-store');
    expect(fetchedOut.headers.vary).toBe('Cookie');
    const fetched = fetchedOut.json() as GetTreeResponse;
    expect(fetched.tree).toEqual(created.tree);
    expect(fetched.viewer).toBe('owner');
    expect(fetched.unlocked).toBe(false);
    expect(fetched.serverNow).toBe('2026-12-20T15:00:00.000Z');
  });

  it('returns 404 for /api/__test/clock on Vercel runtime in production even if ENABLE_TEST_CLOCK=1', async () => {
    const req = createMockVercelReq({
      method: 'POST',
      url: '/api/__test/clock',
      body: { targetIso: '2030-12-25T00:00:00.000Z' },
    });
    const res = createMockVercelRes();

    await handleVercelApiRequest(req, res.res, {
      routePath: '/api/__test/clock',
      env: {
        ENABLE_TEST_CLOCK: '1',
        VERCEL_ENV: 'production',
      },
    });

    const out = res.capture();
    expect(out.statusCode).toBe(404);
    expect(out.headers['cache-control']).toBe('no-store');
  });
});
