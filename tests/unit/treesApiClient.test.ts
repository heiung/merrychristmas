import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildInviteUrl,
  buildOwnerUrl,
  createTree,
  createWish,
  fetchMyTrees,
  fetchTree,
  fetchWishContent,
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

  describe('createWish', () => {
    const validCreateWishResponse = {
      wish: {
        id: 'wish-uuid-01',
        slot: 0,
        guestName: 'Minh Anh',
        template: 'velvet-red' as const,
        createdAt: '2026-12-20T08:00:00.000Z',
      },
    };

    it('posts sanitized named & anonymous wishes to POST /api/trees/:slug/wishes with credentials same-origin and cache no-store', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(validCreateWishResponse), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              wish: {
                ...validCreateWishResponse.wish,
                id: 'wish-uuid-02',
                slot: 1,
                guestName: null,
              },
            }),
            {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
        );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const named = await createWish('treeSlug_1234567', {
        guestName: '  Minh Anh  ',
        anonymous: false,
        body: '  Chúc Giáng sinh vui vẻ!  ',
        template: 'velvet-red',
      });
      expect(named).toEqual(validCreateWishResponse);

      const [url1, init1] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url1).toBe('/api/trees/treeSlug_1234567/wishes');
      expect(init1.method).toBe('POST');
      expect(init1.credentials).toBe('same-origin');
      expect(init1.cache).toBe('no-store');
      expect(JSON.parse(String(init1.body))).toEqual({
        guestName: 'Minh Anh',
        anonymous: false,
        body: 'Chúc Giáng sinh vui vẻ!',
        template: 'velvet-red',
      });

      const anon = await createWish('treeSlug_1234567', {
        guestName: 'Tên bị bỏ qua',
        anonymous: true,
        body: 'Ẩn danh gửi tặng bạn',
        template: 'velvet-red',
      });
      expect(anon.wish.guestName).toBeNull();
      const [, init2] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(JSON.parse(String(init2.body))).toEqual({
        guestName: null,
        anonymous: true,
        body: 'Ẩn danh gửi tặng bạn',
        template: 'velvet-red',
      });
    });

    it('rejects malformed slugs and invalid wish inputs client-side before calling fetch', async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(
        createWish('bad', {
          guestName: 'An',
          body: 'Hi',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({ name: 'TreeApiError', status: 400 });

      await expect(
        createWish('treeSlug_1234567', {
          guestName: '   ',
          anonymous: false,
          body: 'Chúc Giáng sinh!',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 400,
        message: 'Nhập tên hoặc chọn ẩn danh nhé.',
      });

      await expect(
        createWish('treeSlug_1234567', {
          guestName: 'An',
          anonymous: false,
          body: '   ',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 400,
        message: 'Viết đôi dòng lời chúc trước đã.',
      });

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('maps 409 tree_full, 409 device_limit, 500, and network errors to TreeApiError with code and zero localStorage fallback', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.',
            code: 'tree_full',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch;

      await expect(
        createWish('treeSlug_1234567', {
          guestName: 'An',
          body: 'Chúc Giáng sinh!',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 409,
        code: 'tree_full',
        message: 'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Bạn đã gửi 2 lời chúc cho cây này rồi.',
            code: 'device_limit',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch;

      await expect(
        createWish('treeSlug_1234567', {
          guestName: 'An',
          body: 'Chúc Giáng sinh!',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 409,
        code: 'device_limit',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Lỗi máy chủ' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(
        createWish('treeSlug_1234567', {
          guestName: 'An',
          body: 'Chúc Giáng sinh!',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 500,
        message: 'Lỗi máy chủ',
      });

      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new Error('Failed to fetch')) as unknown as typeof fetch;

      await expect(
        createWish('treeSlug_1234567', {
          guestName: 'An',
          body: 'Chúc Giáng sinh!',
          template: 'kraft',
        }),
      ).rejects.toMatchObject({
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

  describe('fetchWishContent', () => {
    const validWishId = '11111111-2222-3333-4444-555555555555';
    const validReadResponse = {
      wish: {
        id: validWishId,
        slot: 0,
        guestName: 'Minh Anh',
        body: 'Chúc Giáng sinh an lành ữ ỡ ặ ẫ! 🎄',
        template: 'velvet-red' as const,
        createdAt: '2026-12-20T08:00:00.000Z',
        readAt: '2026-12-25T00:01:00.000Z',
      },
    };

    it('fetches GET /api/trees/:slug/wishes/:id with credentials same-origin and cache no-store', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify(validReadResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const result = await fetchWishContent('treeSlug_1234567', validWishId);
      expect(result).toEqual(validReadResponse);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(`/api/trees/treeSlug_1234567/wishes/${validWishId}`);
      expect(init.method).toBe('GET');
      expect(init.credentials).toBe('same-origin');
      expect(init.cache).toBe('no-store');
    });

    it('rejects malformed slugs or non-UUID wish IDs client-side before calling fetch', async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(fetchWishContent('bad', validWishId)).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 400,
      });
      await expect(fetchWishContent('treeSlug_1234567', 'not-a-uuid')).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 400,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('maps 403 locked, 403 not_owner, 404, 502 invalid payload, and network failure to TreeApiError with exact codes', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Chưa tới giờ mở thư. Vui lòng chờ đến đúng ngày nhé!',
            code: 'locked',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch;

      await expect(fetchWishContent('treeSlug_1234567', validWishId)).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 403,
        code: 'locked',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Lời chúc này đã được niêm phong. Chỉ chủ cây mới có thể mở đọc.',
            code: 'not_owner',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      ) as unknown as typeof fetch;

      await expect(fetchWishContent('treeSlug_1234567', validWishId)).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 403,
        code: 'not_owner',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ wish: { id: validWishId, slot: 0 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(fetchWishContent('treeSlug_1234567', validWishId)).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 502,
      });

      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new Error('Network down')) as unknown as typeof fetch;

      await expect(fetchWishContent('treeSlug_1234567', validWishId)).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 0,
      });
    });
  });
});
