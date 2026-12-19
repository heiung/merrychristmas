import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SLUG_REGEX, type LetterRecord } from '../../shared/letterValidation';
import { createApiApp } from '../../server/app';
import { createNodeApiHandler } from '../../server/adapters/node';
import { createSystemClock } from '../../server/clock';
import { createPgliteStore } from '../../server/db/pgliteStore';
import { startDevServer } from '../helpers/devServer';

interface ApiTarget {
  baseUrl: string;
  close: () => Promise<void>;
}

const TARGET_FACTORIES: Array<{ name: string; create: () => Promise<ApiTarget> }> = [
  {
    name: 'Vite dev server (persisted local PGlite store)',
    create: async () => {
      const server = await startDevServer();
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
        clock: createSystemClock(),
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
        close: async () => {
          await new Promise<void>((resolve) => server.close(() => resolve()));
          await dbHandle.close();
        },
      };
    },
  },
];

describe.each(TARGET_FACTORIES)('HTTP API /api/letters — $name', ({ create }) => {
  let target: ApiTarget;

  beforeAll(async () => {
    target = await create();
  });

  afterAll(async () => {
    await target.close();
  });

  it('creates a letter via POST /api/letters and reads it back via GET /api/letters/:slug with no-store', async () => {
    const createRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.1',
      },
      body: JSON.stringify({
        recipient: 'Minh Anh',
        sender: 'Bảo Khang',
        template: 'velvet-red',
        body: 'Chúc Giáng sinh an lành và tràn ngập niềm vui!',
      }),
    });

    expect(createRes.status).toBe(201);
    expect(createRes.headers.get('cache-control')).toBe('no-store');
    expect(createRes.headers.get('x-content-type-options')).toBe('nosniff');

    const createdPayload = (await createRes.json()) as { letter: LetterRecord };
    expect(SLUG_REGEX.test(createdPayload.letter.slug)).toBe(true);
    expect(createdPayload.letter.recipient).toBe('Minh Anh');
    expect(createdPayload.letter.sender).toBe('Bảo Khang');
    expect(createdPayload.letter.template).toBe('velvet-red');
    expect(createdPayload.letter.body).toBe('Chúc Giáng sinh an lành và tràn ngập niềm vui!');
    expect(Number.isNaN(Date.parse(createdPayload.letter.created_at))).toBe(false);

    const getRes = await fetch(
      `${target.baseUrl}/api/letters/${encodeURIComponent(createdPayload.letter.slug)}`,
    );

    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
    const fetchedPayload = (await getRes.json()) as { letter: LetterRecord };
    expect(fetchedPayload.letter).toEqual(createdPayload.letter);
  });

  it('returns 400 with fieldErrors for invalid input and 400 for empty/malformed JSON', async () => {
    const invalidFieldsRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.2',
      },
      body: JSON.stringify({
        recipient: '   ',
        sender: 'Bảo Khang',
        template: 'unknown-template',
        body: '',
      }),
    });

    expect(invalidFieldsRes.status).toBe(400);
    expect(invalidFieldsRes.headers.get('cache-control')).toBe('no-store');
    const payload = (await invalidFieldsRes.json()) as {
      error?: string;
      fieldErrors?: Record<string, string[]>;
    };
    expect(payload.error).toBeTruthy();
    expect(payload.fieldErrors?.recipient?.length).toBeGreaterThan(0);
    expect(payload.fieldErrors?.template?.length).toBeGreaterThan(0);
    expect(payload.fieldErrors?.body?.length).toBeGreaterThan(0);

    const malformedRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.2',
      },
      body: '{not-valid-json',
    });
    expect(malformedRes.status).toBe(400);
    expect(malformedRes.headers.get('cache-control')).toBe('no-store');

    const emptyRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.2',
      },
      body: '',
    });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.headers.get('cache-control')).toBe('no-store');
  });

  it('returns 413 when request body exceeds the 16 KB limit for /api/letters', async () => {
    const oversizedRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.3',
      },
      body: JSON.stringify({
        recipient: 'Minh Anh',
        sender: 'Bảo Khang',
        template: 'kraft',
        body: 'ữ'.repeat(6000), // ~18 KB UTF-8
      }),
    });

    expect(oversizedRes.status).toBe(413);
    expect(oversizedRes.headers.get('cache-control')).toBe('no-store');
    const body = (await oversizedRes.json()) as { error?: string };
    expect(body.error).toBe('Nội dung gửi lên quá lớn. Vui lòng rút gọn lời chúc và thử lại.');
  });

  it('enforces 10 requests per 15-minute window per IP via SQL rate limiting', async () => {
    const ipToExhaust = '198.51.100.40';
    const otherIp = '198.51.100.41';

    for (let i = 0; i < 10; i += 1) {
      const res = await fetch(`${target.baseUrl}/api/letters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': ipToExhaust,
        },
        body: JSON.stringify({
          recipient: 'Minh Anh',
          sender: `Khách ${i + 1}`,
          template: 'ivory-gold',
          body: `Lời chúc số ${i + 1}`,
        }),
      });
      expect(res.status).toBe(201);
    }

    const blockedRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': ipToExhaust,
      },
      body: JSON.stringify({
        recipient: 'Minh Anh',
        sender: 'Khách 11',
        template: 'ivory-gold',
        body: 'Lời chúc vượt giới hạn',
      }),
    });

    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBe('900');
    expect(blockedRes.headers.get('cache-control')).toBe('no-store');
    const blockedBody = (await blockedRes.json()) as { error?: string };
    expect(blockedBody.error).toBe(
      'Bạn đã gửi quá nhiều thư trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.',
    );

    const otherIpRes = await fetch(`${target.baseUrl}/api/letters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': otherIp,
      },
      body: JSON.stringify({
        recipient: 'Minh Anh',
        sender: 'Khách khác IP',
        template: 'forest-green',
        body: 'Vẫn gửi được bình thường!',
      }),
    });
    expect(otherIpRes.status).toBe(201);
  });

  it('returns 404 for nonexistent valid slug, 400 for malformed slug, and 404 JSON for unknown /api routes', async () => {
    const notFoundRes = await fetch(`${target.baseUrl}/api/letters/nonexistentSlug99`);
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('cache-control')).toBe('no-store');

    const invalidRes = await fetch(`${target.baseUrl}/api/letters/short`);
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.headers.get('cache-control')).toBe('no-store');

    const unknownApiRes = await fetch(`${target.baseUrl}/api/does-not-exist`);
    expect(unknownApiRes.status).toBe(404);
    expect(unknownApiRes.headers.get('cache-control')).toBe('no-store');
    expect(unknownApiRes.headers.get('content-type')).toContain('application/json');
  });

  it('returns 405 Method Not Allowed with Allow header and no-store for unsupported HTTP methods', async () => {
    const getCollectionRes = await fetch(`${target.baseUrl}/api/letters`);
    expect(getCollectionRes.status).toBe(405);
    expect(getCollectionRes.headers.get('allow')).toBe('POST');
    expect(getCollectionRes.headers.get('cache-control')).toBe('no-store');

    const postItemRes = await fetch(`${target.baseUrl}/api/letters/nonexistentSlug99`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(postItemRes.status).toBe(405);
    expect(postItemRes.headers.get('allow')).toBe('GET');
    expect(postItemRes.headers.get('cache-control')).toBe('no-store');
  });
});
