import type { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

/** Default 32 KB request limit (accommodates 5000-char Vietnamese wishes in UTF-8). */
export const DEFAULT_MAX_BODY_BYTES = 32 * 1024;

/** Legacy 16 KB limit kept for /api/letters. */
export const LETTERS_MAX_BODY_BYTES = 16 * 1024;

export interface ReadJsonBodyOptions {
  maxBytes?: number;
  emptyMessage?: string;
  tooLargeMessage?: string;
  invalidJsonMessage?: string;
}

export type ReadJsonBodyResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      code: 'payload_too_large' | 'empty_body' | 'invalid_json' | 'read_error';
      status: number;
      message: string;
    };

export interface ApiRequest {
  method: string;
  pathname: string;
  searchParams: URLSearchParams;
  headers: Record<string, string | string[] | undefined>;
  cookies: Record<string, string>;
  remoteAddress?: string;
  encrypted?: boolean;
  readJsonBody(options?: ReadJsonBodyOptions): Promise<ReadJsonBodyResult>;
}

export interface ApiResponse {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  cookies?: string[];
}

export interface JsonResponseOptions {
  /**
   * Defaults to 'no-store'. Endpoints requiring any other Cache-Control value
   * must declare it explicitly here.
   */
  cacheControl?: string;
  headers?: Record<string, string>;
  cookies?: string[];
}

const DEFAULT_MESSAGES = {
  tooLarge: 'Nội dung gửi lên quá lớn. Vui lòng rút gọn và thử lại.',
  empty: 'Thiếu dữ liệu yêu cầu. Vui lòng kiểm tra và thử lại.',
  invalidJson: 'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
  readError: 'Không thể đọc dữ liệu yêu cầu.',
} as const;

export function jsonResponse(
  status: number,
  body: unknown,
  options: JsonResponseOptions = {},
): ApiResponse {
  const headers: Record<string, string> = {
    ...options.headers,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': options.cacheControl ?? 'no-store',
  };

  return {
    status,
    body,
    headers,
    cookies: options.cookies,
  };
}

export function noContentResponse(options: JsonResponseOptions = {}): ApiResponse {
  const headers: Record<string, string> = {
    ...options.headers,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': options.cacheControl ?? 'no-store',
  };

  return {
    status: 204,
    headers,
    cookies: options.cookies,
  };
}

function exceedsContentLength(
  contentLengthHeader: string | string[] | undefined,
  maxBytes: number,
): boolean {
  const raw = Array.isArray(contentLengthHeader)
    ? contentLengthHeader[0]
    : contentLengthHeader;
  if (typeof raw !== 'string') {
    return false;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > maxBytes;
}

export function parsePreparsedBody(
  rawBody: unknown,
  contentLengthHeader: string | string[] | undefined,
  options: ReadJsonBodyOptions = {},
): ReadJsonBodyResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const tooLargeMessage = options.tooLargeMessage ?? DEFAULT_MESSAGES.tooLarge;
  const emptyMessage = options.emptyMessage ?? DEFAULT_MESSAGES.empty;
  const invalidJsonMessage = options.invalidJsonMessage ?? DEFAULT_MESSAGES.invalidJson;

  if (exceedsContentLength(contentLengthHeader, maxBytes)) {
    return {
      ok: false,
      code: 'payload_too_large',
      status: 413,
      message: tooLargeMessage,
    };
  }

  if (rawBody === undefined || rawBody === null) {
    return {
      ok: false,
      code: 'empty_body',
      status: 400,
      message: emptyMessage,
    };
  }

  if (Buffer.isBuffer(rawBody)) {
    if (rawBody.byteLength > maxBytes) {
      return {
        ok: false,
        code: 'payload_too_large',
        status: 413,
        message: tooLargeMessage,
      };
    }
    const text = rawBody.toString('utf8');
    if (!text.trim()) {
      return {
        ok: false,
        code: 'empty_body',
        status: 400,
        message: emptyMessage,
      };
    }
    try {
      return { ok: true, data: JSON.parse(text) };
    } catch {
      return {
        ok: false,
        code: 'invalid_json',
        status: 400,
        message: invalidJsonMessage,
      };
    }
  }

  if (typeof rawBody === 'string') {
    if (Buffer.byteLength(rawBody, 'utf8') > maxBytes) {
      return {
        ok: false,
        code: 'payload_too_large',
        status: 413,
        message: tooLargeMessage,
      };
    }
    if (!rawBody.trim()) {
      return {
        ok: false,
        code: 'empty_body',
        status: 400,
        message: emptyMessage,
      };
    }
    try {
      return { ok: true, data: JSON.parse(rawBody) };
    } catch {
      return {
        ok: false,
        code: 'invalid_json',
        status: 400,
        message: invalidJsonMessage,
      };
    }
  }

  if (typeof rawBody === 'object') {
    try {
      const serialized = JSON.stringify(rawBody);
      if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
        return {
          ok: false,
          code: 'payload_too_large',
          status: 413,
          message: tooLargeMessage,
        };
      }
      return { ok: true, data: rawBody };
    } catch {
      return {
        ok: false,
        code: 'invalid_json',
        status: 400,
        message: invalidJsonMessage,
      };
    }
  }

  return {
    ok: false,
    code: 'invalid_json',
    status: 400,
    message: 'Định dạng dữ liệu không được hỗ trợ.',
  };
}

export function readJsonBodyFromStream(
  stream: Readable,
  contentLengthHeader: string | string[] | undefined,
  options: ReadJsonBodyOptions = {},
): Promise<ReadJsonBodyResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const tooLargeMessage = options.tooLargeMessage ?? DEFAULT_MESSAGES.tooLarge;
  const emptyMessage = options.emptyMessage ?? DEFAULT_MESSAGES.empty;
  const invalidJsonMessage = options.invalidJsonMessage ?? DEFAULT_MESSAGES.invalidJson;

  if (exceedsContentLength(contentLengthHeader, maxBytes)) {
    stream.resume();
    return Promise.resolve({
      ok: false,
      code: 'payload_too_large',
      status: 413,
      message: tooLargeMessage,
    });
  }

  return new Promise((resolve) => {
    const decoder = new StringDecoder('utf8');
    let text = '';
    let totalBytes = 0;
    let settled = false;

    const finish = (result: ReadJsonBodyResult) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    stream.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        finish({
          ok: false,
          code: 'payload_too_large',
          status: 413,
          message: tooLargeMessage,
        });
        stream.resume();
        return;
      }
      text += decoder.write(buf);
    });

    stream.on('end', () => {
      if (settled) return;
      text += decoder.end();
      if (!text.trim()) {
        finish({
          ok: false,
          code: 'empty_body',
          status: 400,
          message: emptyMessage,
        });
        return;
      }
      try {
        finish({ ok: true, data: JSON.parse(text) });
      } catch {
        finish({
          ok: false,
          code: 'invalid_json',
          status: 400,
          message: invalidJsonMessage,
        });
      }
    });

    stream.on('error', () => {
      finish({
        ok: false,
        code: 'read_error',
        status: 400,
        message: DEFAULT_MESSAGES.readError,
      });
    });
  });
}
