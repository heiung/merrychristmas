import { describe, expect, it } from 'vitest';
import type { BranchAnchor, TreeEnvelopeItem } from '../../src/types/scene';
import {
  ANONYMOUS_SENDER_LABEL,
  TREE_SLOT_COUNT,
} from '../../src/types/scene';
import {
  findAnchorForSlot,
  getEnvelopeButtonLabel,
  getEnvelopeSenderDisplay,
  orderEnvelopesBySlot,
  placeEnvelopesInSlots,
} from '../../src/three/letters/envelopeSlots';

function makeAnchors(count = 14): BranchAnchor[] {
  return Array.from({ length: count }, (_, id) => ({
    id,
    position: [id, 2 + id, -id] as [number, number, number],
    outwardDir: [0, 0, 1] as [number, number, number],
    tierIndex: id,
  }));
}

function makeEnvelope(overrides: Partial<TreeEnvelopeItem> & { id: string; slot: number }): TreeEnvelopeItem {
  return {
    senderName: 'Minh Thư',
    recipientName: 'Hoàng Nam',
    template: 'velvet-red',
    ...overrides,
  };
}

describe('envelopeSlots', () => {
  describe('placeEnvelopesInSlots', () => {
    it('places each envelope strictly on the anchor matching envelope.slot rather than array index', () => {
      const anchors = makeAnchors(14);
      const envelopes: TreeEnvelopeItem[] = [
        makeEnvelope({ id: 'env-a', slot: 7, senderName: 'Bảo Khang' }),
        makeEnvelope({ id: 'env-b', slot: 2, senderName: null }),
        makeEnvelope({ id: 'env-c', slot: 13, senderName: 'Thanh Thảo' }),
      ];

      const placements = placeEnvelopesInSlots(envelopes, anchors);

      expect(placements).toHaveLength(3);
      // Deterministic ascending slot order
      expect(placements.map((p) => p.envelope.id)).toEqual(['env-b', 'env-a', 'env-c']);
      expect(placements[0].anchor.id).toBe(2);
      expect(placements[0].anchor.position).toEqual([2, 4, -2]);
      expect(placements[1].anchor.id).toBe(7);
      expect(placements[1].anchor.position).toEqual([7, 9, -7]);
      expect(placements[2].anchor.id).toBe(13);
      expect(placements[2].anchor.position).toEqual([13, 15, -13]);
    });

    it('keeps existing envelopes in their exact slots and positions when new envelopes are added', () => {
      const anchors = makeAnchors(14);
      const existingA = makeEnvelope({ id: 'wish-1', slot: 3, senderName: 'An' });
      const existingB = makeEnvelope({ id: 'wish-2', slot: 8, senderName: 'Bình' });

      const before = placeEnvelopesInSlots([existingA, existingB], anchors);
      const beforeMap = new Map(before.map((p) => [p.envelope.id, p.anchor]));

      const incomingFront = makeEnvelope({ id: 'wish-3', slot: 0, senderName: 'Chi' });
      const incomingMiddle = makeEnvelope({ id: 'wish-4', slot: 5, senderName: null });

      // Whether new envelopes are prepended or appended, existing envelopes never move
      const afterPrepend = placeEnvelopesInSlots(
        [incomingFront, incomingMiddle, existingA, existingB],
        anchors,
      );
      const afterAppend = placeEnvelopesInSlots(
        [existingA, existingB, incomingFront, incomingMiddle],
        anchors,
      );

      for (const result of [afterPrepend, afterAppend]) {
        expect(result).toHaveLength(4);
        const byId = new Map(result.map((p) => [p.envelope.id, p.anchor]));
        expect(byId.get('wish-1')).toBe(beforeMap.get('wish-1'));
        expect(byId.get('wish-1')?.id).toBe(3);
        expect(byId.get('wish-2')).toBe(beforeMap.get('wish-2'));
        expect(byId.get('wish-2')?.id).toBe(8);
        expect(byId.get('wish-3')?.id).toBe(0);
        expect(byId.get('wish-4')?.id).toBe(5);
      }
    });

    it('caps rendered envelopes at 14 and ignores any envelopes beyond slot 13', () => {
      expect(TREE_SLOT_COUNT).toBe(14);
      const anchors = makeAnchors(14);
      const envelopes = Array.from({ length: 18 }, (_, i) =>
        makeEnvelope({ id: `wish-${i}`, slot: i, senderName: `Khách ${i}` }),
      );

      const placements = placeEnvelopesInSlots(envelopes, anchors);

      expect(placements).toHaveLength(14);
      expect(placements.map((p) => p.anchor.id)).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
      ]);
      expect(placements.find((p) => p.envelope.id === 'wish-14')).toBeUndefined();
      expect(placements.find((p) => p.envelope.id === 'wish-17')).toBeUndefined();
    });

    it('also caps at 14 even if more than 14 anchors are supplied', () => {
      const oversizedAnchors = makeAnchors(20);
      const envelopes = Array.from({ length: 16 }, (_, i) =>
        makeEnvelope({ id: `wish-${i}`, slot: i }),
      );

      const placements = placeEnvelopesInSlots(envelopes, oversizedAnchors);
      expect(placements).toHaveLength(14);
      expect(placements[placements.length - 1].anchor.id).toBe(13);
    });

    it('ignores invalid slots (negative, non-integer, NaN, Infinity, or missing anchor)', () => {
      const partialAnchors = makeAnchors(6); // only slots 0..5 exist
      const envelopes: TreeEnvelopeItem[] = [
        makeEnvelope({ id: 'neg', slot: -1 }),
        makeEnvelope({ id: 'float', slot: 1.5 }),
        makeEnvelope({ id: 'nan', slot: Number.NaN }),
        makeEnvelope({ id: 'inf', slot: Number.POSITIVE_INFINITY }),
        makeEnvelope({ id: 'missing-anchor', slot: 10 }),
        makeEnvelope({ id: 'valid-0', slot: 0 }),
        makeEnvelope({ id: 'valid-5', slot: 5 }),
      ];

      const placements = placeEnvelopesInSlots(envelopes, partialAnchors);

      expect(placements.map((p) => p.envelope.id)).toEqual(['valid-0', 'valid-5']);
    });

    it('ignores duplicate slots without displacing the first envelope in that slot', () => {
      const anchors = makeAnchors(14);
      const first = makeEnvelope({ id: 'first', slot: 4, senderName: 'Người đầu tiên' });
      const duplicateSlot = makeEnvelope({ id: 'second', slot: 4, senderName: 'Người trùng chỗ' });
      const other = makeEnvelope({ id: 'third', slot: 6, senderName: 'Người khác' });

      const placements = placeEnvelopesInSlots([first, duplicateSlot, other], anchors);

      expect(placements).toHaveLength(2);
      expect(placements[0].envelope.id).toBe('first');
      expect(placements[0].anchor.id).toBe(4);
      expect(placements[1].envelope.id).toBe('third');
      expect(placements[1].anchor.id).toBe(6);
    });

    it('ignores duplicate envelope IDs so keys remain unique', () => {
      const anchors = makeAnchors(14);
      const first = makeEnvelope({ id: 'same-id', slot: 1 });
      const second = makeEnvelope({ id: 'same-id', slot: 2 });

      const placements = placeEnvelopesInSlots([first, second], anchors);

      expect(placements).toHaveLength(1);
      expect(placements[0].anchor.id).toBe(1);
    });

    it('returns an empty list when either envelopes or anchors is empty', () => {
      expect(placeEnvelopesInSlots([], makeAnchors(14))).toEqual([]);
      expect(placeEnvelopesInSlots([makeEnvelope({ id: 'a', slot: 0 })], [])).toEqual([]);
    });
  });

  describe('orderEnvelopesBySlot', () => {
    it('returns valid envelopes in deterministic ascending slot order (0..13) without needing 3D anchors', () => {
      const envelopes: TreeEnvelopeItem[] = [
        makeEnvelope({ id: 'slot-13', slot: 13 }),
        makeEnvelope({ id: 'neg', slot: -1 }),
        makeEnvelope({ id: 'overflow', slot: 14 }),
        makeEnvelope({ id: 'slot-2-first', slot: 2 }),
        makeEnvelope({ id: 'slot-2-dup', slot: 2 }),
        makeEnvelope({ id: 'slot-0', slot: 0 }),
        makeEnvelope({ id: 'slot-0', slot: 5 }),
      ];

      const ordered = orderEnvelopesBySlot(envelopes);
      expect(ordered.map((e) => ({ id: e.id, slot: e.slot }))).toEqual([
        { id: 'slot-0', slot: 0 },
        { id: 'slot-2-first', slot: 2 },
        { id: 'slot-13', slot: 13 },
      ]);
    });
  });

  describe('findAnchorForSlot', () => {
    it('returns the matching anchor for a valid slot and null otherwise', () => {
      const anchors = makeAnchors(14);
      expect(findAnchorForSlot(0, anchors)?.id).toBe(0);
      expect(findAnchorForSlot(13, anchors)?.id).toBe(13);
      expect(findAnchorForSlot(-1, anchors)).toBeNull();
      expect(findAnchorForSlot(14, anchors)).toBeNull();
      expect(findAnchorForSlot(2.5, anchors)).toBeNull();
      expect(findAnchorForSlot(0, [])).toBeNull();
    });
  });

  describe('sender display and keyboard button labels', () => {
    it('formats anonymous or blank sender names as "Một người bí mật"', () => {
      expect(ANONYMOUS_SENDER_LABEL).toBe('Một người bí mật');
      expect(getEnvelopeSenderDisplay(null)).toBe('Một người bí mật');
      expect(getEnvelopeSenderDisplay(undefined)).toBe('Một người bí mật');
      expect(getEnvelopeSenderDisplay('   ')).toBe('Một người bí mật');
      expect(getEnvelopeSenderDisplay('  Ba\u0309o Kha\u0301ng  ')).toBe('Bảo Kháng');
    });

    it('builds clear Vietnamese button labels with sender name and optional unread indicator', () => {
      const named = makeEnvelope({ id: 'e1', slot: 0, senderName: 'Bảo Khang' });
      const anonymous = makeEnvelope({ id: 'e2', slot: 1, senderName: null });
      const unread = makeEnvelope({ id: 'e3', slot: 2, senderName: 'Thanh Thảo', unread: true });

      expect(getEnvelopeButtonLabel(named)).toBe('Mở phong bì từ Bảo Khang');
      expect(getEnvelopeButtonLabel(anonymous)).toBe('Mở phong bì từ Một người bí mật');
      expect(getEnvelopeButtonLabel(unread)).toBe('Mở phong bì từ Thanh Thảo (Chưa đọc)');
    });
  });
});
