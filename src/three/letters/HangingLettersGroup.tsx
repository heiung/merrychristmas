import { useEffect } from 'react';
import type { LetterRecord } from '../../../shared/letterValidation';
import type { ActiveLetterPlacement, BranchAnchor } from '../../types/scene';
import { Envelope3D } from './Envelope3D';
import { disposeEnvelopeTextureCache } from './envelopeTextures';

export interface HangingLettersGroupProps {
  placements: ActiveLetterPlacement[];
  hoveredSlug: string | null;
  openingSlug: string | null;
  reducedMotion: boolean;
  onHoverChange: (letter: LetterRecord | null) => void;
  onSelect: (placement: ActiveLetterPlacement) => void;
  onOpenComplete: (slug: string) => void;
}

/**
 * Pure placement helper assigning letters to pine bough anchors:
 * 1. `highlightedSlug` (if present) claims `anchors[0]` (hero front-right slot).
 * 2. User-created non-sample letters occupy the next best front-visible anchors.
 * 3. Remaining letters fill the remaining anchors up to `anchors.length`.
 */
export function assignLettersToAnchors(
  letters: LetterRecord[],
  anchors: BranchAnchor[],
  highlightedSlug: string | null,
): ActiveLetterPlacement[] {
  if (anchors.length === 0 || letters.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const uniqueLetters: LetterRecord[] = [];
  for (let i = 0; i < letters.length; i++) {
    const letter = letters[i];
    if (!seen.has(letter.slug)) {
      seen.add(letter.slug);
      uniqueLetters.push(letter);
    }
  }

  const highlighted: LetterRecord[] = [];
  const userCreated: LetterRecord[] = [];
  const samples: LetterRecord[] = [];

  for (let i = 0; i < uniqueLetters.length; i++) {
    const letter = uniqueLetters[i];
    if (highlightedSlug && letter.slug === highlightedSlug) {
      highlighted.push(letter);
    } else if (!letter.isSample) {
      userCreated.push(letter);
    } else {
      samples.push(letter);
    }
  }

  const ordered = [...highlighted, ...userCreated, ...samples];
  const count = Math.min(ordered.length, anchors.length);
  const placements: ActiveLetterPlacement[] = [];

  for (let i = 0; i < count; i++) {
    const letter = ordered[i];
    placements.push({
      letter,
      anchor: anchors[i],
      isHighlighted: Boolean(highlightedSlug && letter.slug === highlightedSlug),
    });
  }

  return placements;
}

export function HangingLettersGroup({
  placements,
  hoveredSlug,
  openingSlug,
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
          key={placement.letter.slug}
          placement={placement}
          isHovered={hoveredSlug === placement.letter.slug}
          isOpening={openingSlug === placement.letter.slug}
          reducedMotion={reducedMotion}
          onHoverChange={onHoverChange}
          onSelect={onSelect}
          onOpenComplete={() => onOpenComplete(placement.letter.slug)}
        />
      ))}
    </group>
  );
}
