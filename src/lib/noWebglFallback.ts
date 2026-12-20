import { LETTER_TEMPLATES } from '../data/templates';
import {
  getEnvelopeSenderDisplay,
  orderEnvelopesBySlot,
} from '../three/letters/envelopeSlots';
import type { TreeEnvelopeItem } from '../types/scene';

export type FallbackReason = 'unsupported' | 'context-lost';

export type FallbackEnvelopeStatus = 'unread' | 'read' | 'sealed';

export interface FallbackEnvelopeCardItem {
  envelope: TreeEnvelopeItem;
  senderDisplay: string;
  templateName: string;
  templateSubtitle: string;
  swatchGradient: string;
  waxColor: string;
  envelopeAccent: string;
  status: FallbackEnvelopeStatus;
  isUnread: boolean;
}

export function buildFallbackEnvelopeItems(
  envelopes: readonly TreeEnvelopeItem[],
): FallbackEnvelopeCardItem[] {
  const ordered = orderEnvelopesBySlot(envelopes);
  return ordered.map((envelope) => {
    const template = LETTER_TEMPLATES[envelope.template];
    const status: FallbackEnvelopeStatus =
      envelope.unread === true ? 'unread' : envelope.unread === false ? 'read' : 'sealed';

    return {
      envelope,
      senderDisplay: getEnvelopeSenderDisplay(envelope.senderName),
      templateName: template.name,
      templateSubtitle: template.subtitle,
      swatchGradient: template.swatchGradient,
      waxColor: template.waxColor,
      envelopeAccent: template.envelopeAccent,
      status,
      isUnread: status === 'unread',
    };
  });
}

export function getFallbackStageNotice(reason: FallbackReason): string {
  return reason === 'context-lost'
    ? 'Chế độ 2D · Cảnh 3D tạm gián đoạn'
    : 'Chế độ 2D · Không cần đồ họa 3D';
}
