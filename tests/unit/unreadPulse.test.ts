import { describe, expect, it } from 'vitest';
import {
  UNREAD_PULSE_PERIOD_SEC,
  computeUnreadGlowState,
} from '../../src/three/letters/unreadPulse';

describe('unreadPulse', () => {
  it('uses a slow pulse period >= 1.0s strictly below the 3 Hz photosensitivity threshold', () => {
    expect(UNREAD_PULSE_PERIOD_SEC).toBeGreaterThanOrEqual(1.0);
    const frequencyHz = 1 / UNREAD_PULSE_PERIOD_SEC;
    expect(frequencyHz).toBeLessThan(3);
  });

  it('returns inactive zero glow when unread is false or undefined regardless of elapsedSec or reducedMotion', () => {
    const times = [0, 0.25, 0.75, 1.5, 4.2, 19.8];

    for (const unread of [false, undefined] as const) {
      for (const reducedMotion of [false, true]) {
        for (const elapsedSec of times) {
          expect(
            computeUnreadGlowState({
              unread,
              reducedMotion,
              elapsedSec,
              slot: 3,
            }),
          ).toEqual({
            active: false,
            emissiveIntensity: 0,
            haloOpacity: 0,
            scaleBoost: 0,
          });
        }
      }
    }
  });

  it('produces a constant positive static warm glow with zero oscillation when reducedMotion is true', () => {
    const baseline = computeUnreadGlowState({
      unread: true,
      reducedMotion: true,
      elapsedSec: 0,
      slot: 0,
    });

    expect(baseline.active).toBe(true);
    expect(baseline.emissiveIntensity).toBeGreaterThan(0);
    expect(baseline.emissiveIntensity).toBeLessThanOrEqual(1);
    expect(baseline.haloOpacity).toBeGreaterThan(0);
    expect(baseline.haloOpacity).toBeLessThanOrEqual(1);
    expect(baseline.scaleBoost).toBe(0);

    for (const elapsedSec of [0.1, 0.5, 1.0, 1.75, 4.33, 42.0]) {
      for (const slot of [0, 3, 7, 13]) {
        const sample = computeUnreadGlowState({
          unread: true,
          reducedMotion: true,
          elapsedSec,
          slot,
        });
        expect(sample).toEqual(baseline);
      }
    }
  });

  it('oscillates smoothly and periodically with period UNREAD_PULSE_PERIOD_SEC when unread is true and reducedMotion is false', () => {
    const steps = 120; // 60 Hz over a 2.0s cycle
    const dt = UNREAD_PULSE_PERIOD_SEC / steps;

    let minEmissive = Infinity;
    let maxEmissive = -Infinity;
    let minHalo = Infinity;
    let maxHalo = -Infinity;
    let minScale = Infinity;
    let maxScale = -Infinity;
    let maxStepEmissiveDelta = 0;

    let prev = computeUnreadGlowState({
      unread: true,
      reducedMotion: false,
      elapsedSec: 0,
      slot: 0,
    });

    for (let i = 0; i <= steps; i += 1) {
      const t = i * dt;
      const cur = computeUnreadGlowState({
        unread: true,
        reducedMotion: false,
        elapsedSec: t,
        slot: 0,
      });

      expect(cur.active).toBe(true);
      expect(cur.emissiveIntensity).toBeGreaterThan(0);
      expect(cur.emissiveIntensity).toBeLessThanOrEqual(1);
      expect(cur.haloOpacity).toBeGreaterThan(0);
      expect(cur.haloOpacity).toBeLessThanOrEqual(1);
      expect(cur.scaleBoost).toBeGreaterThanOrEqual(0);
      expect(cur.scaleBoost).toBeLessThanOrEqual(0.06);

      minEmissive = Math.min(minEmissive, cur.emissiveIntensity);
      maxEmissive = Math.max(maxEmissive, cur.emissiveIntensity);
      minHalo = Math.min(minHalo, cur.haloOpacity);
      maxHalo = Math.max(maxHalo, cur.haloOpacity);
      minScale = Math.min(minScale, cur.scaleBoost);
      maxScale = Math.max(maxScale, cur.scaleBoost);

      if (i > 0) {
        maxStepEmissiveDelta = Math.max(
          maxStepEmissiveDelta,
          Math.abs(cur.emissiveIntensity - prev.emissiveIntensity),
        );
      }
      prev = cur;
    }

    // Noticeable warm breathing amplitude (not flat)
    expect(maxEmissive - minEmissive).toBeGreaterThanOrEqual(0.25);
    expect(maxHalo - minHalo).toBeGreaterThanOrEqual(0.25);
    expect(maxScale - minScale).toBeGreaterThan(0.01);

    // Smooth curve with no abrupt strobe jumps between 60 Hz frames
    expect(maxStepEmissiveDelta).toBeLessThan(0.04);

    // Repeats cleanly after exactly one full period
    for (const t of [0, 0.37, 0.91, 1.44]) {
      const a = computeUnreadGlowState({ unread: true, reducedMotion: false, elapsedSec: t, slot: 2 });
      const b = computeUnreadGlowState({
        unread: true,
        reducedMotion: false,
        elapsedSec: t + UNREAD_PULSE_PERIOD_SEC,
        slot: 2,
      });
      expect(b.emissiveIntensity).toBeCloseTo(a.emissiveIntensity, 6);
      expect(b.haloOpacity).toBeCloseTo(a.haloOpacity, 6);
      expect(b.scaleBoost).toBeCloseTo(a.scaleBoost, 6);
    }

    // Half-period apart from a peak is at the opposite side of the wave (period is NOT shorter)
    const quarterT = UNREAD_PULSE_PERIOD_SEC * 0.25;
    const atQuarter = computeUnreadGlowState({
      unread: true,
      reducedMotion: false,
      elapsedSec: quarterT,
      slot: 0,
    });
    const atThreeQuarter = computeUnreadGlowState({
      unread: true,
      reducedMotion: false,
      elapsedSec: quarterT + UNREAD_PULSE_PERIOD_SEC * 0.5,
      slot: 0,
    });
    expect(Math.abs(atQuarter.emissiveIntensity - atThreeQuarter.emissiveIntensity)).toBeGreaterThan(
      0.25,
    );
  });

  it('staggers phase softly across slots 0..13, guards non-finite values, and supports zero-allocation out reuse', () => {
    const slotValues = Array.from({ length: 14 }, (_, slot) =>
      computeUnreadGlowState({
        unread: true,
        reducedMotion: false,
        elapsedSec: 0.4,
        slot,
      }),
    );

    const distinctEmissives = new Set(slotValues.map((s) => s.emissiveIntensity.toFixed(4)));
    expect(distinctEmissives.size).toBeGreaterThan(4);

    for (const s of slotValues) {
      expect(s.active).toBe(true);
      expect(Number.isFinite(s.emissiveIntensity)).toBe(true);
      expect(Number.isFinite(s.haloOpacity)).toBe(true);
      expect(Number.isFinite(s.scaleBoost)).toBe(true);
    }

    // Guards NaN / Infinity safely
    const safeSample = computeUnreadGlowState({
      unread: true,
      reducedMotion: false,
      elapsedSec: Number.NaN,
      slot: Number.POSITIVE_INFINITY,
    });
    expect(safeSample.active).toBe(true);
    expect(Number.isFinite(safeSample.emissiveIntensity)).toBe(true);
    expect(Number.isFinite(safeSample.haloOpacity)).toBe(true);
    expect(Number.isFinite(safeSample.scaleBoost)).toBe(true);

    // Zero-allocation out-parameter reuse returns exact same object reference & values
    const scratch = { active: false, emissiveIntensity: 0, haloOpacity: 0, scaleBoost: 0 };
    const returned = computeUnreadGlowState(
      { unread: true, reducedMotion: false, elapsedSec: 0.73, slot: 5 },
      scratch,
    );
    expect(returned).toBe(scratch);
    expect(returned).toEqual(
      computeUnreadGlowState({ unread: true, reducedMotion: false, elapsedSec: 0.73, slot: 5 }),
    );

    // Flipping unread -> false clears every field on the reused scratch object immediately
    const cleared = computeUnreadGlowState(
      { unread: false, reducedMotion: false, elapsedSec: 0.73, slot: 5 },
      scratch,
    );
    expect(cleared).toBe(scratch);
    expect(cleared).toEqual({
      active: false,
      emissiveIntensity: 0,
      haloOpacity: 0,
      scaleBoost: 0,
    });
  });
});
