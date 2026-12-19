import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInviteUrl,
  buildOwnerUrl,
  createTree,
  TreeApiError,
} from '../../src/lib/treesApi';

describe('src/lib/treesApi', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('builds Link mời and Link chủ cây with hash fragment', () => {
    expect(buildInviteUrl('treeSlug_1234567', 'https://noel.example')).toBe(
      'https://noel.example/cay/treeSlug_1234567',
    );
    expect(
      buildOwnerUrl('treeSlug_1234567', 'ownerSecret_0123456789ABCDEF', 'https://noel.example'),
    ).toBe('https://noel.example/cay/treeSlug_1234567#chu-cay=ownerSecret_0123456789ABCDEF');
  });

  it('posts validated payload to POST /api/trees and returns public tree + ownerSecret', async () => {
    const mockResponse = {
      tree: {
        slug: 'treeSlug_1234567',
        ownerName: 'Duy',
        greeting: 'Viết cho mình nhé!',
        unlockDate: '2026-12-25',
        ownerTimezone: 'Asia/Ho_Chi_Minh',
        unlockAt: '2026-12-24T17:00:00.000Z',
        createdAt: '2026-12-20T05:00:00.000Z',
      },
      ownerSecret: 'ownerSecret_0123456789ABCDEF',
    };

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(mockResponse), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await createTree(
      {
        ownerName: '  Duy  ',
        greeting: '  Viết cho mình nhé! ',
        unlockDate: '2026-12-25',
        timeZone: 'Asia/Ho_Chi_Minh',
      },
      new Date('2026-12-20T05:00:00.000Z'),
    );

    expect(result).toEqual(mockResponse);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trees');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(String(init.body))).toEqual({
      ownerName: 'Duy',
      greeting: 'Viết cho mình nhé!',
      unlockDate: '2026-12-25',
      timeZone: 'Asia/Ho_Chi_Minh',
    });
  });

  it('rejects invalid input client-side before calling fetch', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      createTree(
        {
          ownerName: '   ',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        new Date('2026-12-20T05:00:00.000Z'),
      ),
    ).rejects.toThrow(TreeApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws TreeApiError on 404/500/503/network failure without silently falling back to localStorage', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Máy chủ tạm quá tải.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch;

    await expect(
      createTree(
        {
          ownerName: 'Duy',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        new Date('2026-12-20T05:00:00.000Z'),
      ),
    ).rejects.toMatchObject({
      name: 'TreeApiError',
      status: 503,
      message: 'Máy chủ tạm quá tải.',
    });

    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Failed to fetch')) as unknown as typeof fetch;

    await expect(
      createTree(
        {
          ownerName: 'Duy',
          unlockDate: '2026-12-25',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        new Date('2026-12-20T05:00:00.000Z'),
      ),
    ).rejects.toMatchObject({
      name: 'TreeApiError',
      status: 0,
    });
  });
});
