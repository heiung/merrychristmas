import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInviteUrl,
  buildOwnerUrl,
  createTree,
  fetchMyTrees,
  fetchTree,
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

  describe('fetchTree', () => {
    const validGetResponse = {
      tree: {
        slug: 'treeSlug_1234567',
        ownerName: 'Duy',
        greeting: 'Viết cho mình nhé!',
        unlockDate: '2026-12-25',
        ownerTimezone: 'Asia/Ho_Chi_Minh',
        unlockAt: '2026-12-24T17:00:00.000Z',
        createdAt: '2026-12-20T05:00:00.000Z',
      },
      wishes: [
        {
          id: 'wish-01',
          slot: 0,
          guestName: 'Minh Anh',
          template: 'velvet-red' as const,
          createdAt: '2026-12-20T06:00:00.000Z',
          read: false,
        },
        {
          id: 'wish-02',
          slot: 1,
          guestName: null,
          template: 'snowfall' as const,
          createdAt: '2026-12-20T06:05:00.000Z',
        },
      ],
      capacity: 14,
      viewer: 'owner' as const,
      unlocked: false,
      unlockAt: '2026-12-24T17:00:00.000Z',
      serverNow: '2026-12-20T07:00:00.000Z',
      guestWishesUsed: 0,
    };

    it('fetches GET /api/trees/:slug with credentials same-origin and cache no-store', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify(validGetResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const result = await fetchTree('treeSlug_1234567');
      expect(result).toEqual(validGetResponse);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/trees/treeSlug_1234567');
      expect(init.method).toBe('GET');
      expect(init.credentials).toBe('same-origin');
      expect(init.cache).toBe('no-store');
    });

    it('rejects malformed slugs client-side with status 400 before calling fetch', async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(fetchTree('bad')).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 400,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws TreeApiError on 404, 503, network failure, and invalid payloads without localStorage fallback', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Không tìm thấy cây thông này.' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(fetchTree('khong-ton-tai-123')).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 404,
        message: 'Không tìm thấy cây thông này.',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ tree: validGetResponse.tree, viewer: 'admin' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(fetchTree('treeSlug_1234567')).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 502,
      });

      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new Error('Network down')) as unknown as typeof fetch;

      await expect(fetchTree('treeSlug_1234567')).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 0,
      });
    });
  });

  describe('fetchMyTrees', () => {
    const sampleTrees = [
      {
        slug: 'treeSlug_2222222',
        ownerName: 'Minh Anh',
        greeting: 'Chúc mừng năm mới!',
        unlockDate: '2027-01-01',
        ownerTimezone: 'Asia/Ho_Chi_Minh',
        unlockAt: '2026-12-31T17:00:00.000Z',
        createdAt: '2026-12-20T06:00:00.000Z',
      },
      {
        slug: 'treeSlug_1111111',
        ownerName: 'Bảo Khang',
        greeting: '',
        unlockDate: '2026-12-25',
        ownerTimezone: 'Asia/Ho_Chi_Minh',
        unlockAt: '2026-12-24T17:00:00.000Z',
        createdAt: '2026-12-20T05:00:00.000Z',
      },
    ];

    it('fetches GET /api/me/trees with credentials same-origin and cache no-store', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ trees: sampleTrees }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const result = await fetchMyTrees();
      expect(result).toEqual(sampleTrees);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/me/trees');
      expect(init.method).toBe('GET');
      expect(init.credentials).toBe('same-origin');
      expect(init.cache).toBe('no-store');
    });

    it('returns an empty array for { trees: [] }', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ trees: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      expect(await fetchMyTrees()).toEqual([]);
    });

    it('throws TreeApiError on HTTP error, invalid payload, and network failure without localStorage fallback', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Máy chủ đang bảo trì.' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(fetchMyTrees()).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 503,
        message: 'Máy chủ đang bảo trì.',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ trees: [{ slug: 'bad' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(fetchMyTrees()).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 502,
      });

      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new Error('Network down')) as unknown as typeof fetch;

      await expect(fetchMyTrees()).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 0,
      });
    });
  });
});
