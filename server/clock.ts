export interface ServerClock {
  /** Current server time in Unix epoch milliseconds. */
  nowMs(): number;
  /** Current server time as a Date object. */
  now(): Date;
  /** Current server time as an ISO-8601 UTC string. */
  nowIso(): string;
  /** Active offset in milliseconds relative to real wall-clock time. */
  getOffsetMs(): number;
}

export interface AdjustableClock extends ServerClock {
  /** Replace the active offset relative to real wall-clock time. */
  setOffsetMs(offsetMs: number): void;
  /** Add a delta in milliseconds to the current offset. */
  advanceByMs(deltaMs: number): void;
  /** Shift the clock so now() starts at the given timestamp and keeps ticking forward. */
  setTargetTime(target: Date | string | number): void;
  /** Reset offset back to 0 (real wall-clock time). */
  reset(): void;
}

export interface RuntimeClock {
  clock: ServerClock;
  /** Non-null only when test clock shifting is explicitly enabled outside production. */
  adjustable: AdjustableClock | null;
}

/**
 * Test clock shifting is strictly opt-in via ENABLE_TEST_CLOCK=1 and is
 * unconditionally disabled whenever NODE_ENV or VERCEL_ENV is "production".
 */
export function isTestClockEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.ENABLE_TEST_CLOCK?.trim() !== '1') {
    return false;
  }

  const nodeEnv = env.NODE_ENV?.trim().toLowerCase();
  if (nodeEnv === 'production') {
    return false;
  }

  const vercelEnv = env.VERCEL_ENV?.trim().toLowerCase();
  if (vercelEnv === 'production') {
    return false;
  }

  return true;
}

export function createSystemClock(baseNow: () => number = () => Date.now()): ServerClock {
  return {
    nowMs: () => baseNow(),
    now: () => new Date(baseNow()),
    nowIso: () => new Date(baseNow()).toISOString(),
    getOffsetMs: () => 0,
  };
}

function assertFiniteMs(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number of milliseconds.`);
  }
}

export function createAdjustableClock(
  baseNow: () => number = () => Date.now(),
  initialOffsetMs = 0,
): AdjustableClock {
  assertFiniteMs(initialOffsetMs, 'initialOffsetMs');
  let offsetMs = Math.trunc(initialOffsetMs);

  const nowMs = (): number => baseNow() + offsetMs;

  return {
    nowMs,
    now: () => new Date(nowMs()),
    nowIso: () => new Date(nowMs()).toISOString(),
    getOffsetMs: () => offsetMs,
    setOffsetMs(nextOffsetMs: number): void {
      assertFiniteMs(nextOffsetMs, 'offsetMs');
      offsetMs = Math.trunc(nextOffsetMs);
    },
    advanceByMs(deltaMs: number): void {
      assertFiniteMs(deltaMs, 'deltaMs');
      offsetMs = Math.trunc(offsetMs + deltaMs);
    },
    setTargetTime(target: Date | string | number): void {
      const targetMs =
        target instanceof Date
          ? target.getTime()
          : typeof target === 'number'
            ? target
            : Date.parse(target);
      if (!Number.isFinite(targetMs)) {
        throw new RangeError('Target timestamp is not a valid date/time.');
      }
      offsetMs = Math.trunc(targetMs - baseNow());
    },
    reset(): void {
      offsetMs = 0;
    },
  };
}

export function createRuntimeClock(
  env: Record<string, string | undefined> = process.env,
  baseNow: () => number = () => Date.now(),
): RuntimeClock {
  if (!isTestClockEnabled(env)) {
    return {
      clock: createSystemClock(baseNow),
      adjustable: null,
    };
  }

  const adjustable = createAdjustableClock(baseNow);
  return {
    clock: adjustable,
    adjustable,
  };
}
