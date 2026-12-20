import {
  TREE_LIMITS,
  TREE_SLUG_REGEX,
  validateCreateTreeInput,
  type CreateTreeResponse,
  type GetTreeResponse,
  type TreeSummary,
  type TreeViewerRole,
  type TreeWishEnvelope,
} from '../../shared/treeValidation.js';
import type { ServerClock } from '../clock.js';
import type { ApiStore, StoredTreeRecord, StoredWishEnvelope } from '../db/store.js';
import { getDeviceTokenFromRequest, hashDeviceToken } from '../deviceCookies.js';
import {
  DEFAULT_MAX_BODY_BYTES,
  jsonResponse,
  type ApiRequest,
  type ApiResponse,
} from '../http.js';
import {
  buildRefreshOwnerCookieHeader,
  buildSetOwnerCookieHeader,
  getOwnerSecretForSlug,
  isValidOwnerSecret,
} from '../ownerCookies.js';
import { enforceIpRateLimit } from '../rateLimit.js';
import { generateRandomToken, sha256Hex } from '../security.js';

const CREATE_TREE_RATE_LIMIT_MAX = 10;
const CREATE_TREE_RATE_LIMIT_WINDOW_SECONDS = 900;
const TREE_SLUG_BYTE_LENGTH = 12;
const OWNER_SECRET_BYTE_LENGTH = 20;

const MISSING_STORE_MESSAGE =
  'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).';

export interface TreesHandlerContext {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
  clock: ServerClock;
  env: Record<string, string | undefined>;
}

export function toPublicTreeSummary(record: StoredTreeRecord): TreeSummary {
  return {
    slug: record.slug,
    ownerName: record.ownerName,
    greeting: record.greeting,
    unlockDate: record.unlockDate,
    ownerTimezone: record.ownerTimezone,
    unlockAt: record.unlockAt,
    createdAt: record.createdAt,
  };
}

export async function handleCreateTree(
  req: ApiRequest,
  ctx: TreesHandlerContext,
): Promise<ApiResponse> {
  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { error: 'Phương thức không được hỗ trợ.' },
      { headers: { Allow: 'POST' } },
    );
  }

  const bodyResult = await req.readJsonBody({
    maxBytes: DEFAULT_MAX_BODY_BYTES,
    tooLargeMessage: 'Dữ liệu gửi lên quá lớn. Vui lòng rút gọn và thử lại.',
    emptyMessage: 'Thiếu thông tin tạo cây thông. Vui lòng điền đầy đủ các trường bắt buộc.',
    invalidJsonMessage: 'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
  });

  if (!bodyResult.ok) {
    return jsonResponse(bodyResult.status, { error: bodyResult.message });
  }

  const validation = validateCreateTreeInput(bodyResult.data, ctx.clock.now());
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
      limit: CREATE_TREE_RATE_LIMIT_MAX,
      windowSeconds: CREATE_TREE_RATE_LIMIT_WINDOW_SECONDS,
      scope: 'create_tree',
      exceededMessage:
        'Bạn đã tạo quá nhiều cây thông trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.',
      errorMessage:
        'Không thể kiểm tra giới hạn tạo cây lúc này. Vui lòng thử lại sau.',
    },
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const payload = validation.data;
  const ownerSecret = generateRandomToken(OWNER_SECRET_BYTE_LENGTH);
  const ownerSecretHash = sha256Hex(ownerSecret);
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const slug = generateRandomToken(TREE_SLUG_BYTE_LENGTH);
    const result = await store.insertTree({
      slug,
      ownerName: payload.ownerName,
      greeting: payload.greeting,
      unlockDate: payload.unlockDate,
      ownerTimezone: payload.timeZone,
      unlockAt: payload.unlockAt,
      ownerSecretHash,
      createdAt: ctx.clock.nowIso(),
    });

    if (result.ok) {
      const ownerCookie = buildSetOwnerCookieHeader(
        req,
        result.tree.slug,
        ownerSecret,
        ctx.env,
      );
      const body: CreateTreeResponse = {
        tree: toPublicTreeSummary(result.tree),
        ownerSecret,
      };
      return jsonResponse(201, body, { cookies: [ownerCookie] });
    }

    if (result.code === 'duplicate_slug' && attempt < maxAttempts - 1) {
      continue;
    }

    return jsonResponse(500, {
      error: 'Không thể tạo cây thông lúc này. Vui lòng thử lại sau.',
    });
  }

  return jsonResponse(500, {
    error: 'Không thể tạo đường dẫn cho cây thông. Vui lòng thử lại.',
  });
}

export async function handleGetTreeBySlug(
  req: ApiRequest,
  rawSlugSegment: string,
  ctx: TreesHandlerContext,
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
    return jsonResponse(404, { error: 'Không tìm thấy cây thông này.' });
  }

  let storedWishes: StoredWishEnvelope[];
  try {
    storedWishes = await store.listWishesForTree(tree.id);
  } catch {
    return jsonResponse(500, {
      error: 'Không thể tải danh sách lời chúc lúc này. Vui lòng thử lại sau.',
    });
  }

  const candidateSecret = getOwnerSecretForSlug(req, tree.slug);
  const isOwner = isValidOwnerSecret(candidateSecret, tree.ownerSecretHash);
  const viewer: TreeViewerRole = isOwner ? 'owner' : 'guest';

  const cookies: string[] = [];
  if (isOwner) {
    const refreshed = buildRefreshOwnerCookieHeader(req, ctx.env);
    if (refreshed) {
      cookies.push(refreshed);
    }
  }

  let guestWishesUsed: number | undefined;
  if (viewer === 'guest') {
    const deviceToken = getDeviceTokenFromRequest(req);
    if (deviceToken) {
      const deviceHash = hashDeviceToken(deviceToken, ctx.env);
      try {
        guestWishesUsed = await store.countWishesForDevice(tree.id, deviceHash);
      } catch {
        return jsonResponse(500, {
          error: 'Không thể tải thông tin cây thông lúc này. Vui lòng thử lại sau.',
        });
      }
    } else {
      guestWishesUsed = 0;
    }
  }

  const nowDate = ctx.clock.now();
  const serverNow = nowDate.toISOString();
  const unlockAtMs = Date.parse(tree.unlockAt);
  const unlocked = Number.isFinite(unlockAtMs) && nowDate.getTime() >= unlockAtMs;

  const exposeReadState = isOwner && unlocked;

  // Public envelope metadata only — NEVER include wish body, raw device token, or device hash.
  // Expose `read` boolean strictly for Owner from Unlock time onward (spec §3, §6).
  const wishes: TreeWishEnvelope[] = storedWishes.map((wish) => {
    const envelope: TreeWishEnvelope = {
      id: wish.id,
      slot: wish.slot,
      guestName: wish.guestName,
      template: wish.template,
      createdAt: wish.createdAt,
    };
    if (exposeReadState) {
      envelope.read = wish.readAt !== null;
    }
    return envelope;
  });

  const body: GetTreeResponse = {
    tree: toPublicTreeSummary(tree),
    wishes,
    capacity: TREE_LIMITS.capacity,
    viewer,
    unlocked,
    unlockAt: tree.unlockAt,
    serverNow,
    ...(guestWishesUsed !== undefined ? { guestWishesUsed } : {}),
  };

  return jsonResponse(200, body, {
    cacheControl: 'no-store',
    headers: { Vary: 'Cookie' },
    cookies: cookies.length > 0 ? cookies : undefined,
  });
}
