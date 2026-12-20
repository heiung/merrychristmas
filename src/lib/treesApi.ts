import { isValidTemplateId } from '../../shared/letterValidation';
import {
  OWNER_SECRET_REGEX,
  TREE_LIMITS,
  TREE_SLUG_REGEX,
  WISH_ID_REGEX,
  validateCreateTreeInput,
  validateCreateWishInput,
  type CreateTreeFieldName,
  type CreateTreeInput,
  type CreateTreeResponse,
  type CreateWishFieldName,
  type CreateWishInput,
  type CreateWishResponse,
  type GetMyTreesResponse,
  type GetTreeResponse,
  type ReadWishResponse,
  type TreeSummary,
  type TreeWishContent,
  type TreeWishEnvelope,
} from '../../shared/treeValidation';

const REQUEST_TIMEOUT_MS = 12_000;
const BASE_PREFIX = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '');

export type TreeApiFieldName = CreateTreeFieldName | CreateWishFieldName;

export class TreeApiError extends Error {
  readonly status: number;
  readonly fieldErrors?: Partial<Record<TreeApiFieldName, string[]>>;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    fieldErrors?: Partial<Record<TreeApiFieldName, string[]>>,
    code?: string,
  ) {
    super(message);
    this.name = 'TreeApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.code = code;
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

function isValidTreeWishEnvelope(value: unknown): value is TreeWishEnvelope {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || candidate.id.trim().length === 0) return false;
  if (
    typeof candidate.slot !== 'number' ||
    !Number.isInteger(candidate.slot) ||
    candidate.slot < 0 ||
    candidate.slot >= TREE_LIMITS.capacity
  ) {
    return false;
  }
  if (candidate.guestName !== null && typeof candidate.guestName !== 'string') return false;
  if (!isValidTemplateId(candidate.template)) return false;
  if (typeof candidate.createdAt !== 'string' || Number.isNaN(Date.parse(candidate.createdAt))) {
    return false;
  }
  if (candidate.read !== undefined && typeof candidate.read !== 'boolean') {
    return false;
  }
  return true;
}

function isValidGetTreeResponse(value: unknown): value is GetTreeResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (!isValidTreeSummary(candidate.tree)) return false;
  if (!Array.isArray(candidate.wishes) || !candidate.wishes.every(isValidTreeWishEnvelope)) {
    return false;
  }
  if (
    typeof candidate.capacity !== 'number' ||
    !Number.isInteger(candidate.capacity) ||
    candidate.capacity <= 0
  ) {
    return false;
  }
  if (candidate.viewer !== 'owner' && candidate.viewer !== 'guest') return false;
  if (typeof candidate.unlocked !== 'boolean') return false;
  if (typeof candidate.unlockAt !== 'string' || Number.isNaN(Date.parse(candidate.unlockAt))) {
    return false;
  }
  if (typeof candidate.serverNow !== 'string' || Number.isNaN(Date.parse(candidate.serverNow))) {
    return false;
  }
  if (
    candidate.guestWishesUsed !== undefined &&
    (typeof candidate.guestWishesUsed !== 'number' ||
      !Number.isInteger(candidate.guestWishesUsed) ||
      candidate.guestWishesUsed < 0)
  ) {
    return false;
  }
  return true;
}

async function fetchWithTimeout(
  input: string,
  init?: RequestInit,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    return await fetch(input, {
      ...init,
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new TreeApiError('Kết nối tới máy chủ quá lâu. Vui lòng thử lại nhé.', 0);
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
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
    if (error instanceof TreeApiError) {
      throw error;
    }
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

export interface FetchTreeOptions {
  signal?: AbortSignal;
}

export async function fetchTree(
  slug: string,
  options: FetchTreeOptions = {},
): Promise<GetTreeResponse> {
  const trimmedSlug = slug.trim();
  if (!TREE_SLUG_REGEX.test(trimmedSlug)) {
    throw new TreeApiError('Mã liên kết cây thông không hợp lệ.', 400);
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `/api/trees/${encodeURIComponent(trimmedSlug)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
      },
      options.signal,
    );
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    if (error instanceof TreeApiError) {
      throw error;
    }
    throw new TreeApiError(
      'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại nhé.',
      0,
    );
  }

  if (!response.ok) {
    let message =
      response.status === 404
        ? 'Không tìm thấy cây thông này.'
        : 'Không thể tải thông tin cây thông lúc này. Vui lòng thử lại sau.';
    try {
      const errData = (await response.json()) as { error?: unknown };
      if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
        message = errData.error.trim();
      }
    } catch {
      // Keep fallback Vietnamese error message
    }
    throw new TreeApiError(message, response.status);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new TreeApiError('Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.', 502);
  }

  if (!isValidGetTreeResponse(data)) {
    throw new TreeApiError('Dữ liệu cây thông trả về không hợp lệ. Vui lòng thử lại.', 502);
  }

  return data;
}

export async function createWish(
  slug: string,
  input: CreateWishInput,
): Promise<CreateWishResponse> {
  const trimmedSlug = slug.trim();
  if (!TREE_SLUG_REGEX.test(trimmedSlug)) {
    throw new TreeApiError('Mã liên kết cây thông không hợp lệ.', 400);
  }

  const validation = validateCreateWishInput(input);
  if (!validation.success) {
    throw new TreeApiError(validation.error, 400, validation.fieldErrors);
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(`/api/trees/${encodeURIComponent(trimmedSlug)}/wishes`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        guestName: validation.data.guestName,
        anonymous: validation.data.guestName === null,
        body: validation.data.body,
        template: validation.data.template,
      }),
    });
  } catch (error) {
    if (error instanceof TreeApiError) {
      throw error;
    }
    const isAbort = error instanceof DOMException && error.name === 'AbortError';
    throw new TreeApiError(
      isAbort
        ? 'Kết nối tới máy chủ quá lâu. Vui lòng thử lại nhé.'
        : 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại nhé.',
      0,
    );
  }

  if (!response.ok) {
    let code: string | undefined;
    let fieldErrors: Partial<Record<CreateWishFieldName, string[]>> | undefined;
    let message = 'Không thể gửi lời chúc lúc này. Vui lòng thử lại sau.';

    try {
      const errData = (await response.json()) as {
        error?: unknown;
        code?: unknown;
        fieldErrors?: Partial<Record<CreateWishFieldName, string[]>>;
      };
      if (typeof errData.code === 'string' && errData.code.trim().length > 0) {
        code = errData.code.trim();
      }
      if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
        message = errData.error.trim();
      } else if (code === 'tree_full') {
        message = 'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.';
      } else if (code === 'device_limit') {
        message = 'Bạn đã gửi 2 lời chúc cho cây này rồi.';
      } else if (response.status === 429) {
        message =
          'Bạn đã gửi quá nhiều lời chúc trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.';
      }
      if (errData.fieldErrors && typeof errData.fieldErrors === 'object') {
        fieldErrors = errData.fieldErrors;
      }
    } catch {
      if (response.status === 429) {
        message =
          'Bạn đã gửi quá nhiều lời chúc trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.';
      }
    }

    throw new TreeApiError(message, response.status, fieldErrors, code);
  }

  let data: { wish?: unknown; guestWishesUsed?: unknown };
  try {
    data = (await response.json()) as { wish?: unknown; guestWishesUsed?: unknown };
  } catch {
    throw new TreeApiError('Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.', 502);
  }

  if (!isValidTreeWishEnvelope(data.wish)) {
    throw new TreeApiError('Dữ liệu lời chúc trả về không hợp lệ. Vui lòng thử lại.', 502);
  }

  const result: CreateWishResponse = {
    wish: data.wish,
  };
  if (
    typeof data.guestWishesUsed === 'number' &&
    Number.isInteger(data.guestWishesUsed) &&
    data.guestWishesUsed >= 0
  ) {
    result.guestWishesUsed = data.guestWishesUsed;
  }

  return result;
}

export async function claimTreeOwnership(
  slug: string,
  ownerSecret: string,
  options: FetchTreeOptions = {},
): Promise<void> {
  const trimmedSlug = slug.trim();
  if (!TREE_SLUG_REGEX.test(trimmedSlug)) {
    throw new TreeApiError('Mã liên kết cây thông không hợp lệ.', 400);
  }

  const trimmedSecret = ownerSecret.trim();
  if (trimmedSecret.length === 0) {
    throw new TreeApiError('Link chủ cây không đúng', 403);
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `/api/trees/${encodeURIComponent(trimmedSlug)}/claim`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ ownerSecret: trimmedSecret }),
      },
      options.signal,
    );
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    if (error instanceof TreeApiError) {
      throw error;
    }
    throw new TreeApiError(
      'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại nhé.',
      0,
    );
  }

  if (response.ok) {
    return;
  }

  let message =
    response.status === 403
      ? 'Link chủ cây không đúng'
      : response.status === 429
        ? 'Bạn đã thử nhận quyền chủ cây quá nhiều lần. Vui lòng chờ 15 phút rồi thử lại.'
        : 'Không thể xác nhận Link chủ cây lúc này. Vui lòng thử lại sau.';
  try {
    const errData = (await response.json()) as { error?: unknown };
    if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
      message = errData.error.trim();
    }
  } catch {
    // Keep fallback Vietnamese error message
  }

  throw new TreeApiError(message, response.status);
}

function isValidGetMyTreesResponse(value: unknown): value is GetMyTreesResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.trees) && candidate.trees.every(isValidTreeSummary);
}

export async function fetchMyTrees(options: FetchTreeOptions = {}): Promise<TreeSummary[]> {
  let response: Response;
  try {
    response = await fetchWithTimeout(
      '/api/me/trees',
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
      },
      options.signal,
    );
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    if (error instanceof TreeApiError) {
      throw error;
    }
    throw new TreeApiError(
      'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại nhé.',
      0,
    );
  }

  if (!response.ok) {
    let message = 'Không thể tải danh sách cây thông lúc này. Vui lòng thử lại sau.';
    try {
      const errData = (await response.json()) as { error?: unknown };
      if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
        message = errData.error.trim();
      }
    } catch {
      // Keep fallback Vietnamese error message
    }
    throw new TreeApiError(message, response.status);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new TreeApiError('Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.', 502);
  }

  if (!isValidGetMyTreesResponse(data)) {
    throw new TreeApiError('Dữ liệu danh sách cây trả về không hợp lệ. Vui lòng thử lại.', 502);
  }

  return data.trees;
}

function isValidTreeWishContent(value: unknown): value is TreeWishContent {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || !WISH_ID_REGEX.test(candidate.id)) return false;
  if (
    typeof candidate.slot !== 'number' ||
    !Number.isInteger(candidate.slot) ||
    candidate.slot < 0 ||
    candidate.slot >= TREE_LIMITS.capacity
  ) {
    return false;
  }
  if (candidate.guestName !== null && typeof candidate.guestName !== 'string') return false;
  if (typeof candidate.body !== 'string' || candidate.body.trim().length < 1) return false;
  if (!isValidTemplateId(candidate.template)) return false;
  if (typeof candidate.createdAt !== 'string' || Number.isNaN(Date.parse(candidate.createdAt))) {
    return false;
  }
  if (typeof candidate.readAt !== 'string' || Number.isNaN(Date.parse(candidate.readAt))) {
    return false;
  }
  return true;
}

function isValidReadWishResponse(value: unknown): value is ReadWishResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return isValidTreeWishContent(candidate.wish);
}

export async function fetchWishContent(
  slug: string,
  wishId: string,
  options: FetchTreeOptions = {},
): Promise<ReadWishResponse> {
  const trimmedSlug = slug.trim();
  if (!TREE_SLUG_REGEX.test(trimmedSlug)) {
    throw new TreeApiError('Mã liên kết cây thông không hợp lệ.', 400);
  }

  const trimmedWishId = wishId.trim();
  if (!WISH_ID_REGEX.test(trimmedWishId)) {
    throw new TreeApiError('Mã lời chúc không hợp lệ.', 400);
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(
      `/api/trees/${encodeURIComponent(trimmedSlug)}/wishes/${encodeURIComponent(trimmedWishId)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
      },
      options.signal,
    );
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    if (error instanceof TreeApiError) {
      throw error;
    }
    throw new TreeApiError(
      'Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại nhé.',
      0,
    );
  }

  if (!response.ok) {
    let code: string | undefined;
    let message =
      response.status === 404
        ? 'Không tìm thấy lời chúc này trên cây thông.'
        : 'Không thể mở lời chúc lúc này. Vui lòng thử lại sau.';

    try {
      const errData = (await response.json()) as { error?: unknown; code?: unknown };
      if (typeof errData.code === 'string' && errData.code.trim().length > 0) {
        code = errData.code.trim();
      }
      if (typeof errData.error === 'string' && errData.error.trim().length > 0) {
        message = errData.error.trim();
      } else if (code === 'locked') {
        message = 'Chưa tới giờ mở thư. Vui lòng chờ đến đúng ngày nhé!';
      } else if (code === 'not_owner') {
        message = 'Lời chúc này đã được niêm phong. Chỉ chủ cây mới có thể mở đọc.';
      }
    } catch {
      // Keep fallback Vietnamese error message
    }

    throw new TreeApiError(message, response.status, undefined, code);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new TreeApiError('Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.', 502);
  }

  if (!isValidReadWishResponse(data)) {
    throw new TreeApiError('Dữ liệu lời chúc trả về không hợp lệ. Vui lòng thử lại.', 502);
  }

  return data;
}
