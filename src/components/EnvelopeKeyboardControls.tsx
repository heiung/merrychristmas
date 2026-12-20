import { LETTER_TEMPLATES } from '../data/templates';
import type { EnvelopePlacement, TreeEnvelopeItem } from '../types/scene';
import { getEnvelopeButtonLabel } from '../three/letters/envelopeSlots';

export interface EnvelopeKeyboardControlsProps {
  placements: readonly EnvelopePlacement[];
  onSelect: (placement: EnvelopePlacement) => void;
  onFocusChange?: (envelope: TreeEnvelopeItem | null) => void;
}

/**
 * Keyboard & screen-reader companion controls for mounted 3D hanging envelopes.
 * Each button stays visually hidden until focused, then appears as a Variant A
 * crimson/ivory pill while also signaling the 3D scene to highlight its envelope.
 */
export function EnvelopeKeyboardControls({
  placements,
  onSelect,
  onFocusChange,
}: EnvelopeKeyboardControlsProps) {
  if (placements.length === 0) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Các phong bì treo trên cây"
      data-testid="envelope-keyboard-controls"
      className="pointer-events-none fixed inset-x-0 top-[max(5.25rem,calc(env(safe-area-inset-top,0px)+4.5rem))] z-30 flex justify-center px-4"
    >
      {placements.map((placement) => {
        const { envelope } = placement;
        const tpl = LETTER_TEMPLATES[envelope.template];
        return (
          <button
            key={envelope.id}
            type="button"
            data-envelope-id={envelope.id}
            data-envelope-slot={envelope.slot}
            data-envelope-unread={envelope.unread ? 'true' : 'false'}
            className="envelope-kbd-btn"
            onClick={() => onSelect(placement)}
            onFocus={() => onFocusChange?.(envelope)}
            onBlur={() => onFocusChange?.(null)}
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-[#A81624]/30"
              style={{ backgroundColor: tpl.waxColor }}
            />
            <span className="truncate">{getEnvelopeButtonLabel(envelope)}</span>
          </button>
        );
      })}
    </div>
  );
}
