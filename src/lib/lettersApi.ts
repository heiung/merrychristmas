import {
  createLetterSchema,
  isValidTemplateId,
  LETTER_LIMITS,
  type CreateLetterInput,
  type LetterRecord,
  SLUG_REGEX,
} from '../../shared/letterValidation';
import { SAMPLE_LETTERS } from '../data/sampleLetters';

const LOCAL_STORAGE_KEY = 'noel-tree-local-letters';
const MAX_SAVED_LETTERS = 50;
const REQUEST_TIMEOUT_MS = 12_000;
const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
const IS_STATIC_DEMO = import.meta.env.VITE_DEMO_STATIC === 'true';

export class LetterApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'LetterApiError';
    this.status = status;
  }
}

function isValidLetterRecord(value: unknown): value is LetterRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.slug !== 'string' || !SLUG_REGEX.test(candidate.slug)) return false;
  if (typeof candidate.sender !== 'string' || candidate.sender.trim().length < 1 || candidate.sender.length > LETTER_LIMITS.senderMax) return false;
  if (typeof candidate.recipient !== 'string' || candidate.recipient.trim().length < 1 || candidate.recipient.length > LETTER_LIMITS.recipientMax) return false;
  if (typeof candidate.body !== 'string' || candidate.body.trim().length < 1 || candidate.body.length > LETTER_LIMITS.bodyMax) return false;
  if (!isValidTemplateId(candidate.template)) return false;
  if (typeof candidate.created_at !== 'string' || Number.isNaN(Date.parse(candidate.created_at))) return false;
  return true;
}

function generateLocalSlug(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fetchWithTimeout(input: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function loadSavedLetters(): LetterRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is LetterRecord => isValidLetterRecord(item))
      .map((item) => ({
        slug: item.slug,
        sender: item.sender,
        recipient: item.recipient,
        body: item.body,
        template: item.template,
        created_at: item.created_at,
      }))
      .slice(0, MAX_SAVED_LETTERS);
  } catch {
    return [];
  }
}

export function saveLocalLetter(letter: LetterRecord): void {
  if (typeof window === 'undefined' || letter.isSample) return;
  if (!isValidLetterRecord(letter)) return;
  try {
    const existing = loadSavedLetters().filter((item) => item.slug !== letter.slug);
    const sanitized: LetterRecord = {
      slug: letter.slug,
      sender: letter.sender,
      recipient: letter.recipient,
      body: letter.body,
      template: letter.template,
      created_at: letter.created_at,
    };
    const next = [sanitized, ...existing].slice(0, MAX_SAVED_LETTERS);
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage quota full or disabled; fail silently without disrupting UX
  }
}

export function buildShareUrl(slug: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${BASE_PREFIX}/thu/${encodeURIComponent(slug)}`;
}

export async function createLetter(input: CreateLetterInput): Promise<LetterRecord> {
  const validation = createLetterSchema.safeParse(input);
  if (!validation.success) {
    const firstIssue = validation.error.issues[0];
    throw new LetterApiError(
      firstIssue?.message ?? 'Thông tin lá thư chưa hợp lệ. Vui lòng kiểm tra lại.',
      400
    );
  }

  const sanitizedInput = validation.data;

  const fallbackLocal = (): LetterRecord => {
    const localLetter: LetterRecord = {
      slug: generateLocalSlug(),
      sender: sanitizedInput.sender,
      recipient: sanitizedInput.recipient,
      body: sanitizedInput.body,
      template: sanitizedInput.template,
      created_at: new Date().toISOString(),
    };
    saveLocalLetter(localLetter);
    return localLetter;
  };

  if (IS_STATIC_DEMO) {
    return fallbackLocal();
  }

  let response: Response;
  try {
    response = await fetchWithTimeout('/api/letters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sanitizedInput),
    });
  } catch {
    // Network unreachable or static deploy without API endpoint
    return fallbackLocal();
  }

  if (response.status === 404 || response.status === 405 || response.status === 503) {
    // Static host or unconfigured backend — preserve seamless end-to-end UX locally
    return fallbackLocal();
  }

  if (!response.ok) {
    let message = 'Không thể gửi lá thư lúc này. Vui lòng thử lại sau.';
    try {
      const errData = (await response.json()) as { error?: unknown };
      if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
        message = errData.error.trim();
      }
    } catch {
      // Keep default Vietnamese message
    }
    throw new LetterApiError(message, response.status);
  }

  let data: { letter?: unknown };
  try {
    data = (await response.json()) as { letter?: unknown };
  } catch {
    throw new LetterApiError('Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.', 502);
  }

  if (!isValidLetterRecord(data.letter)) {
    throw new LetterApiError('Dữ liệu lá thư trả về không hợp lệ. Vui lòng thử lại.', 502);
  }

  saveLocalLetter(data.letter);
  return data.letter;
}

export async function fetchLetterBySlug(slug: string): Promise<LetterRecord | null> {
  const normalized = slug.trim();
  if (!normalized) return null;

  const sample = SAMPLE_LETTERS.find((item) => item.slug === normalized);
  if (sample) return sample;

  const local = loadSavedLetters().find((item) => item.slug === normalized);
  if (local) return local;

  if (!SLUG_REGEX.test(normalized)) return null;

  if (IS_STATIC_DEMO) return null;

  try {
    const response = await fetchWithTimeout(`/api/letters/${encodeURIComponent(normalized)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) return null;

    const data = (await response.json()) as { letter?: unknown };
    if (!isValidLetterRecord(data.letter)) return null;

    saveLocalLetter(data.letter);
    return data.letter;
  } catch {
    return null;
  }
}
