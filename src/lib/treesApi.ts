import {
  OWNER_SECRET_REGEX,
  TREE_SLUG_REGEX,
  validateCreateTreeInput,
  type CreateTreeFieldName,
  type CreateTreeInput,
  type CreateTreeResponse,
  type TreeSummary,
} from '../../shared/treeValidation';

const REQUEST_TIMEOUT_MS = 12_000;
const BASE_PREFIX = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '');

export class TreeApiError extends Error {
  readonly status: number;
  readonly fieldErrors?: Partial<Record<CreateTreeFieldName, string[]>>;

  constructor(
    message: string,
    status: number,
    fieldErrors?: Partial<Record<CreateTreeFieldName, string[]>>,
  ) {
    super(message);
    this.name = 'TreeApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function getOrigin(explicitOrigin?: string): string {
  if (explicitOrigin !== undefined) {
    return explicitOrigin.replace(/\/+$/, '');
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export function buildTreePath(slug: string): string {
  return `${BASE_PREFIX}/cay/${encodeURIComponent(slug)}`;
}

export function buildInviteUrl(slug: string, origin?: string): string {
  return `${getOrigin(origin)}${buildTreePath(slug)}`;
}

export function buildOwnerUrl(
  slug: string,
  ownerSecret: string,
  origin?: string,
): string {
  return `${buildInviteUrl(slug, origin)}#chu-cay=${encodeURIComponent(ownerSecret)}`;
}

function isValidTreeSummary(value: unknown): value is TreeSummary {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.slug !== 'string' || !TREE_SLUG_REGEX.test(candidate.slug)) return false;
  if (typeof candidate.ownerName !== 'string' || candidate.ownerName.trim().length < 1) return false;
  if (typeof candidate.greeting !== 'string') return false;
  if (typeof candidate.unlockDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.unlockDate)) {
    return false;
  }
  if (typeof candidate.ownerTimezone !== 'string' || candidate.ownerTimezone.trim().length < 1) {
    return false;
  }
  if (typeof candidate.unlockAt !== 'string' || Number.isNaN(Date.parse(candidate.unlockAt))) {
    return false;
  }
  if (typeof candidate.createdAt !== 'string' || Number.isNaN(Date.parse(candidate.createdAt))) {
    return false;
  }
  return true;
}

async function fetchWithTimeout(input: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, {
      ...init,
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

export async function createTree(
  input: CreateTreeInput,
  now: Date = new Date(),
): Promise<CreateTreeResponse> {
  const validation = validateCreateTreeInput(input, now);
  if (!validation.success) {
    throw new TreeApiError(validation.error, 400, validation.fieldErrors);
  }

  let response: Response;
  try {
    response = await fetchWithTimeout('/api/trees', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        ownerName: validation.data.ownerName,
        greeting: validation.data.greeting,
        unlockDate: validation.data.unlockDate,
        timeZone: validation.data.timeZone,
      }),
    });
  } catch (error) {
    const isAbort = error instanceof DOMException && error.name === 'AbortError';
    throw new TreeApiError(
      isAbort
        ? 'Kết nối tới máy chủ quá lâu. Vui lòng thử lại nhé.'
        : 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại nhé.',
      0,
    );
  }

  if (!response.ok) {
    let message = 'Không thể tạo cây thông lúc này. Vui lòng thử lại sau.';
    let fieldErrors: Partial<Record<CreateTreeFieldName, string[]>> | undefined;
    try {
      const errData = (await response.json()) as {
        error?: unknown;
        fieldErrors?: Partial<Record<CreateTreeFieldName, string[]>>;
      };
      if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
        message = errData.error.trim();
      }
      if (errData.fieldErrors && typeof errData.fieldErrors === 'object') {
        fieldErrors = errData.fieldErrors;
      }
    } catch {
      // Keep fallback Vietnamese error message
    }
    throw new TreeApiError(message, response.status, fieldErrors);
  }

  let data: { tree?: unknown; ownerSecret?: unknown };
  try {
    data = (await response.json()) as { tree?: unknown; ownerSecret?: unknown };
  } catch {
    throw new TreeApiError('Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.', 502);
  }

  if (
    !isValidTreeSummary(data.tree) ||
    typeof data.ownerSecret !== 'string' ||
    !OWNER_SECRET_REGEX.test(data.ownerSecret)
  ) {
    throw new TreeApiError('Dữ liệu cây thông trả về không hợp lệ. Vui lòng thử lại.', 502);
  }

  return {
    tree: data.tree,
    ownerSecret: data.ownerSecret,
  };
}
