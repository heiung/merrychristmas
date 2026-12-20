import { TREE_SLUG_REGEX } from '../../shared/treeValidation.js';
import type { ServerClock } from '../clock.js';
import type { ApiStore, StoredTreeRecord } from '../db/store.js';
import {
  DEFAULT_MAX_BODY_BYTES,
  jsonResponse,
  noContentResponse,
  type ApiRequest,
  type ApiResponse,
} from '../http.js';
import { buildSetOwnerCookieHeader, isValidOwnerSecret } from '../ownerCookies.js';
import { enforceIpRateLimit } from '../rateLimit.js';
import { sha256Hex, timingSafeEqualHex } from '../security.js';

const CLAIM_TREE_RATE_LIMIT_MAX = 10;
const CLAIM_TREE_RATE_LIMIT_WINDOW_SECONDS = 900;

const MISSING_STORE_MESSAGE =
  'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).';
const INVALID_OWNER_LINK_MESSAGE = 'Link chủ cây không đúng';

/** Fixed 64-hex dummy hash so missing-tree requests still run SHA-256 + timingSafeEqual. */
const DUMMY_OWNER_SECRET_HASH = sha256Hex('christmas-tree-claim-dummy-padding');

export interface ClaimTreeHandlerContext {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
  clock: ServerClock;
  env: Record<string, string | undefined>;
}

function extractOwnerSecretFromBody(data: unknown): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const candidate = (data as Record<string, unknown>).ownerSecret;
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? candidate : null;
}

export async function handleClaimTree(
  req: ApiRequest,
  rawSlugSegment: string,
  ctx: ClaimTreeHandlerContext,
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
    tooLargeMessage: 'Dữ liệu gửi lên quá lớn. Vui lòng thử lại.',
    emptyMessage: 'Thiếu mã bí mật chủ cây.',
    invalidJsonMessage: 'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
  });

  if (!bodyResult.ok) {
    return jsonResponse(bodyResult.status, { error: bodyResult.message });
  }

  const ownerSecret = extractOwnerSecretFromBody(bodyResult.data);
  if (ownerSecret === null) {
    return jsonResponse(400, { error: 'Thiếu mã bí mật chủ cây.' });
  }

  const store = await ctx.getStore();
  if (!store) {
    return jsonResponse(503, { error: MISSING_STORE_MESSAGE });
  }

  const rateLimitResponse = await enforceIpRateLimit(
    req,
    { store, clock: ctx.clock, env: ctx.env },
    {
      limit: CLAIM_TREE_RATE_LIMIT_MAX,
      windowSeconds: CLAIM_TREE_RATE_LIMIT_WINDOW_SECONDS,
      scope: 'claim_tree',
      exceededMessage:
        'Bạn đã thử nhận quyền chủ cây quá nhiều lần. Vui lòng chờ 15 phút rồi thử lại.',
      errorMessage:
        'Không thể kiểm tra giới hạn nhận quyền lúc này. Vui lòng thử lại sau.',
    },
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  let tree: StoredTreeRecord | null;
  try {
    tree = await store.getTreeBySlug(slug);
  } catch {
    return jsonResponse(500, {
      error: 'Không thể xác nhận Link chủ cây lúc này. Vui lòng thử lại sau.',
    });
  }

  // Always hash + constant-time compare even when the tree does not exist so timing does not leak existence
  const candidateHash = sha256Hex(ownerSecret);
  const hashMatches = timingSafeEqualHex(
    candidateHash,
    tree ? tree.ownerSecretHash : DUMMY_OWNER_SECRET_HASH,
  );
  const isAuthorized =
    tree !== null && hashMatches && isValidOwnerSecret(ownerSecret, tree.ownerSecretHash);

  if (!tree || !isAuthorized) {
    return jsonResponse(403, { error: INVALID_OWNER_LINK_MESSAGE });
  }

  const ownerCookie = buildSetOwnerCookieHeader(req, tree.slug, ownerSecret, ctx.env);
  return noContentResponse({
    cookies: [ownerCookie],
    headers: { Vary: 'Cookie' },
  });
}
