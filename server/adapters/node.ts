import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiApp } from '../app.js';
import { parseCookies } from '../cookies.js';
import {
  jsonResponse,
  parsePreparsedBody,
  readJsonBodyFromStream,
  type ApiRequest,
  type ApiResponse,
  type ReadJsonBodyOptions,
  type ReadJsonBodyResult,
} from '../http.js';

export interface NodeRequestWithOptionalBody extends IncomingMessage {
  body?: unknown;
}

export interface ToApiRequestOptions {
  /** Explicit route path override (used by Vercel handlers with dynamic route params). */
  routePath?: string;
}

function normalizeHeaders(
  headers: IncomingMessage['headers'],
): Record<string, string | string[] | undefined> {
  const normalized: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    normalized[key.toLowerCase()] = value;
  }
  return normalized;
}

export function toApiRequest(
  req: NodeRequestWithOptionalBody,
  options: ToApiRequestOptions = {},
): ApiRequest {
  const headers = normalizeHeaders(req.headers);
  const parsedUrl = new URL(options.routePath ?? req.url ?? '/', 'http://localhost');
  const socket = req.socket as { remoteAddress?: string; encrypted?: boolean } | undefined;

  let cachedBodyPromise: Promise<ReadJsonBodyResult> | null = null;

  const readJsonBody = (readOptions?: ReadJsonBodyOptions): Promise<ReadJsonBodyResult> => {
    if (cachedBodyPromise) {
      return cachedBodyPromise;
    }

    const contentLength = headers['content-length'];

    if ('body' in req) {
      let rawBody: unknown;
      try {
        rawBody = req.body;
      } catch {
        cachedBodyPromise = Promise.resolve({
          ok: false,
          code: 'invalid_json',
          status: 400,
          message:
            readOptions?.invalidJsonMessage ??
            'Dữ liệu JSON không hợp lệ. Vui lòng thử gửi lại.',
        });
        return cachedBodyPromise;
      }

      if (rawBody !== undefined) {
        cachedBodyPromise = Promise.resolve(
          parsePreparsedBody(rawBody, contentLength, readOptions),
        );
        return cachedBodyPromise;
      }
    }

    if (req.readableEnded || typeof req.on !== 'function') {
      cachedBodyPromise = Promise.resolve(
        parsePreparsedBody(undefined, contentLength, readOptions),
      );
      return cachedBodyPromise;
    }

    cachedBodyPromise = readJsonBodyFromStream(req, contentLength, readOptions);
    return cachedBodyPromise;
  };

  return {
    method: (req.method ?? 'GET').toUpperCase(),
    pathname: parsedUrl.pathname,
    searchParams: parsedUrl.searchParams,
    headers,
    cookies: parseCookies(headers.cookie),
    remoteAddress: socket?.remoteAddress,
    encrypted: Boolean(socket?.encrypted),
    readJsonBody,
  };
}

export function writeApiResponse(res: ServerResponse, response: ApiResponse): void {
  res.statusCode = response.status;

  let hasCacheControl = false;
  let hasContentTypeOptions = false;

  if (response.headers) {
    for (const [key, value] of Object.entries(response.headers)) {
      const lower = key.toLowerCase();
      if (lower === 'cache-control') hasCacheControl = true;
      if (lower === 'x-content-type-options') hasContentTypeOptions = true;
      res.setHeader(key, value);
    }
  }

  if (!hasContentTypeOptions) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
  if (!hasCacheControl) {
    res.setHeader('Cache-Control', 'no-store');
  }

  if (response.cookies && response.cookies.length > 0) {
    res.setHeader('Set-Cookie', response.cookies);
  }

  if (response.status === 204 || response.body === undefined) {
    res.end();
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(response.body));
}

export function createNodeApiHandler(
  app: ApiApp,
): (req: NodeRequestWithOptionalBody, res: ServerResponse, next?: () => void) => Promise<void> {
  return async (req, res, next) => {
    let apiReq: ApiRequest;
    try {
      apiReq = toApiRequest(req);
    } catch {
      if (next) {
        next();
        return;
      }
      writeApiResponse(res, jsonResponse(400, { error: 'URL yêu cầu không hợp lệ.' }));
      return;
    }

    try {
      const apiRes = await app.handleRequest(apiReq);
      if (apiRes === null) {
        if (next) {
          next();
          return;
        }
        writeApiResponse(res, jsonResponse(404, { error: 'Không tìm thấy đường dẫn API.' }));
        return;
      }
      writeApiResponse(res, apiRes);
    } catch {
      writeApiResponse(
        res,
        jsonResponse(500, { error: 'Máy chủ gặp lỗi nội bộ. Vui lòng thử lại sau.' }),
      );
    }
  };
}
