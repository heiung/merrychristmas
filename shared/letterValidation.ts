import { z } from 'zod';

export const TEMPLATE_IDS = [
  'kraft',
  'ivory-gold',
  'snowfall',
  'velvet-red',
  'forest-green',
  'parchment',
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

export interface LetterRecord {
  slug: string;
  sender: string;
  recipient: string;
  body: string;
  template: TemplateId;
  created_at: string;
  isSample?: boolean;
}

export interface CreateLetterInput {
  sender: string;
  recipient: string;
  body: string;
  template: TemplateId;
}

export const LETTER_LIMITS = {
  senderMax: 60,
  recipientMax: 60,
  bodyMax: 1000,
} as const;

export const SLUG_REGEX = /^[A-Za-z0-9_-]{12,32}$/;

/**
 * Strip ASCII control characters (except optional newline/tab), normalize Unicode NFC
 * so Vietnamese diacritics stay intact and clean, and neutralize angle brackets to prevent
 * accidental HTML interpretation anywhere downstream.
 */
export function sanitizeSingleLine(value: string, maxLen: number): string {
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeBody(value: string, maxLen: number): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeCreateLetterInput(raw: CreateLetterInput): CreateLetterInput {
  return {
    sender: sanitizeSingleLine(raw.sender, LETTER_LIMITS.senderMax),
    recipient: sanitizeSingleLine(raw.recipient, LETTER_LIMITS.recipientMax),
    body: sanitizeBody(raw.body, LETTER_LIMITS.bodyMax),
    template: raw.template,
  };
}

export const createLetterSchema = z.object({
  recipient: z
    .string({ required_error: 'Vui lòng nhập tên người nhận.' })
    .transform((v) => sanitizeSingleLine(v, LETTER_LIMITS.recipientMax))
    .refine((v) => v.length >= 1, {
      message: 'Vui lòng nhập tên người nhận (ít nhất 1 ký tự).',
    })
    .refine((v) => v.length <= LETTER_LIMITS.recipientMax, {
      message: `Tên người nhận tối đa ${LETTER_LIMITS.recipientMax} ký tự.`,
    }),
  sender: z
    .string({ required_error: 'Vui lòng nhập tên người gửi.' })
    .transform((v) => sanitizeSingleLine(v, LETTER_LIMITS.senderMax))
    .refine((v) => v.length >= 1, {
      message: 'Vui lòng nhập tên người gửi (ít nhất 1 ký tự).',
    })
    .refine((v) => v.length <= LETTER_LIMITS.senderMax, {
      message: `Tên người gửi tối đa ${LETTER_LIMITS.senderMax} ký tự.`,
    }),
  body: z
    .string({ required_error: 'Vui lòng viết lời chúc Giáng sinh.' })
    .transform((v) => sanitizeBody(v, LETTER_LIMITS.bodyMax))
    .refine((v) => v.length >= 1, {
      message: 'Vui lòng viết đôi dòng lời chúc trước khi gửi thư.',
    })
    .refine((v) => v.length <= LETTER_LIMITS.bodyMax, {
      message: `Lời chúc tối đa ${LETTER_LIMITS.bodyMax} ký tự.`,
    }),
  template: z.enum(TEMPLATE_IDS, {
    errorMap: () => ({ message: 'Mẫu giấy không hợp lệ. Vui lòng chọn lại một trong 6 mẫu.' }),
  }),
});

export function isValidTemplateId(value: unknown): value is TemplateId {
  return typeof value === 'string' && (TEMPLATE_IDS as readonly string[]).includes(value);
}
