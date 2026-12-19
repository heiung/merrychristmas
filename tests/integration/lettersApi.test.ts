import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SLUG_REGEX, type LetterRecord } from '../../shared/letterValidation';
import { startDevServer, type RunningDevServer } from '../helpers/devServer';

describe('HTTP API /api/letters', () => {
  let server: RunningDevServer;

  beforeAll(async () => {
    server = await startDevServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('creates a letter via POST /api/letters and reads it back via GET /api/letters/:slug', async () => {
    const createRes = await fetch(`${server.baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
      `${server.baseUrl}/api/letters/${encodeURIComponent(createdPayload.letter.slug)}`,
    );

    expect(getRes.status).toBe(200);
    const fetchedPayload = (await getRes.json()) as { letter: LetterRecord };
    expect(fetchedPayload.letter).toEqual(createdPayload.letter);
  });

  it('returns 400 with fieldErrors when POST /api/letters receives invalid input', async () => {
    const res = await fetch(`${server.baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: '   ',
        sender: 'Bảo Khang',
        template: 'unknown-template',
        body: '',
      }),
    });

    expect(res.status).toBe(400);
    const payload = (await res.json()) as {
      error?: string;
      fieldErrors?: Record<string, string[]>;
    };
    expect(payload.error).toBeTruthy();
    expect(payload.fieldErrors?.recipient?.length).toBeGreaterThan(0);
    expect(payload.fieldErrors?.template?.length).toBeGreaterThan(0);
    expect(payload.fieldErrors?.body?.length).toBeGreaterThan(0);
  });

  it('returns 404 for a nonexistent valid slug and 400 for a malformed slug', async () => {
    const notFoundRes = await fetch(`${server.baseUrl}/api/letters/nonexistentSlug99`);
    expect(notFoundRes.status).toBe(404);

    const invalidRes = await fetch(`${server.baseUrl}/api/letters/short`);
    expect(invalidRes.status).toBe(400);
  });

  it('returns 405 Method Not Allowed for unsupported HTTP methods', async () => {
    const getCollectionRes = await fetch(`${server.baseUrl}/api/letters`);
    expect(getCollectionRes.status).toBe(405);
    expect(getCollectionRes.headers.get('allow')).toBe('POST');

    const postItemRes = await fetch(`${server.baseUrl}/api/letters/nonexistentSlug99`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(postItemRes.status).toBe(405);
    expect(postItemRes.headers.get('allow')).toBe('GET');
  });
});
