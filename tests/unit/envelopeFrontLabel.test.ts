import { describe, expect, it, vi } from 'vitest';
import { TEMPLATE_IDS } from '../../shared/templates';
import {
  BoundedLruCache,
  ENVELOPE_FRONT_CACHE_MAX_ENTRIES,
  ENVELOPE_FRONT_FONT_SIZES,
  fitEnvelopeFrontLabel,
  formatEnvelopeFrontLabel,
  getEnvelopeFrontCacheKey,
  getEnvelopeFrontLabelStyle,
} from '../../src/three/letters/envelopeFrontLabel';

describe('src/three/letters/envelopeFrontLabel', () => {
  describe('formatEnvelopeFrontLabel', () => {
    it('formats recipient name as "Gửi {tên Chủ cây}" with NFC normalization and collapsed spaces', () => {
      expect(formatEnvelopeFrontLabel('Bảo Khang')).toBe('Gửi Bảo Khang');
      expect(formatEnvelopeFrontLabel('  Ba\u0309o   Kha\u0301ng  ')).toBe('Gửi Bảo Kháng');
      expect(formatEnvelopeFrontLabel('ữ ỡ ặ ẫ')).toBe('Gửi ữ ỡ ặ ẫ');
    });

    it('falls back gracefully when recipient is blank or missing', () => {
      expect(formatEnvelopeFrontLabel('')).toBe('Gửi Bạn thân yêu');
      expect(formatEnvelopeFrontLabel('   ')).toBe('Gửi Bạn thân yêu');
      expect(formatEnvelopeFrontLabel(null)).toBe('Gửi Bạn thân yêu');
      expect(formatEnvelopeFrontLabel(undefined)).toBe('Gửi Bạn thân yêu');
    });

    it('truncates excessively long names cleanly with an ellipsis without splitting Unicode characters', () => {
      const longName = 'Nguyễn Thị Phương Thảo Hiền Diệu Khánh Linh 🎄✨';
      const formatted = formatEnvelopeFrontLabel(longName, 20);
      expect(formatted.startsWith('Gửi ')).toBe(true);
      expect(formatted.endsWith('…')).toBe(true);
      expect(Array.from(formatted).length).toBeLessThanOrEqual(21);
    });
  });

  describe('fitEnvelopeFrontLabel', () => {
    // Simple deterministic width estimator: each character is ~0.58 * fontSize px
    const estimateWidth = (text: string, fontSize: number) => Array.from(text).length * fontSize * 0.58;

    it('picks the largest font size when the label fits comfortably', () => {
      const result = fitEnvelopeFrontLabel('Duy', estimateWidth, 440);
      expect(result.text).toBe('Gửi Duy');
      expect(result.fontSize).toBe(ENVELOPE_FRONT_FONT_SIZES[0]);
    });

    it('steps down font size before truncating for medium-length names', () => {
      const result = fitEnvelopeFrontLabel('Nguyễn Hoàng Minh Anh', estimateWidth, 400);
      expect(result.text).toBe('Gửi Nguyễn Hoàng Minh Anh');
      expect(result.fontSize).toBeLessThan(ENVELOPE_FRONT_FONT_SIZES[0]);
      expect(result.fontSize).toBeGreaterThanOrEqual(
        ENVELOPE_FRONT_FONT_SIZES[ENVELOPE_FRONT_FONT_SIZES.length - 1],
      );
      expect(estimateWidth(result.text, result.fontSize)).toBeLessThanOrEqual(400);
    });

    it('truncates with ellipsis when even the smallest font size overflows maxWidth', () => {
      const veryLong = 'Nguyễn Trần Bảo Ngọc Phương Linh Thảo Vy Minh Khôi Gia Hân';
      const result = fitEnvelopeFrontLabel(veryLong, estimateWidth, 260);
      expect(result.fontSize).toBe(ENVELOPE_FRONT_FONT_SIZES[ENVELOPE_FRONT_FONT_SIZES.length - 1]);
      expect(result.text.startsWith('Gửi ')).toBe(true);
      expect(result.text.endsWith('…')).toBe(true);
      expect(estimateWidth(result.text, result.fontSize)).toBeLessThanOrEqual(260);
    });
  });

  describe('getEnvelopeFrontCacheKey', () => {
    it('keys front textures by "${template}:${recipient}" using normalized recipient text', () => {
      expect(getEnvelopeFrontCacheKey('velvet-red', 'Bảo Khang')).toBe('velvet-red:Bảo Khang');
      expect(getEnvelopeFrontCacheKey('velvet-red', '  Ba\u0309o   Khang ')).toBe(
        'velvet-red:Bảo Khang',
      );
      expect(getEnvelopeFrontCacheKey('kraft', '')).toBe('kraft:Bạn thân yêu');
    });
  });

  describe('getEnvelopeFrontLabelStyle', () => {
    it('provides explicit high-contrast fill and shadow colors for every template', () => {
      for (const template of TEMPLATE_IDS) {
        const style = getEnvelopeFrontLabelStyle(template);
        expect(style.fillStyle).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(style.shadowColor.length).toBeGreaterThan(0);
      }

      // Dark envelopes use light ink; light envelopes use dark ink
      expect(getEnvelopeFrontLabelStyle('velvet-red').isLightInk).toBe(true);
      expect(getEnvelopeFrontLabelStyle('forest-green').isLightInk).toBe(true);
      expect(getEnvelopeFrontLabelStyle('snowfall').isLightInk).toBe(true);
      expect(getEnvelopeFrontLabelStyle('kraft').isLightInk).toBe(false);
      expect(getEnvelopeFrontLabelStyle('ivory-gold').isLightInk).toBe(false);
      expect(getEnvelopeFrontLabelStyle('parchment').isLightInk).toBe(false);
    });
  });

  describe('BoundedLruCache', () => {
    it('caps cached front textures at 32 entries and disposes the oldest evicted entry', () => {
      expect(ENVELOPE_FRONT_CACHE_MAX_ENTRIES).toBe(32);

      const disposed: string[] = [];
      const cache = new BoundedLruCache<{ id: string }>(3, (entry) => {
        disposed.push(entry.id);
      });

      cache.set('k1', { id: 'tex-1' });
      cache.set('k2', { id: 'tex-2' });
      cache.set('k3', { id: 'tex-3' });

      // Access k1 so k2 becomes the least-recently-used entry
      expect(cache.get('k1')).toEqual({ id: 'tex-1' });

      // Adding k4 evicts k2 and invokes dispose callback exactly once
      cache.set('k4', { id: 'tex-4' });
      expect(cache.size).toBe(3);
      expect(cache.get('k2')).toBeUndefined();
      expect(cache.get('k1')).toEqual({ id: 'tex-1' });
      expect(cache.get('k4')).toEqual({ id: 'tex-4' });
      expect(disposed).toEqual(['tex-2']);

      // Clearing disposes every remaining entry
      cache.clear();
      expect(cache.size).toBe(0);
      expect(disposed).toEqual(['tex-2', 'tex-3', 'tex-1', 'tex-4']);
    });

    it('evicts oldest entry when replacing an existing key with a new entry', () => {
      const onEvict = vi.fn();
      const cache = new BoundedLruCache<{ id: string }>(2, onEvict);
      cache.set('a', { id: 'old' });
      cache.set('a', { id: 'new' });
      expect(onEvict).toHaveBeenCalledTimes(1);
      expect(onEvict).toHaveBeenCalledWith({ id: 'old' });
      expect(cache.get('a')).toEqual({ id: 'new' });
    });
  });
});
