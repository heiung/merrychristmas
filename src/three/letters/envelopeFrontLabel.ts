import type { TemplateId } from '../../../shared/templates';

export const ENVELOPE_FRONT_CACHE_MAX_ENTRIES = 32;
export const ENVELOPE_FRONT_FONT_SIZES = [34, 30, 26, 23, 20] as const;

const DEFAULT_RECIPIENT_FALLBACK = 'Bạn thân yêu';
const DEFAULT_MAX_LABEL_CHARS = 34;

export interface EnvelopeFrontLabelStyle {
  fillStyle: string;
  shadowColor: string;
  isLightInk: boolean;
}

export interface FittedEnvelopeFrontLabel {
  text: string;
  fontSize: number;
}

export interface FitEnvelopeFrontLabelOptions {
  candidateSizes?: readonly number[];
  maxChars?: number;
}

const FRONT_LABEL_STYLES: Record<TemplateId, EnvelopeFrontLabelStyle> = {
  kraft: {
    fillStyle: '#2B180B',
    shadowColor: 'rgba(255, 245, 224, 0.5)',
    isLightInk: false,
  },
  'ivory-gold': {
    fillStyle: '#2E2012',
    shadowColor: 'rgba(255, 252, 244, 0.65)',
    isLightInk: false,
  },
  parchment: {
    fillStyle: '#261408',
    shadowColor: 'rgba(246, 224, 182, 0.5)',
    isLightInk: false,
  },
  snowfall: {
    fillStyle: '#F4FAFF',
    shadowColor: 'rgba(9, 24, 46, 0.72)',
    isLightInk: true,
  },
  'velvet-red': {
    fillStyle: '#FFF3D4',
    shadowColor: 'rgba(28, 3, 7, 0.75)',
    isLightInk: true,
  },
  'forest-green': {
    fillStyle: '#FFF4D8',
    shadowColor: 'rgba(4, 16, 10, 0.75)',
    isLightInk: true,
  },
};

export function normalizeEnvelopeRecipient(recipient: string | null | undefined): string {
  const cleaned = (recipient ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : DEFAULT_RECIPIENT_FALLBACK;
}

/**
 * Formats the front-of-envelope recipient greeting ("Gửi {tên Chủ cây}") per spec §8.
 */
export function formatEnvelopeFrontLabel(
  recipient: string | null | undefined,
  maxChars = DEFAULT_MAX_LABEL_CHARS,
): string {
  const full = `Gửi ${normalizeEnvelopeRecipient(recipient)}`;
  const chars = Array.from(full);
  if (chars.length <= maxChars) {
    return full;
  }
  const safeLimit = Math.max(1, maxChars);
  return `${chars.slice(0, safeLimit).join('').trimEnd()}…`;
}

/**
 * Picks the largest Fraunces font size that fits `maxWidth`, falling back to clean
 * Unicode-safe ellipsis truncation at the smallest candidate size for very long names.
 */
export function fitEnvelopeFrontLabel(
  rawRecipient: string | null | undefined,
  measureWidth: (text: string, fontSize: number) => number,
  maxWidth: number,
  options: FitEnvelopeFrontLabelOptions = {},
): FittedEnvelopeFrontLabel {
  const sizes = options.candidateSizes ?? ENVELOPE_FRONT_FONT_SIZES;
  const maxChars = options.maxChars ?? DEFAULT_MAX_LABEL_CHARS;
  const formatted = formatEnvelopeFrontLabel(rawRecipient, maxChars);

  for (const size of sizes) {
    if (measureWidth(formatted, size) <= maxWidth) {
      return { text: formatted, fontSize: size };
    }
  }

  const smallestSize = sizes[sizes.length - 1] ?? 20;
  const chars = Array.from(formatted.replace(/…$/, ''));

  while (chars.length > 1) {
    chars.pop();
    const candidate = `${chars.join('').trimEnd()}…`;
    if (measureWidth(candidate, smallestSize) <= maxWidth) {
      return { text: candidate, fontSize: smallestSize };
    }
  }

  return { text: '…', fontSize: smallestSize };
}

export function getEnvelopeFrontCacheKey(
  template: TemplateId,
  recipient: string | null | undefined,
): string {
  return `${template}:${normalizeEnvelopeRecipient(recipient)}`;
}

export function getEnvelopeFrontLabelStyle(template: TemplateId): EnvelopeFrontLabelStyle {
  return FRONT_LABEL_STYLES[template];
}

/**
 * Small insertion-ordered LRU cache that invokes `onEvict` whenever an entry is
 * evicted on capacity overflow, overwritten, or cleared (ensuring GPU CanvasTextures
 * are always disposed).
 */
export class BoundedLruCache<V> {
  private readonly entries = new Map<string, V>();
  private readonly maxEntries: number;
  private readonly onEvict: (value: V) => void;

  constructor(maxEntries: number, onEvict: (value: V) => void) {
    this.maxEntries = Math.max(1, maxEntries);
    this.onEvict = onEvict;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return undefined;
    }
    // Refresh recency
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  peek(key: string): V | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: V): void {
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      this.entries.delete(key);
      if (existing !== value) {
        this.onEvict(existing);
      }
    }

    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestValue = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldestValue !== undefined) {
        this.onEvict(oldestValue);
      }
    }

    this.entries.set(key, value);
  }

  forEach(callback: (value: V, key: string) => void): void {
    this.entries.forEach((value, key) => callback(value, key));
  }

  clear(): void {
    this.entries.forEach((value) => this.onEvict(value));
    this.entries.clear();
  }
}
