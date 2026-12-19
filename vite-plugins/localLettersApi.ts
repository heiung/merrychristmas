import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { Connect, Plugin } from 'vite';
import {
  createLetterSchema,
  type LetterRecord,
  SLUG_REGEX,
} from '../shared/letterValidation.ts';

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_MAX_REQUESTS = 20;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const STORE_FILENAME = '.local-letters.json';

interface RateLimitBucket {
  windowStart: number;
  count: number;
}

const rateLimits = new Map<string, RateLimitBucket>();

function getStorePath(): string {
  return path.resolve(process.cwd(), STORE_FILENAME);
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown, extraHeaders?: Record<string, string>): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      res.setHeader(key, value);
    }
  }
  res.end(JSON.stringify(body));
}

function getClientIpHash(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0]?.trim() ?? ''
      : Array.isArray(forwarded)
        ? forwarded[0]?.split(',')[0]?.trim() ?? ''
        : req.socket?.remoteAddress ?? 'local';
  const dayBucket = new Date().toISOString().slice(0, 10);
  const salt = process.env.RATE_LIMIT_SALT || 'default-dev-salt';
  return crypto.createHash('sha256').update(`${rawIp}|${dayBucket}|${salt}`).digest('hex');
}

function checkRateLimit(keyHash: string): boolean {
  const now = Date.now();
  if (rateLimits.size > 500) {
    for (const [k, bucket] of rateLimits) {
      if (now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
        rateLimits.delete(k);
      }
    }
  }

  const existing = rateLimits.get(keyHash);
  if (!existing || now - existing.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateLimits.set(keyHash, { windowStart: now, count: 1 });
    return true;
  }

  existing.count += 1;
  return existing.count <= RATE_LIMIT_MAX_REQUESTS;
}

async function readStore(): Promise<Record<string, LetterRecord>> {
  try {
    const raw = await fs.readFile(getStorePath(), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, LetterRecord>;
    }
    return {};
  } catch {
    return {};
  }
}

async function writeStore(store: Record<string, LetterRecord>): Promise<void> {
  const filePath = getStorePath();
  const tempPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tempPath, filePath);
}

function readJsonBody(req: IncomingMessage): Promise<{ ok: true; data: unknown } | { ok: false; status: number; message: string }> {
  return new Promise((resolve) => {
    const decoder = new StringDecoder('utf8');
    let text = '';
    let totalBytes = 0;
    let settled = false;

    const finish = (result: { ok: true; data: unknown } | { ok: false; status: number; message: string }) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        finish({
          ok: false,
          status: 413,
          message: 'Nội dung gửi lên quá lớn. Vui lòng rút gọn lời chúc và thử lại.',
        });
        req.resume();
        return;
      }
      text += decoder.write(buf);
    });

    req.on('end', () => {
      if (settled) return;
      text += decoder.end();
      if (!text.trim()) {
        finish({
          ok: false,
          status: 400,
          message: 'Thiếu dữ liệu lá thư. Vui lòng thử lại.',
        });
        return;
      }
      try {
        finish({ ok: true, data: JSON.parse(text) });
      } catch {
        finish({
          ok: false,
          status: 400,
          message: 'Dữ liệu JSON không hợp lệ.',
        });
      }
    });

    req.on('error', () => {
      finish({
        ok: false,
        status: 400,
        message: 'Không thể đọc dữ liệu yêu cầu.',
      });
    });
  });
}

function createMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    const reqUrl = req.url ?? '';
    let pathname = '';
    try {
      pathname = new URL(reqUrl, 'http://localhost').pathname;
    } catch {
      next();
      return;
    }

    if (pathname === '/api/letters' || pathname === '/api/letters/') {
      if (req.method !== 'POST') {
        sendJson(
          res,
          405,
          { error: 'Phương thức không được hỗ trợ.' },
          { Allow: 'POST', 'Cache-Control': 'no-store' }
        );
        return;
      }

      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.message }, { 'Cache-Control': 'no-store' });
        return;
      }

      const validation = createLetterSchema.safeParse(bodyResult.data);
      if (!validation.success) {
        const firstIssue = validation.error.issues[0];
        sendJson(
          res,
          400,
          {
            error: firstIssue?.message ?? 'Thông tin lá thư chưa hợp lệ.',
            fieldErrors: validation.error.flatten().fieldErrors,
          },
          { 'Cache-Control': 'no-store' }
        );
        return;
      }

      const ipHash = getClientIpHash(req);
      if (!checkRateLimit(ipHash)) {
        sendJson(
          res,
          429,
          { error: 'Bạn đã gửi quá nhiều thư trong thời gian ngắn. Vui lòng chờ 15 phút rồi thử lại.' },
          { 'Retry-After': String(RATE_LIMIT_WINDOW_MS / 1000), 'Cache-Control': 'no-store' }
        );
        return;
      }

      try {
        const store = await readStore();
        let slug = crypto.randomBytes(12).toString('base64url');
        for (let i = 0; i < 4 && store[slug]; i += 1) {
          slug = crypto.randomBytes(12).toString('base64url');
        }

        const letter: LetterRecord = {
          slug,
          sender: validation.data.sender,
          recipient: validation.data.recipient,
          body: validation.data.body,
          template: validation.data.template,
          created_at: new Date().toISOString(),
        };

        store[slug] = letter;
        await writeStore(store);
        sendJson(res, 201, { letter }, { 'Cache-Control': 'no-store' });
      } catch {
        sendJson(
          res,
          500,
          { error: 'Không thể lưu lá thư nội bộ lúc này.' },
          { 'Cache-Control': 'no-store' }
        );
      }
      return;
    }

    if (pathname.startsWith('/api/letters/')) {
      if (req.method !== 'GET') {
        sendJson(
          res,
          405,
          { error: 'Phương thức không được hỗ trợ.' },
          { Allow: 'GET', 'Cache-Control': 'no-store' }
        );
        return;
      }

      const rawSegment = pathname.slice('/api/letters/'.length);
      let slug = '';
      try {
        slug = decodeURIComponent(rawSegment).trim();
      } catch {
        sendJson(res, 400, { error: 'Mã liên kết lá thư không hợp lệ.' }, { 'Cache-Control': 'no-store' });
        return;
      }

      if (!SLUG_REGEX.test(slug)) {
        sendJson(res, 400, { error: 'Mã liên kết lá thư không hợp lệ.' }, { 'Cache-Control': 'no-store' });
        return;
      }

      try {
        const store = await readStore();
        const found = store[slug];
        if (!found) {
          sendJson(res, 404, { error: 'Không tìm thấy lá thư này.' }, { 'Cache-Control': 'no-store' });
          return;
        }
        sendJson(res, 200, { letter: found }, { 'Cache-Control': 'no-store' });
      } catch {
        sendJson(res, 500, { error: 'Không thể đọc lá thư nội bộ.' }, { 'Cache-Control': 'no-store' });
      }
      return;
    }

    next();
  };
}

export function localLettersApiPlugin(): Plugin {
  const middleware = createMiddleware();

  return {
    name: 'local-letters-api',
    configureServer(server) {
      if (!process.env.SUPABASE_URL) {
        server.middlewares.use(middleware);
      }
    },
    configurePreviewServer(server) {
      if (!process.env.SUPABASE_URL) {
        server.middlewares.use(middleware);
      }
    },
  };
}
