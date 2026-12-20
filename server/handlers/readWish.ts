import {
  TREE_SLUG_REGEX,
  WISH_ID_REGEX,
  type ReadWishResponse,
} from '../../shared/treeValidation.js';
import type { ServerClock } from '../clock.js';
import type { ApiStore, StoredTreeRecord, StoredWishFull } from '../db/store.js';
import { jsonResponse, type ApiRequest, type ApiResponse } from '../http.js';
import {
  buildRefreshOwnerCookieHeader,
  getOwnerSecretForSlug,
  isValidOwnerSecret,
} from '../ownerCookies.js';

const MISSING_STORE_MESSAGE =
  'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).';

export interface ReadWishHandlerContext {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
  clock: ServerClock;
  env: Record<string, string | undefined>;
}

/**
 * `GET /api/trees/:slug/wishes/:id`
 *
 * Security invariants (spec §7.1–7.2):
 * 1. Wish body NEVER leaves the server unless BOTH:
 *    - request carries a valid owner cookie matching this Tree's `owner_secret_hash`, AND
 *    - server clock `now >= tree.unlockAt`.
 * 2. Guests (including the Guest who wrote the wish) ALWAYS receive 403 `not_owner`.
 * 3. Owner before Unlock time receives 403 `locked` and the wish stays unread.
 * 4. Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
 */
export async function handleReadWish(
  req: ApiRequest,
  rawSlugSegment: string,
  rawWishIdSegment: string,
  ctx: ReadWishHandlerContext,
): Promise<ApiResponse> {
  if (req.method !== 'GET') {
    return jsonResponse(
      405,
      { error: 'Phương thức không được hỗ trợ.' },
      { headers: { Allow: 'GET' } },
    );
  }

  let slug = '';
  try {
    slug = decodeURIComponent(rawSlugSegment).trim();
  } catch {
    return jsonResponse(400, { error: 'Mã liên kết cây thông không hợp lệ.' });
  }

  if (!TREE_SLUG_REGEX.test(slug)) {
    return jsonResponse(400, { error: 'Mã liên kết cây thông không hợp lệ.' });
  }

  let wishId = '';
  try {
    wishId = decodeURIComponent(rawWishIdSegment).trim();
  } catch {
    return jsonResponse(400, { error: 'Mã lời chúc không hợp lệ.' });
  }

  if (!WISH_ID_REGEX.test(wishId)) {
    return jsonResponse(400, { error: 'Mã lời chúc không hợp lệ.' });
  }

  const store = await ctx.getStore();
  if (!store) {
    return jsonResponse(503, { error: MISSING_STORE_MESSAGE });
  }

  let tree: StoredTreeRecord | null;
  try {
    tree = await store.getTreeBySlug(slug);
  } catch {
    return jsonResponse(500, {
      error: 'Không thể tải thông tin cây thông lúc này. Vui lòng thử lại sau.',
    });
  }

  if (!tree) {
    return jsonResponse(
      404,
      { error: 'Không tìm thấy cây thông này.', code: 'not_found' },
      { cacheControl: 'no-store', headers: { Vary: 'Cookie' } },
    );
  }

  const candidateSecret = getOwnerSecretForSlug(req, tree.slug);
  const isOwner = isValidOwnerSecret(candidateSecret, tree.ownerSecretHash);
  if (!isOwner) {
    return jsonResponse(
      403,
      {
        error: 'Lời chúc này đã được niêm phong. Chỉ chủ cây mới có thể mở đọc.',
        code: 'not_owner',
      },
      { cacheControl: 'no-store', headers: { Vary: 'Cookie' } },
    );
  }

  const nowDate = ctx.clock.now();
  const unlockAtMs = Date.parse(tree.unlockAt);
  const unlocked = Number.isFinite(unlockAtMs) && nowDate.getTime() >= unlockAtMs;
  if (!unlocked) {
    return jsonResponse(
      403,
      {
        error: 'Chưa tới Giờ mở. Vui lòng chờ đến đúng ngày nhé!',
        code: 'locked',
      },
      { cacheControl: 'no-store', headers: { Vary: 'Cookie' } },
    );
  }

  let wish: StoredWishFull | null;
  try {
    wish = await store.readWishAndMarkRead(tree.id, wishId, nowDate.toISOString());
  } catch {
    return jsonResponse(500, {
      error: 'Không thể mở lời chúc lúc này. Vui lòng thử lại sau.',
    });
  }

  if (!wish) {
    return jsonResponse(
      404,
      { error: 'Không tìm thấy lời chúc này trên cây thông.', code: 'not_found' },
      { cacheControl: 'no-store', headers: { Vary: 'Cookie' } },
    );
  }

  const refreshed = buildRefreshOwnerCookieHeader(req, ctx.env);
  const body: ReadWishResponse = {
    wish: {
      id: wish.id,
      slot: wish.slot,
      guestName: wish.guestName,
      body: wish.body,
      template: wish.template,
      createdAt: wish.createdAt,
      readAt: wish.readAt,
    },
  };

  return jsonResponse(200, body, {
    cacheControl: 'no-store',
    headers: { Vary: 'Cookie' },
    cookies: refreshed ? [refreshed] : undefined,
  });
}
