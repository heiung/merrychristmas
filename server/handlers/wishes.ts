import {
  TREE_LIMITS,
  TREE_SLUG_REGEX,
  validateCreateWishInput,
  type CreateWishResponse,
  type TreeWishEnvelope,
} from '../../shared/treeValidation.js';
import type { ServerClock } from '../clock.js';
import type { ApiStore } from '../db/store.js';
import { resolveOrMintDeviceIdentity } from '../deviceCookies.js';
import {
  DEFAULT_MAX_BODY_BYTES,
  jsonResponse,
  type ApiRequest,
  type ApiResponse,
} from '../http.js';
import { enforceIpRateLimit } from '../rateLimit.js';

const CREATE_WISH_RATE_LIMIT_MAX = 30;
const CREATE_WISH_RATE_LIMIT_WINDOW_SECONDS = 900;

const MISSING_STORE_MESSAGE =
  'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).';

export interface WishesHandlerContext {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
  clock: ServerClock;
  env: Record<string, string | undefined>;
}

export async function handleCreateWish(
  req: ApiRequest,
  rawSlugSegment: string,
  ctx: WishesHandlerContext,
): Promise<ApiResponse> {
  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { error: 'Phương thức không được hỗ trợ.' },
      { headers: { Allow: 'POST' } },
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

  const bodyResult = await req.readJsonBody({
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    tooLargeMessage: 'Lời chúc gửi lên quá lớn. Vui lòng rút gọn và thử lại.',
    emptyMessage: 'Thiếu thông tin lời chúc. Vui lòng điền đầy đủ rồi thử lại.',
    invalidJsonMessage: 'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
  });

  if (!bodyResult.ok) {
    return jsonResponse(bodyResult.status, { error: bodyResult.message });
  }

  const validation = validateCreateWishInput(bodyResult.data);
  if (!validation.success) {
    return jsonResponse(400, {
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    });
  }

  const store = await ctx.getStore();
  if (!store) {
    return jsonResponse(503, { error: MISSING_STORE_MESSAGE });
  }

  const rateLimitResponse = await enforceIpRateLimit(
    req,
    { store, clock: ctx.clock, env: ctx.env },
    {
      limit: CREATE_WISH_RATE_LIMIT_MAX,
      windowSeconds: CREATE_WISH_RATE_LIMIT_WINDOW_SECONDS,
      scope: 'create_wish',
      exceededMessage:
        'Bạn đã gửi quá nhiều lời chúc trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.',
      errorMessage:
        'Không thể kiểm tra giới hạn gửi lời chúc lúc này. Vui lòng thử lại sau.',
    },
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const payload = validation.data;
  const device = resolveOrMintDeviceIdentity(req, ctx.env);
  const insertResult = await store.insertWish({
    treeSlug: slug,
    guestName: payload.guestName,
    body: payload.body,
    template: payload.template,
    deviceHash: device.deviceHash,
    maxCapacity: TREE_LIMITS.capacity,
    maxPerDevice: TREE_LIMITS.wishesPerDevice,
    createdAt: ctx.clock.nowIso(),
  });

  if (!insertResult.ok) {
    if (insertResult.code === 'not_found') {
      return jsonResponse(404, {
        error: 'Không tìm thấy cây thông này.',
        code: 'not_found',
      });
    }
    if (insertResult.code === 'tree_full') {
      return jsonResponse(
        409,
        {
          error: 'Cây vừa đầy mất rồi. Chữ của bạn vẫn còn ở đây để sao chép lại nhé.',
          code: 'tree_full',
        },
        {
          headers: { Vary: 'Cookie' },
          cookies: [device.setCookieHeader],
        },
      );
    }
    if (insertResult.code === 'device_limit') {
      return jsonResponse(
        409,
        {
          error: 'Bạn đã gửi 2 lời chúc cho cây này rồi.',
          code: 'device_limit',
        },
        {
          headers: { Vary: 'Cookie' },
          cookies: [device.setCookieHeader],
        },
      );
    }
    return jsonResponse(500, {
      error: 'Không thể gửi lời chúc lúc này. Vui lòng thử lại sau.',
    });
  }

  // Strictly public envelope metadata — NEVER return wish body, raw device token, or device hash
  const wish: TreeWishEnvelope = {
    id: insertResult.wish.id,
    slot: insertResult.wish.slot,
    guestName: insertResult.wish.guestName,
    template: insertResult.wish.template,
    createdAt: insertResult.wish.createdAt,
  };

  const body: CreateWishResponse = {
    wish,
    guestWishesUsed: insertResult.deviceWishCount,
  };
  return jsonResponse(201, body, {
    headers: { Vary: 'Cookie' },
    cookies: [device.setCookieHeader],
  });
}
