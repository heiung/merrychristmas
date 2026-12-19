import { createLetterSchema, SLUG_REGEX } from '../../shared/letterValidation';
import type { ServerClock } from '../clock';
import type { ApiStore } from '../db/store';
import {
  jsonResponse,
  LETTERS_MAX_BODY_BYTES,
  type ApiRequest,
  type ApiResponse,
} from '../http';
import { enforceIpRateLimit } from '../rateLimit';
import { generateRandomToken } from '../security';

const RATE_LIMIT_MAX_REQUESTS = 10;
const RATE_LIMIT_WINDOW_SECONDS = 900;

const MISSING_STORE_MESSAGE =
  'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).';

export interface LettersHandlerContext {
  getStore: () => Promise<ApiStore | null> | ApiStore | null;
  clock: ServerClock;
  env: Record<string, string | undefined>;
}

export async function handleCreateLetter(
  req: ApiRequest,
  ctx: LettersHandlerContext,
): Promise<ApiResponse> {
  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { error: 'Phương thức không được hỗ trợ.' },
      { headers: { Allow: 'POST' } },
    );
  }

  const bodyResult = await req.readJsonBody({
    maxBytes: LETTERS_MAX_BODY_BYTES,
    tooLargeMessage: 'Nội dung gửi lên quá lớn. Vui lòng rút gọn lời chúc và thử lại.',
    emptyMessage: 'Thiếu dữ liệu lá thư. Vui lòng điền đầy đủ các trường bắt buộc.',
    invalidJsonMessage: 'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
  });

  if (!bodyResult.ok) {
    return jsonResponse(bodyResult.status, { error: bodyResult.message });
  }

  const validation = createLetterSchema.safeParse(bodyResult.data);
  if (!validation.success) {
    const firstIssue = validation.error.issues[0];
    return jsonResponse(400, {
      error: firstIssue?.message ?? 'Thông tin lá thư chưa hợp lệ.',
      fieldErrors: validation.error.flatten().fieldErrors,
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
      limit: RATE_LIMIT_MAX_REQUESTS,
      windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
      exceededMessage:
        'Bạn đã gửi quá nhiều thư trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.',
      errorMessage:
        'Không thể kiểm tra giới hạn gửi thư lúc này. Vui lòng thử lại sau.',
    },
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const payload = validation.data;
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const slug = generateRandomToken(12);
    const result = await store.insertLetter({
      slug,
      sender: payload.sender,
      recipient: payload.recipient,
      body: payload.body,
      template: payload.template,
      createdAt: ctx.clock.nowIso(),
    });

    if (result.ok) {
      return jsonResponse(201, { letter: result.letter });
    }

    if (result.code === 'duplicate_slug' && attempt < maxAttempts - 1) {
      continue;
    }

    return jsonResponse(500, {
      error: 'Không thể lưu lá thư lên cây thông lúc này. Vui lòng thử lại sau.',
    });
  }

  return jsonResponse(500, {
    error: 'Không thể tạo đường dẫn cho lá thư. Vui lòng thử lại.',
  });
}

export async function handleGetLetterBySlug(
  req: ApiRequest,
  rawSlugSegment: string,
  ctx: LettersHandlerContext,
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
    return jsonResponse(400, { error: 'Mã liên kết lá thư không hợp lệ.' });
  }

  if (!SLUG_REGEX.test(slug)) {
    return jsonResponse(400, { error: 'Mã liên kết lá thư không hợp lệ.' });
  }

  const store = await ctx.getStore();
  if (!store) {
    return jsonResponse(503, { error: MISSING_STORE_MESSAGE });
  }

  try {
    const letter = await store.getLetterBySlug(slug);
    if (!letter) {
      return jsonResponse(404, { error: 'Không tìm thấy lá thư này.' });
    }
    return jsonResponse(200, { letter });
  } catch {
    return jsonResponse(500, {
      error: 'Không thể tải lá thư lúc này. Vui lòng thử lại sau.',
    });
  }
}
