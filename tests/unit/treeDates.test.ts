import { describe, expect, it } from 'vitest';
import {
  computeUnlockAtUtc,
  formatUnlockDateVi,
  getDefaultUnlockDate,
  getMaxUnlockDate,
  getMinUnlockDate,
  isValidTimeZone,
  validateUnlockDate,
} from '../../shared/treeDates';

describe('shared/treeDates', () => {
  describe('getDefaultUnlockDate', () => {
    it('returns December 25 of the current year when today is before Dec 25 in the owner timezone', () => {
      // 2026-12-24 23:30:00 in Asia/Ho_Chi_Minh (UTC+7)
      const beforeChristmasHcm = new Date('2026-12-24T16:30:00.000Z');
      expect(getDefaultUnlockDate(beforeChristmasHcm, 'Asia/Ho_Chi_Minh')).toBe('2026-12-25');

      // Early in the year
      const janFirst = new Date('2027-01-01T00:00:00.000Z');
      expect(getDefaultUnlockDate(janFirst, 'Asia/Ho_Chi_Minh')).toBe('2027-12-25');
    });

    it('returns December 25 of next year when today is Dec 25 or later in the owner timezone', () => {
      // Exact 00:00:00 on 2026-12-25 in Asia/Ho_Chi_Minh (2026-12-24T17:00:00Z)
      const onChristmasMidnightHcm = new Date('2026-12-24T17:00:00.000Z');
      expect(getDefaultUnlockDate(onChristmasMidnightHcm, 'Asia/Ho_Chi_Minh')).toBe('2027-12-25');

      // 2026-12-26 in Asia/Ho_Chi_Minh
      const afterChristmasHcm = new Date('2026-12-26T05:00:00.000Z');
      expect(getDefaultUnlockDate(afterChristmasHcm, 'Asia/Ho_Chi_Minh')).toBe('2027-12-25');

      // 2026-12-31 23:59 in America/New_York (2027-01-01T04:59:00Z) -> still Dec 31, 2026 locally -> 2027-12-25
      const newYearsEveNy = new Date('2027-01-01T04:59:00.000Z');
      expect(getDefaultUnlockDate(newYearsEveNy, 'America/New_York')).toBe('2027-12-25');
    });

    it('respects the timezone boundary on Dec 24/25 UTC', () => {
      // 2026-12-24T18:00:00Z is:
      // - 2026-12-25 01:00 in Asia/Ho_Chi_Minh -> already Dec 25 -> 2027-12-25
      // - 2026-12-24 13:00 in America/New_York -> still Dec 24 -> 2026-12-25
      const boundaryInstant = new Date('2026-12-24T18:00:00.000Z');
      expect(getDefaultUnlockDate(boundaryInstant, 'Asia/Ho_Chi_Minh')).toBe('2027-12-25');
      expect(getDefaultUnlockDate(boundaryInstant, 'America/New_York')).toBe('2026-12-25');
    });
  });

  describe('validateUnlockDate', () => {
    const now = new Date('2026-12-20T05:00:00.000Z'); // 2026-12-20 12:00 in Asia/Ho_Chi_Minh

    it('accepts tomorrow, Dec 25, and exactly 1 year from today', () => {
      expect(validateUnlockDate('2026-12-21', now, 'Asia/Ho_Chi_Minh')).toEqual({
        ok: true,
        value: '2026-12-21',
      });
      expect(validateUnlockDate('2026-12-25', now, 'Asia/Ho_Chi_Minh')).toEqual({
        ok: true,
        value: '2026-12-25',
      });
      expect(validateUnlockDate('2027-12-20', now, 'Asia/Ho_Chi_Minh')).toEqual({
        ok: true,
        value: '2027-12-20',
      });
    });

    it('rejects empty string, malformed format, and nonexistent calendar dates', () => {
      const empty = validateUnlockDate('', now, 'Asia/Ho_Chi_Minh');
      expect(empty.ok).toBe(false);
      if (!empty.ok) {
        expect(empty.code).toBe('required');
        expect(empty.message).toBe('Vui lòng chọn ngày mở.');
      }

      const malformed = validateUnlockDate('25/12/2026', now, 'Asia/Ho_Chi_Minh');
      expect(malformed.ok).toBe(false);
      if (!malformed.ok) {
        expect(malformed.code).toBe('invalid_format');
      }

      const feb30 = validateUnlockDate('2027-02-30', now, 'Asia/Ho_Chi_Minh');
      expect(feb30.ok).toBe(false);
      if (!feb30.ok) {
        expect(feb30.code).toBe('invalid_date');
      }

      const nonLeapFeb29 = validateUnlockDate('2027-02-29', now, 'Asia/Ho_Chi_Minh');
      expect(nonLeapFeb29.ok).toBe(false);

      // Leap year 2028-02-29 is valid when within 1 year
      const leapNow = new Date('2027-06-01T00:00:00.000Z');
      expect(validateUnlockDate('2028-02-29', leapNow, 'UTC')).toEqual({
        ok: true,
        value: '2028-02-29',
      });
    });

    it('rejects past dates and today in the owner timezone', () => {
      const past = validateUnlockDate('2026-12-19', now, 'Asia/Ho_Chi_Minh');
      expect(past.ok).toBe(false);
      if (!past.ok) {
        expect(past.code).toBe('not_future');
        expect(past.message).toBe('Ngày mở phải ở tương lai.');
      }

      const today = validateUnlockDate('2026-12-20', now, 'Asia/Ho_Chi_Minh');
      expect(today.ok).toBe(false);
      if (!today.ok) {
        expect(today.code).toBe('not_future');
        expect(today.message).toBe('Ngày mở phải ở tương lai.');
      }

      // Cross-timezone boundary: 2026-12-20T02:00:00Z is Dec 20 in HCM (reject Dec 20)
      // but Dec 19 21:00 in America/New_York (accept Dec 20 as tomorrow!).
      const crossTzNow = new Date('2026-12-20T02:00:00.000Z');
      expect(validateUnlockDate('2026-12-20', crossTzNow, 'Asia/Ho_Chi_Minh').ok).toBe(false);
      expect(validateUnlockDate('2026-12-20', crossTzNow, 'America/New_York').ok).toBe(true);
    });

    it('rejects dates more than 1 year from today and clamps leap-day +1 year to Feb 28', () => {
      const tooFar = validateUnlockDate('2027-12-21', now, 'Asia/Ho_Chi_Minh');
      expect(tooFar.ok).toBe(false);
      if (!tooFar.ok) {
        expect(tooFar.code).toBe('too_far');
        expect(tooFar.message).toBe('Ngày mở tối đa trong vòng 1 năm.');
      }

      const leapDay = new Date('2028-02-29T12:00:00.000Z');
      expect(getMinUnlockDate(leapDay, 'UTC')).toBe('2028-03-01');
      expect(getMaxUnlockDate(leapDay, 'UTC')).toBe('2029-02-28');
      expect(validateUnlockDate('2029-02-28', leapDay, 'UTC').ok).toBe(true);
      expect(validateUnlockDate('2029-03-01', leapDay, 'UTC').ok).toBe(false);
    });
  });

  describe('computeUnlockAtUtc', () => {
    it('computes exact UTC instant for 00:00 local time in Asia/Ho_Chi_Minh (UTC+7)', () => {
      const result = computeUnlockAtUtc('2026-12-25', 'Asia/Ho_Chi_Minh');
      expect(result.toISOString()).toBe('2026-12-24T17:00:00.000Z');
    });

    it('computes exact UTC instant for negative timezones including standard and DST offsets', () => {
      // America/New_York winter (EST, UTC-5)
      expect(computeUnlockAtUtc('2026-12-25', 'America/New_York').toISOString()).toBe(
        '2026-12-25T05:00:00.000Z',
      );
      // America/New_York summer (EDT, UTC-4)
      expect(computeUnlockAtUtc('2026-07-04', 'America/New_York').toISOString()).toBe(
        '2026-07-04T04:00:00.000Z',
      );
      // America/New_York DST transition day (2026-03-08 switches at 02:00 AM, so midnight is still EST UTC-5)
      expect(computeUnlockAtUtc('2026-03-08', 'America/New_York').toISOString()).toBe(
        '2026-03-08T05:00:00.000Z',
      );
      // Day after DST starts (midnight is EDT UTC-4)
      expect(computeUnlockAtUtc('2026-03-09', 'America/New_York').toISOString()).toBe(
        '2026-03-09T04:00:00.000Z',
      );
      // America/Los_Angeles winter (PST, UTC-8) and summer (PDT, UTC-7)
      expect(computeUnlockAtUtc('2026-12-25', 'America/Los_Angeles').toISOString()).toBe(
        '2026-12-25T08:00:00.000Z',
      );
      expect(computeUnlockAtUtc('2026-07-04', 'America/Los_Angeles').toISOString()).toBe(
        '2026-07-04T07:00:00.000Z',
      );
    });

    it('handles half-hour offsets and midnight DST spring-forward transitions', () => {
      // Asia/Kolkata (UTC+5:30)
      expect(computeUnlockAtUtc('2026-12-25', 'Asia/Kolkata').toISOString()).toBe(
        '2026-12-24T18:30:00.000Z',
      );
      // Europe/London summer (BST, UTC+1) and winter (GMT, UTC+0)
      expect(computeUnlockAtUtc('2026-07-01', 'Europe/London').toISOString()).toBe(
        '2026-06-30T23:00:00.000Z',
      );
      expect(computeUnlockAtUtc('2026-12-25', 'Europe/London').toISOString()).toBe(
        '2026-12-25T00:00:00.000Z',
      );
      // America/Havana spring-forward occurs at 00:00 -> 01:00 on 2026-03-08;
      // first valid instant on 2026-03-08 is 01:00 CDT = 05:00Z
      expect(computeUnlockAtUtc('2026-03-08', 'America/Havana').toISOString()).toBe(
        '2026-03-08T05:00:00.000Z',
      );
    });

    it('throws on invalid calendar date or invalid timezone', () => {
      expect(() => computeUnlockAtUtc('2026-02-30', 'Asia/Ho_Chi_Minh')).toThrow();
      expect(() => computeUnlockAtUtc('2026-12-25', 'Mars/Olympus_Mons')).toThrow();
    });
  });

  describe('isValidTimeZone & formatUnlockDateVi', () => {
    it('validates IANA timezones and rejects bogus or whitespace-padded strings', () => {
      expect(isValidTimeZone('Asia/Ho_Chi_Minh')).toBe(true);
      expect(isValidTimeZone('America/New_York')).toBe(true);
      expect(isValidTimeZone('UTC')).toBe(true);

      expect(isValidTimeZone('')).toBe(false);
      expect(isValidTimeZone('  Asia/Ho_Chi_Minh  ')).toBe(false);
      expect(isValidTimeZone('Invalid/Timezone')).toBe(false);
      expect(isValidTimeZone('GMT+99')).toBe(false);
    });

    it('formats YYYY-MM-DD as dd/mm/yyyy', () => {
      expect(formatUnlockDateVi('2026-12-25')).toBe('25/12/2026');
      expect(formatUnlockDateVi('2027-01-05')).toBe('05/01/2027');
    });
  });
});
