import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCleanUrlWithoutOwnerHash,
  extractOwnerSecretFromHash,
  parseOwnerLinkHash,
} from '../../src/lib/ownerLinkHash';
import { claimTreeOwnership, TreeApiError } from '../../src/lib/treesApi';

describe('src/lib/ownerLinkHash', () => {
  describe('extractOwnerSecretFromHash', () => {
    it('extracts ownerSecret from #chu-cay=<secret>', () => {
      expect(extractOwnerSecretFromHash('#chu-cay=ownerSecret_0123456789ABCDEF')).toBe(
        'ownerSecret_0123456789ABCDEF',
      );
    });

    it('accepts hash without leading # and URL-decodes + trims the secret', () => {
      expect(extractOwnerSecretFromHash('chu-cay=%20abc_123-XYZ%20')).toBe('abc_123-XYZ');
      expect(extractOwnerSecretFromHash('#chu-cay=secret%2Dwith%5Fencoded')).toBe(
        'secret-with_encoded',
      );
    });

    it('extracts chu-cay even when combined with other hash parameters', () => {
      expect(
        extractOwnerSecretFromHash('#utm=zalo&chu-cay=mySecret_12345678901234&ref=1'),
      ).toBe('mySecret_12345678901234');
    });

    it('returns null for empty, unrelated, prefix-colliding, or blank-value hashes', () => {
      expect(extractOwnerSecretFromHash('')).toBeNull();
      expect(extractOwnerSecretFromHash('#')).toBeNull();
      expect(extractOwnerSecretFromHash('#section-top')).toBeNull();
      expect(extractOwnerSecretFromHash('#chu-cay=')).toBeNull();
      expect(extractOwnerSecretFromHash('#chu-cay=%20%20')).toBeNull();
      expect(extractOwnerSecretFromHash('#chu-cay-khac=secret123')).toBeNull();
    });

    it('falls back to raw trimmed value instead of throwing on malformed percent-encoding', () => {
      expect(extractOwnerSecretFromHash('#chu-cay=%E0%A4%A')).toBe('%E0%A4%A');
    });
  });

  describe('parseOwnerLinkHash', () => {
    it('distinguishes absent #chu-cay from present-but-empty #chu-cay= and valid secrets', () => {
      expect(parseOwnerLinkHash('')).toEqual({ present: false, secret: null });
      expect(parseOwnerLinkHash('#')).toEqual({ present: false, secret: null });
      expect(parseOwnerLinkHash('#section-top')).toEqual({ present: false, secret: null });
      expect(parseOwnerLinkHash('#chu-cay-khac=secret123')).toEqual({
        present: false,
        secret: null,
      });

      expect(parseOwnerLinkHash('#chu-cay=')).toEqual({ present: true, secret: null });
      expect(parseOwnerLinkHash('#chu-cay')).toEqual({ present: true, secret: null });
      expect(parseOwnerLinkHash('#chu-cay=%20%20')).toEqual({ present: true, secret: null });
      expect(parseOwnerLinkHash('#utm=zalo&chu-cay=&ref=1')).toEqual({
        present: true,
        secret: null,
      });

      expect(parseOwnerLinkHash('#chu-cay=ownerSecret_0123456789ABCDEF')).toEqual({
        present: true,
        secret: 'ownerSecret_0123456789ABCDEF',
      });
      expect(parseOwnerLinkHash('#utm=zalo&chu-cay=%20abc_123%20&ref=1')).toEqual({
        present: true,
        secret: 'abc_123',
      });
    });
  });

  describe('buildCleanUrlWithoutOwnerHash', () => {
    it('removes #chu-cay=<secret> completely while preserving pathname and search', () => {
      expect(
        buildCleanUrlWithoutOwnerHash({
          pathname: '/cay/treeSlug_1234567',
          search: '',
          hash: '#chu-cay=ownerSecret_0123456789ABCDEF',
        }),
      ).toBe('/cay/treeSlug_1234567');

      expect(
        buildCleanUrlWithoutOwnerHash({
          pathname: '/cay/treeSlug_1234567',
          search: '?from=zalo',
          hash: '#chu-cay=ownerSecret_0123456789ABCDEF',
        }),
      ).toBe('/cay/treeSlug_1234567?from=zalo');
    });

    it('removes only chu-cay while keeping unrelated hash segments', () => {
      expect(
        buildCleanUrlWithoutOwnerHash({
          pathname: '/cay/treeSlug_1234567',
          search: '',
          hash: '#foo=1&chu-cay=ownerSecret_0123456789ABCDEF&bar=2',
        }),
      ).toBe('/cay/treeSlug_1234567#foo=1&bar=2');

      expect(
        buildCleanUrlWithoutOwnerHash({
          pathname: '/cay/treeSlug_1234567',
          search: '',
          hash: '#section-1',
        }),
      ).toBe('/cay/treeSlug_1234567#section-1');
    });

    it('strips empty #chu-cay= and handles empty hash', () => {
      expect(
        buildCleanUrlWithoutOwnerHash({
          pathname: '/cay/treeSlug_1234567',
          search: '',
          hash: '#chu-cay=',
        }),
      ).toBe('/cay/treeSlug_1234567');

      expect(
        buildCleanUrlWithoutOwnerHash({
          pathname: '/cay/treeSlug_1234567',
          search: '',
          hash: '',
        }),
      ).toBe('/cay/treeSlug_1234567');
    });
  });

  describe('claimTreeOwnership', () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('posts ownerSecret to POST /api/trees/:slug/claim with credentials same-origin and cache no-store', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(
        claimTreeOwnership('treeSlug_1234567', 'ownerSecret_0123456789ABCDEF'),
      ).resolves.toBeUndefined();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/trees/treeSlug_1234567/claim');
      expect(init.method).toBe('POST');
      expect(init.credentials).toBe('same-origin');
      expect(init.cache).toBe('no-store');
      expect(JSON.parse(String(init.body))).toEqual({
        ownerSecret: 'ownerSecret_0123456789ABCDEF',
      });
    });

    it('rejects malformed slugs or blank secrets before calling fetch', async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(
        claimTreeOwnership('bad', 'ownerSecret_0123456789ABCDEF'),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 400,
      });
      await expect(claimTreeOwnership('treeSlug_1234567', '   ')).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 403,
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws TreeApiError on 403, 429, and network failures', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Link chủ cây không đúng' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }),
      ) as unknown as typeof fetch;

      await expect(
        claimTreeOwnership('treeSlug_1234567', 'sai-bi-mat-1234567890'),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 403,
        message: 'Link chủ cây không đúng',
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Bạn đã thử nhận quyền chủ cây quá nhiều lần. Vui lòng chờ 15 phút rồi thử lại.',
          }),
          {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      ) as unknown as typeof fetch;

      await expect(
        claimTreeOwnership('treeSlug_1234567', 'sai-bi-mat-1234567890'),
      ).rejects.toMatchObject({
        name: 'TreeApiError',
        status: 429,
      });

      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new Error('Failed to fetch')) as unknown as typeof fetch;

      await expect(
        claimTreeOwnership('treeSlug_1234567', 'ownerSecret_0123456789ABCDEF'),
      ).rejects.toThrow(TreeApiError);
    });
  });
});
