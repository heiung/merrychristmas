import { z } from 'zod';
import { isValidTemplateId, TEMPLATE_IDS, type TemplateId } from './templates.js';

export { isValidTemplateId, TEMPLATE_IDS, type TemplateId };
import {
  computeUnlockAtUtc,
  isValidTimeZone,
  validateUnlockDate,
} from './treeDates.js';

export const TREE_LIMITS = {
  ownerNameMin: 1,
  ownerNameMax: 60,
  greetingMax: 300,
  guestNameMin: 1,
  guestNameMax: 60,
  wishBodyMin: 1,
  wishBodyMax: 5000,
  capacity: 14,
  wishesPerDevice: 2,
} as const;

/**
 * Counts Unicode code points so TS validation matches Postgres `char_length()`
 * identically for Vietnamese diacritics and astral-plane emoji.
 */
export function countUnicodeChars(value: string): number {
  return Array.from(value).length;
}

export const TREE_SLUG_REGEX = /^[A-Za-z0-9_-]{12,32}$/;
export const OWNER_SECRET_REGEX = /^[A-Za-z0-9_-]{22,128}$/;
export const WISH_ID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export interface CreateWishInput {
  guestName?: string | null;
  anonymous?: boolean;
  body: string;
  template: TemplateId;
}

export interface ValidatedCreateWishInput {
  guestName: string | null;
  body: string;
  template: TemplateId;
}

export interface CreateWishResponse {
  wish: TreeWishEnvelope;
  /** Present when per-device wish tracking is active (Ticket 08). */
  guestWishesUsed?: number;
}

/**
 * Full wish content returned strictly to the Tree's Owner from Unlock time onward
 * via `GET /api/trees/:slug/wishes/:id`. Never includes `device_hash`.
 */
export interface TreeWishContent {
  id: string;
  slot: number;
  guestName: string | null;
  body: string;
  template: TemplateId;
  createdAt: string;
  readAt: string;
}

export interface ReadWishResponse {
  wish: TreeWishContent;
}

export type CreateWishFieldName = 'guestName' | 'body' | 'template';

export type ValidateCreateWishResult =
  | { success: true; data: ValidatedCreateWishInput }
  | {
      success: false;
      error: string;
      fieldErrors: Partial<Record<CreateWishFieldName, string[]>>;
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

export const createWishSchema = z
  .object({
    guestName: z
      .union([z.string(), z.null()], {
        errorMap: () => ({ message: 'Tên của bạn không hợp lệ.' }),
      })
      .optional(),
    anonymous: z
      .boolean({ invalid_type_error: 'Lựa chọn ẩn danh không hợp lệ.' })
      .optional(),
    body: z
      .string({
        required_error: 'Viết đôi dòng lời chúc trước đã.',
        invalid_type_error: 'Lời chúc không hợp lệ.',
      })
      .transform((value) => sanitizeTreeMultiline(value)),
    template: z.enum(TEMPLATE_IDS, {
      errorMap: () => ({
        message: 'Mẫu giấy không hợp lệ. Vui lòng chọn lại một trong 6 mẫu.',
      }),
    }),
  })
  .superRefine((data, ctx) => {
    const isAnonymous =
      data.anonymous === true ||
      (data.anonymous === undefined && data.guestName === null);

    if (!isAnonymous) {
      if (typeof data.guestName !== 'string') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['guestName'],
          message: 'Nhập tên hoặc chọn ẩn danh nhé.',
        });
      } else {
        const sanitizedName = sanitizeTreeSingleLine(data.guestName);
        const nameLen = countUnicodeChars(sanitizedName);
        if (nameLen < TREE_LIMITS.guestNameMin) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['guestName'],
            message: 'Nhập tên hoặc chọn ẩn danh nhé.',
          });
        } else if (nameLen > TREE_LIMITS.guestNameMax) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['guestName'],
            message: `Tên của bạn tối đa ${TREE_LIMITS.guestNameMax} ký tự.`,
          });
        }
      }
    }

    const bodyLen = countUnicodeChars(data.body);
    if (bodyLen < TREE_LIMITS.wishBodyMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['body'],
        message: 'Viết đôi dòng lời chúc trước đã.',
      });
    } else if (bodyLen > TREE_LIMITS.wishBodyMax) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['body'],
        message: `Lời chúc tối đa ${TREE_LIMITS.wishBodyMax} ký tự.`,
      });
    }
  })
  .transform((data): ValidatedCreateWishInput => {
    const isAnonymous =
      data.anonymous === true ||
      (data.anonymous === undefined && data.guestName === null);

    return {
      guestName: isAnonymous ? null : sanitizeTreeSingleLine(data.guestName ?? ''),
      body: data.body,
      template: data.template,
    };
  });

export function validateCreateWishInput(raw: unknown): ValidateCreateWishResult {
  const parsed = createWishSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors as Partial<
      Record<CreateWishFieldName, string[]>
    >;
    const firstIssue = parsed.error.issues[0];
    return {
      success: false,
      error: firstIssue?.message ?? 'Thông tin lời chúc chưa hợp lệ.',
      fieldErrors,
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
}
