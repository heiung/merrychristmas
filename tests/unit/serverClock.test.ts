import { describe, expect, it } from 'vitest';
import {
  createAdjustableClock,
  createRuntimeClock,
  createSystemClock,
  isTestClockEnabled,
} from '../../server/clock';

describe('server/clock', () => {
  describe('isTestClockEnabled', () => {
    it('returns false unless ENABLE_TEST_CLOCK is explicitly "1"', () => {
      expect(isTestClockEnabled({})).toBe(false);
      expect(isTestClockEnabled({ ENABLE_TEST_CLOCK: '' })).toBe(false);
      expect(isTestClockEnabled({ ENABLE_TEST_CLOCK: '0' })).toBe(false);
      expect(isTestClockEnabled({ ENABLE_TEST_CLOCK: 'true' })).toBe(false);
    });

    it('returns true in non-production environments when ENABLE_TEST_CLOCK is "1"', () => {
      expect(isTestClockEnabled({ ENABLE_TEST_CLOCK: '1' })).toBe(true);
      expect(
        isTestClockEnabled({ ENABLE_TEST_CLOCK: '1', NODE_ENV: 'development' }),
      ).toBe(true);
      expect(
        isTestClockEnabled({ ENABLE_TEST_CLOCK: '1', NODE_ENV: 'test' }),
      ).toBe(true);
      expect(
        isTestClockEnabled({
          ENABLE_TEST_CLOCK: '1',
          NODE_ENV: 'test',
          VERCEL_ENV: 'preview',
        }),
      ).toBe(true);
    });

    it('always returns false in production even if ENABLE_TEST_CLOCK is "1"', () => {
      expect(
        isTestClockEnabled({ ENABLE_TEST_CLOCK: '1', NODE_ENV: 'production' }),
      ).toBe(false);
      expect(
        isTestClockEnabled({ ENABLE_TEST_CLOCK: '1', VERCEL_ENV: 'production' }),
      ).toBe(false);
      expect(
        isTestClockEnabled({
          ENABLE_TEST_CLOCK: '1',
          NODE_ENV: ' Production ',
        }),
      ).toBe(false);
      expect(
        isTestClockEnabled({
          ENABLE_TEST_CLOCK: '1',
          VERCEL_ENV: 'PRODUCTION',
        }),
      ).toBe(false);
    });
  });

  describe('createSystemClock', () => {
    it('reports real time from baseNow with zero offset', () => {
      let realMs = Date.parse('2026-12-20T10:00:00.000Z');
      const clock = createSystemClock(() => realMs);

      expect(clock.nowMs()).toBe(Date.parse('2026-12-20T10:00:00.000Z'));
      expect(clock.nowIso()).toBe('2026-12-20T10:00:00.000Z');
      expect(clock.now().getTime()).toBe(realMs);
      expect(clock.getOffsetMs()).toBe(0);

      realMs += 2500;
      expect(clock.nowIso()).toBe('2026-12-20T10:00:02.500Z');
    });
  });

  describe('createAdjustableClock', () => {
    it('shifts by offset and continues ticking rather than freezing time', () => {
      let realMs = Date.parse('2026-12-20T10:00:00.000Z');
      const clock = createAdjustableClock(() => realMs);

      clock.setOffsetMs(5 * 24 * 60 * 60 * 1000); // +5 days
      expect(clock.nowIso()).toBe('2026-12-25T10:00:00.000Z');
      expect(clock.getOffsetMs()).toBe(5 * 24 * 60 * 60 * 1000);

      // Real time advances by 3 seconds -> shifted clock also advances by 3 seconds
      realMs += 3000;
      expect(clock.nowIso()).toBe('2026-12-25T10:00:03.000Z');
    });

    it('supports advancing relative to current offset and resetting back to real time', () => {
      let realMs = Date.parse('2026-12-20T00:00:00.000Z');
      const clock = createAdjustableClock(() => realMs);

      clock.advanceByMs(60_000);
      clock.advanceByMs(30_000);
      expect(clock.getOffsetMs()).toBe(90_000);
      expect(clock.nowIso()).toBe('2026-12-20T00:01:30.000Z');

      clock.reset();
      expect(clock.getOffsetMs()).toBe(0);
      expect(clock.nowIso()).toBe('2026-12-20T00:00:00.000Z');
    });

    it('converts a target ISO timestamp into an offset so countdowns keep ticking', () => {
      let realMs = Date.parse('2026-12-20T08:00:00.000Z');
      const clock = createAdjustableClock(() => realMs);

      // Jump to 5 seconds before midnight Vietnam time (UTC+7) on 25/12
      clock.setTargetTime('2026-12-24T16:59:55.000Z');
      expect(clock.nowIso()).toBe('2026-12-24T16:59:55.000Z');

      // 6 seconds pass -> clock ticks past unlock time automatically
      realMs += 6000;
      expect(clock.nowIso()).toBe('2026-12-24T17:00:01.000Z');
    });

    it('rejects non-finite offsets and invalid target timestamps', () => {
      const clock = createAdjustableClock();

      expect(() => clock.setOffsetMs(Number.NaN)).toThrow();
      expect(() => clock.setOffsetMs(Number.POSITIVE_INFINITY)).toThrow();
      expect(() => clock.advanceByMs(Number.NaN)).toThrow();
      expect(() => clock.setTargetTime('not-a-date')).toThrow();
    });
  });

  describe('createRuntimeClock', () => {
    it('disables adjustment when test clock is not enabled or in production', () => {
      const defaultRuntime = createRuntimeClock({});
      expect(defaultRuntime.adjustable).toBeNull();
      expect(defaultRuntime.clock.getOffsetMs()).toBe(0);

      const prodRuntime = createRuntimeClock({
        ENABLE_TEST_CLOCK: '1',
        NODE_ENV: 'production',
      });
      expect(prodRuntime.adjustable).toBeNull();

      const vercelProdRuntime = createRuntimeClock({
        ENABLE_TEST_CLOCK: '1',
        VERCEL_ENV: 'production',
      });
      expect(vercelProdRuntime.adjustable).toBeNull();
    });

    it('exposes an adjustable clock linked to the runtime clock when enabled in non-prod', () => {
      let realMs = Date.parse('2026-12-20T00:00:00.000Z');
      const runtime = createRuntimeClock(
        { ENABLE_TEST_CLOCK: '1', NODE_ENV: 'test' },
        () => realMs,
      );

      expect(runtime.adjustable).not.toBeNull();
      runtime.adjustable!.advanceByMs(10_000);
      expect(runtime.clock.nowIso()).toBe('2026-12-20T00:00:10.000Z');
    });
  });
});
