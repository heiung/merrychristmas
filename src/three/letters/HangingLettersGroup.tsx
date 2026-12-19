import { useEffect } from 'react';
import type { EnvelopePlacement, TreeEnvelopeItem } from '../../types/scene';
import { Envelope3D } from './Envelope3D';
import { disposeEnvelopeTextureCache } from './envelopeTextures';

export { placeEnvelopesInSlots } from './envelopeSlots';

export interface HangingLettersGroupProps {
  placements: EnvelopePlacement[];
  hoveredEnvelopeId: string | null;
  focusedEnvelopeId?: string | null;
  openingEnvelopeId: string | null;
  reducedMotion: boolean;
  onHoverChange: (envelope: TreeEnvelopeItem | null) => void;
  onSelect: (placement: EnvelopePlacement) => void;
  onOpenComplete: (envelopeId: string) => void;
}

export function HangingLettersGroup({
  placements,
  hoveredEnvelopeId,
  focusedEnvelopeId = null,
  openingEnvelopeId,
  reducedMotion,
  onHoverChange,
  onSelect,
  onOpenComplete,
}: HangingLettersGroupProps) {
  useEffect(() => {
    return () => {
      disposeEnvelopeTextureCache();
    };
  }, []);

  return (
    <group name="hanging-letters-group">
      {placements.map((placement) => (
        <Envelope3D
          key={placement.envelope.id}
          placement={placement}
          isHovered={hoveredEnvelopeId === placement.envelope.id}
          isFocused={focusedEnvelopeId === placement.envelope.id}
          isOpening={openingEnvelopeId === placement.envelope.id}
          reducedMotion={reducedMotion}
          onHoverChange={onHoverChange}
          onSelect={onSelect}
          onOpenComplete={() => onOpenComplete(placement.envelope.id)}
        />
      ))}
    </group>
  );
}
