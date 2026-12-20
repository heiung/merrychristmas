import { isTestClockEnabled, type AdjustableClock, type ServerClock } from '../clock.js';
import { jsonResponse, type ApiRequest, type ApiResponse } from '../http.js';

const TEST_CLOCK_MAX_BODY_BYTES = 4 * 1024;

export interface TestClockHandlerContext {
  clock: ServerClock;
  adjustableClock: AdjustableClock | null;
  env: Record<string, string | undefined>;
}

/**
 * Test-only clock shift endpoint (/api/__test/clock).
 * Always returns 404 unless ENABLE_TEST_CLOCK=1 AND neither NODE_ENV nor VERCEL_ENV
 * is "production" AND an AdjustableClock was injected.
 */
export async function handleTestClock(
  req: ApiRequest,
  ctx: TestClockHandlerContext,
): Promise<ApiResponse> {
  if (!isTestClockEnabled(ctx.env) || !ctx.adjustableClock) {
    return jsonResponse(404, { error: 'Not found.' });
  }

  if (req.method === 'GET') {
    return jsonResponse(200, {
      serverNow: ctx.clock.nowIso(),
      offsetMs: ctx.clock.getOffsetMs(),
    });
  }

  if (req.method === 'DELETE') {
    ctx.adjustableClock.reset();
    return jsonResponse(200, {
      serverNow: ctx.clock.nowIso(),
      offsetMs: ctx.clock.getOffsetMs(),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { error: 'Method not allowed.' },
      { headers: { Allow: 'GET, POST, DELETE' } },
    );
  }

  const bodyResult = await req.readJsonBody({
    maxBytes: TEST_CLOCK_MAX_BODY_BYTES,
    emptyMessage: 'Missing clock shift payload.',
    invalidJsonMessage: 'Invalid JSON payload.',
  });

  if (!bodyResult.ok) {
    return jsonResponse(bodyResult.status, { error: bodyResult.message });
  }

  if (!bodyResult.data || typeof bodyResult.data !== 'object' || Array.isArray(bodyResult.data)) {
    return jsonResponse(400, {
      error: 'Expected a JSON object with exactly one of: targetIso, offsetMs, advanceMs.',
    });
  }

  const payload = bodyResult.data as Record<string, unknown>;
  const hasTargetIso = payload.targetIso !== undefined;
  const hasOffsetMs = payload.offsetMs !== undefined;
  const hasAdvanceMs = payload.advanceMs !== undefined;
  const providedCount = Number(hasTargetIso) + Number(hasOffsetMs) + Number(hasAdvanceMs);

  if (providedCount !== 1) {
    return jsonResponse(400, {
      error: 'Provide exactly one of: targetIso (ISO string), offsetMs (number), or advanceMs (number).',
    });
  }

  try {
    if (hasTargetIso) {
      if (typeof payload.targetIso !== 'string' || !payload.targetIso.trim()) {
        return jsonResponse(400, { error: 'targetIso must be a valid ISO-8601 timestamp.' });
      }
      ctx.adjustableClock.setTargetTime(payload.targetIso);
    } else if (hasOffsetMs) {
      if (typeof payload.offsetMs !== 'number') {
        return jsonResponse(400, { error: 'offsetMs must be a finite number.' });
      }
      ctx.adjustableClock.setOffsetMs(payload.offsetMs);
    } else if (hasAdvanceMs) {
      if (typeof payload.advanceMs !== 'number') {
        return jsonResponse(400, { error: 'advanceMs must be a finite number.' });
      }
      ctx.adjustableClock.advanceByMs(payload.advanceMs);
    }
  } catch (error) {
    return jsonResponse(400, {
      error: error instanceof Error ? error.message : 'Invalid clock shift parameters.',
    });
  }

  return jsonResponse(200, {
    serverNow: ctx.clock.nowIso(),
    offsetMs: ctx.clock.getOffsetMs(),
  });
}
