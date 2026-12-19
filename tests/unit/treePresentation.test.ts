import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCountdownAnchor,
  formatCountdownLabel,
  getCountdownParts,
  getRemainingUnlockMs,
  getWaitingPhrase,
} from '../../shared/treePresentation';

describe('shared/treePresentation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getWaitingPhrase', () => {
    it('returns the Christmas phrase when unlockDate is December 25 in any year', () => {
      expect(getWaitingPhrase('2026-12-25')).toBe('Chờ tới Giáng sinh nhé!');
      expect(getWaitingPhrase('2027-12-25')).toBe('Chờ tới Giáng sinh nhé!');
    });

    it('returns "Chờ tới ngày dd/mm nhé!" with zero-padded day and month for non-Christmas dates', () => {
      expect(getWaitingPhrase('2027-01-01')).toBe('Chờ tới ngày 01/01 nhé!');
      expect(getWaitingPhrase('2027-02-14')).toBe('Chờ tới ngày 14/02 nhé!');
      expect(getWaitingPhrase('2026-12-24')).toBe('Chờ tới ngày 24/12 nhé!');
      expect(getWaitingPhrase('2026-12-26')).toBe('Chờ tới ngày 26/12 nhé!');
      expect(getWaitingPhrase('2027-09-05')).toBe('Chờ tới ngày 05/09 nhé!');
    });
  });

  describe('server-anchored countdown', () => {
    it('formats remaining time as "⏳ Mở sau {d} ngày {hh:mm:ss}" with zero-padded clock fields', () => {
      // 4 days, 12 hours, 5 minutes, 9 seconds = 389_109_000 ms
      const anchor = createCountdownAnchor(
        '2026-12-24T17:00:00.000Z',
        '2026-12-20T04:54:51.000Z',
        1000,
      );

      const remaining = getRemainingUnlockMs(anchor, 1000);
      expect(remaining).toBe(389_109_000);
      expect(getCountdownParts(remaining)).toEqual({
        remainingMs: 389_109_000,
        days: 4,
        hours: 12,
        minutes: 5,
        seconds: 9,
        isZero: false,
      });
      expect(formatCountdownLabel(remaining)).toBe('⏳ Mở sau 4 ngày 12:05:09');
    });

    it('ticks down using elapsed monotonic time since fetch and clamps cleanly at zero', () => {
      const anchor = createCountdownAnchor(
        '2026-12-24T17:00:00.000Z',
        '2026-12-24T16:59:55.000Z',
        2500,
      );

      // 2.2 seconds elapsed -> 2.8 seconds remaining -> displays 00:00:02 and is NOT zero yet
      const midRemaining = getRemainingUnlockMs(anchor, 4700);
      expect(midRemaining).toBe(2800);
      expect(getCountdownParts(midRemaining).isZero).toBe(false);
      expect(formatCountdownLabel(midRemaining)).toBe('⏳ Mở sau 0 ngày 00:00:02');

      // 4.5 seconds elapsed -> 500ms left -> still not zero so we do not refetch early
      const nearZero = getRemainingUnlockMs(anchor, 7000);
      expect(nearZero).toBe(500);
      expect(getCountdownParts(nearZero).isZero).toBe(false);
      expect(formatCountdownLabel(nearZero)).toBe('⏳ Mở sau 0 ngày 00:00:00');

      // 5+ seconds elapsed -> clamped to 0 and isZero = true
      const pastZero = getRemainingUnlockMs(anchor, 8000);
      expect(pastZero).toBe(0);
      expect(getCountdownParts(pastZero).isZero).toBe(true);
      expect(formatCountdownLabel(pastZero)).toBe('⏳ Mở sau 0 ngày 00:00:00');
    });

    it('ignores client Date.now() manipulation completely', () => {
      // Skew client Date.now() forward by +10 days past unlockAt
      const tenDaysMs = 10 * 24 * 60 * 60 * 1000;
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-20T05:00:00.000Z') + tenDaysMs);

      const anchor = createCountdownAnchor(
        '2026-12-24T17:00:00.000Z',
        '2026-12-20T05:00:00.000Z',
        500,
      );

      // 10 seconds after fetch: must still be 4 days 11:59:50 regardless of Date.now()
      const remaining = getRemainingUnlockMs(anchor, 10_500);
      expect(formatCountdownLabel(remaining)).toBe('⏳ Mở sau 4 ngày 11:59:50');
    });
  });
});
