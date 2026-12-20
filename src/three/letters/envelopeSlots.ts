import {
  ANONYMOUS_SENDER_LABEL,
  TREE_SLOT_COUNT,
  type BranchAnchor,
  type EnvelopePlacement,
  type TreeEnvelopeItem,
} from '../../types/scene';

export const MAX_ENVELOPE_SLOTS = TREE_SLOT_COUNT;

function normalizeValidSlot(slot: number): number | null {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_ENVELOPE_SLOTS) {
    return null;
  }
  return slot === 0 ? 0 : slot;
}

export function findAnchorForSlot(
  slot: number,
  anchors: readonly BranchAnchor[],
): BranchAnchor | null {
  const validSlot = normalizeValidSlot(slot);
  if (validSlot === null || anchors.length === 0) {
    return null;
  }
  for (let i = 0; i < anchors.length; i += 1) {
    const anchor = anchors[i];
    if (anchor.id === validSlot) {
      return anchor;
    }
  }
  return null;
}

/**
 * Pure fixed-slot ordering for 2D/accessible views when 3D anchors are absent.
 * Enforces the same invariants as `placeEnvelopesInSlots`: valid integer slots
 * in `0..13`, unique IDs and slots (first wins), capped at 14, ascending by slot.
 */
export function orderEnvelopesBySlot(
  envelopes: readonly TreeEnvelopeItem[],
): TreeEnvelopeItem[] {
  if (envelopes.length === 0) {
    return [];
  }

  const bySlot = new Map<number, TreeEnvelopeItem>();
  const seenIds = new Set<string>();

  for (let i = 0; i < envelopes.length; i += 1) {
    const envelope = envelopes[i];
    if (seenIds.has(envelope.id)) {
      continue;
    }

    const validSlot = normalizeValidSlot(envelope.slot);
    if (validSlot === null || bySlot.has(validSlot)) {
      continue;
    }

    seenIds.add(envelope.id);
    bySlot.set(validSlot, envelope);
  }

  return Array.from(bySlot.entries())
    .sort(([slotA], [slotB]) => slotA - slotB)
    .map(([, envelope]) => envelope);
}

/**
 * Pure fixed-slot placement mapping each envelope strictly to `anchors` matching `envelope.slot` (0..13).
 * - Never shifts an existing envelope's branch when new envelopes arrive.
 * - Ignores out-of-range/non-integer slots, missing anchors, duplicate slots (first wins), and duplicate IDs.
 * - Caps total placements at 14 and returns them in deterministic ascending slot order.
 */
export function placeEnvelopesInSlots(
  envelopes: readonly TreeEnvelopeItem[],
  anchors: readonly BranchAnchor[],
): EnvelopePlacement[] {
  if (envelopes.length === 0 || anchors.length === 0) {
    return [];
  }

  const anchorBySlot = new Map<number, BranchAnchor>();
  for (let i = 0; i < anchors.length; i += 1) {
    const anchor = anchors[i];
    const validAnchorSlot = normalizeValidSlot(anchor.id);
    if (validAnchorSlot !== null && !anchorBySlot.has(validAnchorSlot)) {
      anchorBySlot.set(validAnchorSlot, anchor);
    }
  }

  if (anchorBySlot.size === 0) {
    return [];
  }

  const placedBySlot = new Map<number, EnvelopePlacement>();
  const seenIds = new Set<string>();

  for (let i = 0; i < envelopes.length; i += 1) {
    const envelope = envelopes[i];
    if (seenIds.has(envelope.id)) {
      continue;
    }

    const validSlot = normalizeValidSlot(envelope.slot);
    if (validSlot === null || placedBySlot.has(validSlot)) {
      continue;
    }

    const anchor = anchorBySlot.get(validSlot);
    if (!anchor) {
      continue;
    }

    seenIds.add(envelope.id);
    placedBySlot.set(validSlot, { envelope, anchor });
  }

  return Array.from(placedBySlot.entries())
    .sort(([slotA], [slotB]) => slotA - slotB)
    .map(([, placement]) => placement);
}

export function getEnvelopeSenderDisplay(senderName: string | null | undefined): string {
  if (typeof senderName !== 'string') {
    return ANONYMOUS_SENDER_LABEL;
  }
  const clean = senderName.normalize('NFC').trim();
  return clean || ANONYMOUS_SENDER_LABEL;
}

export function getEnvelopeButtonLabel(envelope: TreeEnvelopeItem): string {
  const sender = getEnvelopeSenderDisplay(envelope.senderName);
  return envelope.unread
    ? `Mở phong bì từ ${sender} (Chưa đọc)`
    : `Mở phong bì từ ${sender}`;
}
