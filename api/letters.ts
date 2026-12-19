import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { createLetterSchema } from '../shared/letterValidation';

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_MAX_REQUESTS = 10;
const RATE_LIMIT_WINDOW_SECONDS = 900;

function setSecurityHeaders(res: VercelResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

function getClientIpHash(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim() ?? ''
      : Array.isArray(forwarded)
        ? forwarded[0]?.split(',')[0]?.trim() ?? ''
        : req.socket?.remoteAddress ?? 'unknown';

  const dayBucket = new Date().toISOString().slice(0, 10);
  const salt = process.env.RATE_LIMIT_SALT || 'default-dev-salt';
  return crypto.createHash('sha256').update(`${rawIp}|${dayBucket}|${salt}`).digest('hex');
}

function parseRequestBody(req: VercelRequest): { ok: true; data: unknown } | { ok: false; status: number; message: string } {
  const contentLengthHeader = req.headers['content-length'];
  if (typeof contentLengthHeader === 'string') {
    const parsedLen = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_BODY_BYTES) {
      return {
        ok: false,
        status: 413,
        message: 'Nội dung gửi lên quá lớn. Vui lòng rút gọn lời chúc và thử lại.',
      };
    }
  }

  const rawBody: unknown = req.body;
  if (rawBody === undefined || rawBody === null) {
    return {
      ok: false,
      status: 400,
      message: 'Thiếu dữ liệu lá thư. Vui lòng điền đầy đủ các trường bắt buộc.',
    };
  }

  if (typeof rawBody === 'string') {
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return {
        ok: false,
        status: 413,
        message: 'Nội dung gửi lên quá lớn. Vui lòng rút gọn lời chúc và thử lại.',
      };
    }
    try {
      return { ok: true, data: JSON.parse(rawBody) };
    } catch {
      return {
        ok: false,
        status: 400,
        message: 'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
      };
    }
  }

  if (typeof rawBody === 'object') {
    try {
      const serialized = JSON.stringify(rawBody);
      if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
        return {
          ok: false,
          status: 413,
          message: 'Nội dung gửi lên quá lớn. Vui lòng rút gọn lời chúc và thử lại.',
        };
      }
      return { ok: true, data: rawBody };
    } catch {
      return {
        ok: false,
        status: 400,
        message: 'Dữ liệu gửi lên không hợp lệ.',
      };
    }
  }

  return {
    ok: false,
    status: 400,
    message: 'Định dạng dữ liệu không được hỗ trợ.',
  };
}

function generateSlug(): string {
  return crypto.randomBytes(12).toString('base64url');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setSecurityHeaders(res);

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Phương thức không được hỗ trợ.' });
  }

  const bodyResult = parseRequestBody(req);
  if (!bodyResult.ok) {
    return res.status(bodyResult.status).json({ error: bodyResult.message });
  }

  const validation = createLetterSchema.safeParse(bodyResult.data);
  if (!validation.success) {
    const firstIssue = validation.error.issues[0];
    return res.status(400).json({
      error: firstIssue?.message ?? 'Thông tin lá thư chưa hợp lệ.',
      fieldErrors: validation.error.flatten().fieldErrors,
    });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return res.status(503).json({
      error:
        'Máy chủ chưa được cấu hình biến môi trường Supabase (SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY).',
    });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ipHash = getClientIpHash(req);
  const { data: isAllowed, error: rateLimitError } = await supabase.rpc(
    'check_and_increment_rate_limit',
    {
      p_key_hash: ipHash,
      p_limit: RATE_LIMIT_MAX_REQUESTS,
      p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
    }
  );

  if (rateLimitError) {
    return res.status(500).json({
      error: 'Không thể kiểm tra giới hạn gửi thư lúc này. Vui lòng thử lại sau.',
    });
  }

  if (isAllowed === false) {
    res.setHeader('Retry-After', String(RATE_LIMIT_WINDOW_SECONDS));
    return res.status(429).json({
      error: 'Bạn đã gửi quá nhiều thư trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.',
    });
  }

  const payload = validation.data;
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const slug = generateSlug();
    const { data, error } = await supabase
      .from('letters')
      .insert({
        slug,
        sender: payload.sender,
        recipient: payload.recipient,
        body: payload.body,
        template: payload.template,
      })
      .select('slug, sender, recipient, body, template, created_at')
      .single();

    if (!error && data) {
      return res.status(201).json({ letter: data });
    }

    if (error?.code === '23505' && attempt < maxAttempts - 1) {
      continue;
    }

    return res.status(500).json({
      error: 'Không thể lưu lá thư lên cây thông lúc này. Vui lòng thử lại sau.',
    });
  }

  return res.status(500).json({
    error: 'Không thể tạo đường dẫn cho lá thư. Vui lòng thử lại.',
  });
}
