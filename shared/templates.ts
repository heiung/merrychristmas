export const TEMPLATE_IDS = [
  'kraft',
  'ivory-gold',
  'snowfall',
  'velvet-red',
  'forest-green',
  'parchment',
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function isValidTemplateId(value: unknown): value is TemplateId {
  return typeof value === 'string' && (TEMPLATE_IDS as readonly string[]).includes(value);
}
