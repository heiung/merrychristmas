import { z } from 'zod';
import type { TemplateId } from './letterValidation';
import {
  computeUnlockAtUtc,
  isValidTimeZone,
  validateUnlockDate,
} from './treeDates';

export const TREE_LIMITS = {
  ownerNameMin: 1,
  ownerNameMax: 60,
  greetingMax: 300,
  capacity: 14,
  wishesPerDevice: 2,
} as const;

export const TREE_SLUG_REGEX = /^[A-Za-z0-9_-]{12,32}$/;
export const OWNER_SECRET_REGEX = /^[A-Za-z0-9_-]{22,128}$/;

export interface CreateTreeInput {
  ownerName: string;
  greeting?: string;
  unlockDate: string;
  timeZone: string;
}

export interface ValidatedCreateTreeInput {
  ownerName: string;
  greeting: string;
  unlockDate: string;
  timeZone: string;
  unlockAt: string;
}

export interface TreeSummary {
  slug: string;
  ownerName: string;
  greeting: string;
  unlockDate: string;
  ownerTimezone: string;
  unlockAt: string;
  createdAt: string;
}

export interface CreateTreeResponse {
  tree: TreeSummary;
  ownerSecret: string;
}

export type TreeViewerRole = 'owner' | 'guest';

/**
 * Public envelope metadata returned by `GET /api/trees/:slug`.
 * Never includes wish body or device hash.
 */
export interface TreeWishEnvelope {
  id: string;
  slot: number;
  guestName: string | null;
  template: TemplateId;
  createdAt: string;
  /** Present only for Owner when `unlocked === true` (Ticket 09). */
  read?: boolean;
}

export interface GetTreeResponse {
  tree: TreeSummary;
  wishes: TreeWishEnvelope[];
  capacity: number;
  viewer: TreeViewerRole;
  unlocked: boolean;
  unlockAt: string;
  serverNow: string;
  /** Count of wishes already submitted by the current device for this tree (Ticket 08). */
  guestWishesUsed?: number;
}

export interface GetMyTreesResponse {
  trees: TreeSummary[];
}

export type CreateTreeFieldName = 'ownerName' | 'greeting' | 'unlockDate' | 'timeZone';

export type ValidateCreateTreeResult =
  | { success: true; data: ValidatedCreateTreeInput }
  | {
      success: false;
      error: string;
      fieldErrors: Partial<Record<CreateTreeFieldName, string[]>>;
    };

/**
 * Normalize Unicode NFC (preserving Vietnamese diacritics), strip ASCII control chars,
 * strip angle brackets, collapse internal whitespace, and trim. Does NOT silently truncate
 * so schema max-length checks reject oversized input with clear error messages.
 */
export function sanitizeTreeSingleLine(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeTreeMultiline(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

export const createTreeSchema = z.object({
  ownerName: z
    .string({
      required_error: 'Vui lòng nhập tên của bạn.',
      invalid_type_error: 'Tên của bạn không hợp lệ.',
    })
    .transform((value) => sanitizeTreeSingleLine(value))
    .refine((value) => value.length >= TREE_LIMITS.ownerNameMin, {
      message: 'Vui lòng nhập tên của bạn.',
    })
    .refine((value) => value.length <= TREE_LIMITS.ownerNameMax, {
      message: `Tên của bạn tối đa ${TREE_LIMITS.ownerNameMax} ký tự.`,
    }),
  greeting: z
    .string({ invalid_type_error: 'Lời nhắn không hợp lệ.' })
    .optional()
    .default('')
    .transform((value) => sanitizeTreeMultiline(value))
    .refine((value) => value.length <= TREE_LIMITS.greetingMax, {
      message: `Lời nhắn tối đa ${TREE_LIMITS.greetingMax} ký tự.`,
    }),
  unlockDate: z
    .string({
      required_error: 'Vui lòng chọn ngày mở.',
      invalid_type_error: 'Ngày mở không hợp lệ.',
    })
    .transform((value) => value.trim()),
  timeZone: z
    .string({
      required_error: 'Múi giờ không hợp lệ.',
      invalid_type_error: 'Múi giờ không hợp lệ.',
    })
    .transform((value) => value.trim())
    .refine((value) => isValidTimeZone(value), {
      message: 'Múi giờ không hợp lệ.',
    }),
});

export function validateCreateTreeInput(
  raw: unknown,
  now: Date,
): ValidateCreateTreeResult {
  const parsed = createTreeSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors as Partial<
      Record<CreateTreeFieldName, string[]>
    >;
    const firstIssue = parsed.error.issues[0];
    return {
      success: false,
      error: firstIssue?.message ?? 'Thông tin tạo cây chưa hợp lệ.',
      fieldErrors,
    };
  }

  const { ownerName, greeting, unlockDate, timeZone } = parsed.data;
  const dateCheck = validateUnlockDate(unlockDate, now, timeZone);
  if (!dateCheck.ok) {
    return {
      success: false,
      error: dateCheck.message,
      fieldErrors: {
        unlockDate: [dateCheck.message],
      },
    };
  }

  const unlockAt = computeUnlockAtUtc(dateCheck.value, timeZone).toISOString();

  return {
    success: true,
    data: {
      ownerName,
      greeting,
      unlockDate: dateCheck.value,
      timeZone,
      unlockAt,
    },
  };
}
