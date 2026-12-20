import { describe, expect, it } from 'vitest';
import type { TreeEnvelopeItem } from '../../src/types/scene';
import {
  buildFallbackEnvelopeItems,
  getFallbackStageNotice,
} from '../../src/lib/noWebglFallback';

function makeEnvelope(
  overrides: Partial<TreeEnvelopeItem> & { id: string; slot: number },
): TreeEnvelopeItem {
  return {
    senderName: 'Minh Anh',
    recipientName: 'Bảo Khang',
    template: 'velvet-red',
    ...overrides,
  };
}

describe('noWebglFallback helpers', () => {
  it('orders envelopes by fixed slot, maps anonymous senders to "Một người bí mật", includes Mẫu giấy names, and preserves unread/read/sealed tri-state', () => {
    const input: TreeEnvelopeItem[] = [
      makeEnvelope({
        id: 'w-anon',
        slot: 3,
        senderName: null,
        template: 'snowfall',
        unread: true,
      }),
      makeEnvelope({
        id: 'w-read',
        slot: 0,
        senderName: '  Ba\u0309o Kha\u0301ng ',
        template: 'kraft',
        unread: false,
      }),
      makeEnvelope({
        id: 'w-sealed',
        slot: 1,
        senderName: 'Thanh Thảo',
        template: 'forest-green',
        unread: undefined,
      }),
      // Invalid & duplicate slots must be excluded just like in the 3D scene
      makeEnvelope({ id: 'w-dup-slot', slot: 1, senderName: 'Trùng chỗ', template: 'parchment' }),
      makeEnvelope({ id: 'w-overflow', slot: 14, senderName: 'Ngoài giới hạn', template: 'ivory-gold' }),
    ];

    const items = buildFallbackEnvelopeItems(input);

    expect(items.map((item) => item.envelope.id)).toEqual(['w-read', 'w-sealed', 'w-anon']);

    expect(items[0]).toMatchObject({
      senderDisplay: 'Bảo Kháng',
      templateName: 'Kraft Vintage',
      status: 'read',
      isUnread: false,
    });
    expect(items[0].swatchGradient).toBeTruthy();
    expect(items[0].waxColor).toBeTruthy();

    expect(items[1]).toMatchObject({
      senderDisplay: 'Thanh Thảo',
      templateName: 'Xanh Rừng',
      status: 'sealed',
      isUnread: false,
    });

    expect(items[2]).toMatchObject({
      senderDisplay: 'Một người bí mật',
      templateName: 'Họa Tiết Tuyết',
      status: 'unread',
      isUnread: true,
    });
  });

  it('provides clear Vietnamese 2D mode labels for unsupported and context-lost states without legacy phrasing', () => {
    const unsupported = getFallbackStageNotice('unsupported');
    const contextLost = getFallbackStageNotice('context-lost');

    expect(unsupported).toContain('2D');
    expect(contextLost).toContain('2D');
    expect(unsupported).not.toBe(contextLost);
    expect(unsupported.toLowerCase()).not.toContain('danh sách thư');
    expect(contextLost.toLowerCase()).not.toContain('danh sách thư');
  });
});
