import { describe, expect, it } from 'vitest';
import { isValidTemplateId, TEMPLATE_IDS, type TemplateId } from '../../shared/templates';

describe('shared/templates', () => {
  it('exposes exactly the 6 supported stationery template IDs', () => {
    const expected: readonly TemplateId[] = [
      'kraft',
      'ivory-gold',
      'snowfall',
      'velvet-red',
      'forest-green',
      'parchment',
    ];

    expect(TEMPLATE_IDS).toEqual(expected);
  });

  it('validates template IDs strictly via isValidTemplateId', () => {
    for (const id of [
      'kraft',
      'ivory-gold',
      'snowfall',
      'velvet-red',
      'forest-green',
      'parchment',
    ]) {
      expect(isValidTemplateId(id)).toBe(true);
    }

    expect(isValidTemplateId('unknown')).toBe(false);
    expect(isValidTemplateId('KRAFT')).toBe(false);
    expect(isValidTemplateId('')).toBe(false);
    expect(isValidTemplateId(null)).toBe(false);
    expect(isValidTemplateId(undefined)).toBe(false);
    expect(isValidTemplateId(123)).toBe(false);
    expect(isValidTemplateId({})).toBe(false);
  });
});
