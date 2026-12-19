import { EventEmitter } from 'node:events';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, describe, expect, it } from 'vitest';
import lettersCollectionHandler from '../../api/letters';
import letterBySlugHandler from '../../api/letters/[slug]';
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

describe('Vercel adapter & api/letters serverless endpoints', () => {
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

  it('returns 503 with Vietnamese message when Supabase env vars are missing on api/letters routes', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const postReq = createMockVercelReq({
      method: 'POST',
      url: '/api/letters',
      body: {
        recipient: 'Minh Anh',
        sender: 'Bảo Khang',
        template: 'velvet-red',
        body: 'Chúc Giáng sinh!',
      },
    });
    const postRes = createMockVercelRes();
    await lettersCollectionHandler(postReq, postRes.res);

    const postOut = postRes.capture();
    expect(postOut.statusCode).toBe(503);
    expect(postOut.headers['cache-control']).toBe('no-store');
    expect((postOut.json() as { error: string }).error).toContain('SUPABASE_URL');

    const getReq = createMockVercelReq({
      method: 'GET',
      url: '/api/letters/validSlug_123456',
      query: { slug: 'validSlug_123456' },
    });
    const getRes = createMockVercelRes();
    await letterBySlugHandler(getReq, getRes.res);

    const getOut = getRes.capture();
    expect(getOut.statusCode).toBe(503);
    expect(getOut.headers['cache-control']).toBe('no-store');
    expect((getOut.json() as { error: string }).error).toContain('SUPABASE_URL');
  });

  it('runs the shared API core through handleVercelApiRequest with pre-parsed bodies and throwing JSON getters', async () => {
    dbHandle = await createPgliteStore({ dataDir: 'memory' });
    const app = createApiApp({
      getStore: () => dbHandle!.store,
      clock: createSystemClock(() => Date.parse('2026-12-20T15:00:00.000Z')),
      env: {},
    });

    // Malformed JSON where Vercel req.body getter throws -> 400
    const badJsonReq = createMockVercelReq({
      method: 'POST',
      url: '/api/letters',
      throwOnBodyRead: true,
    });
    const badJsonRes = createMockVercelRes();
    await handleVercelApiRequest(badJsonReq, badJsonRes.res, {
      routePath: '/api/letters',
      app,
    });
    expect(badJsonRes.capture().statusCode).toBe(400);
    expect(badJsonRes.capture().headers['cache-control']).toBe('no-store');

    // Valid POST with pre-parsed object body -> 201
    const postReq = createMockVercelReq({
      method: 'POST',
      url: '/api/letters',
      body: {
        recipient: 'Minh Anh',
        sender: 'Bảo Khang',
        template: 'parchment',
        body: 'Chúc Giáng sinh an lành từ Vercel adapter!',
      },
    });
    const postRes = createMockVercelRes();
    await handleVercelApiRequest(postReq, postRes.res, {
      routePath: '/api/letters',
      app,
    });

    const createdOut = postRes.capture();
    expect(createdOut.statusCode).toBe(201);
    expect(createdOut.headers['cache-control']).toBe('no-store');
    expect(createdOut.headers['x-content-type-options']).toBe('nosniff');
    const created = createdOut.json() as { letter: { slug: string; created_at: string } };
    expect(created.letter.created_at).toBe('2026-12-20T15:00:00.000Z');

    // Read back via GET with Vercel req.query.slug -> 200 with Cache-Control: no-store
    const getReq = createMockVercelReq({
      method: 'GET',
      url: `/api/letters/${created.letter.slug}`,
      query: { slug: created.letter.slug },
    });
    const getRes = createMockVercelRes();
    await handleVercelApiRequest(getReq, getRes.res, {
      routePath: `/api/letters/${encodeURIComponent(created.letter.slug)}`,
      app,
    });

    const fetchedOut = getRes.capture();
    expect(fetchedOut.statusCode).toBe(200);
    expect(fetchedOut.headers['cache-control']).toBe('no-store');
    expect(fetchedOut.json()).toEqual(created);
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
