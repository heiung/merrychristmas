export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const FALLBACK_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

export type UnlockDateErrorCode =
  | 'required'
  | 'invalid_format'
  | 'invalid_date'
  | 'not_future'
  | 'too_far';

export type ValidateUnlockDateResult =
  | { ok: true; value: string }
  | { ok: false; code: UnlockDateErrorCode; message: string };

interface LocalDateTimeParts extends CalendarDateParts {
  hour: number;
  minute: number;
  second: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function pad4(value: number): string {
  return String(value).padStart(4, '0');
}

export function formatIsoCalendarDate(parts: CalendarDateParts): string {
  return `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  if (
    typeof timeZone !== 'string' ||
    timeZone.length === 0 ||
    timeZone.length > 100 ||
    timeZone.trim() !== timeZone ||
    /[\u0000-\u001F\u007F\s]/.test(timeZone)
  ) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function getBrowserTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && isValidTimeZone(resolved)) {
      return resolved;
    }
  } catch {
    // Ignore environments without full Intl timezone support
  }
  return FALLBACK_TIME_ZONE;
}

export function parseCalendarDate(value: string): CalendarDateParts | null {
  if (!ISO_DATE_REGEX.test(value)) {
    return null;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number.parseInt(yearStr, 10);
  const month = Number.parseInt(monthStr, 10);
  const day = Number.parseInt(dayStr, 10);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function getLocalDateTimeParts(date: Date, timeZone: string): LocalDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number.parseInt(part.value, 10);
        break;
      case 'month':
        month = Number.parseInt(part.value, 10);
        break;
      case 'day':
        day = Number.parseInt(part.value, 10);
        break;
      case 'hour':
        hour = Number.parseInt(part.value, 10);
        break;
      case 'minute':
        minute = Number.parseInt(part.value, 10);
        break;
      case 'second':
        second = Number.parseInt(part.value, 10);
        break;
    }
  }

  if (hour === 24) {
    hour = 0;
  }

  return { year, month, day, hour, minute, second };
}

export function getLocalCalendarDate(now: Date, timeZone: string): CalendarDateParts {
  const { year, month, day } = getLocalDateTimeParts(now, timeZone);
  return { year, month, day };
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getDefaultUnlockDate(now: Date, timeZone: string): string {
  const today = getLocalCalendarDate(now, timeZone);
  const targetYear = today.month === 12 && today.day >= 25 ? today.year + 1 : today.year;
  return formatIsoCalendarDate({ year: targetYear, month: 12, day: 25 });
}

export function getMinUnlockDate(now: Date, timeZone: string): string {
  const today = getLocalCalendarDate(now, timeZone);
  const tomorrow = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
  return formatIsoCalendarDate({
    year: tomorrow.getUTCFullYear(),
    month: tomorrow.getUTCMonth() + 1,
    day: tomorrow.getUTCDate(),
  });
}

export function getMaxUnlockDate(now: Date, timeZone: string): string {
  const today = getLocalCalendarDate(now, timeZone);
  const maxYear = today.year + 1;
  const maxDay = Math.min(today.day, lastDayOfMonth(maxYear, today.month));
  return formatIsoCalendarDate({ year: maxYear, month: today.month, day: maxDay });
}

export function validateUnlockDate(
  unlockDate: string,
  now: Date,
  timeZone: string,
): ValidateUnlockDateResult {
  const trimmed = unlockDate.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'required',
      message: 'Vui lòng chọn ngày mở.',
    };
  }

  if (!ISO_DATE_REGEX.test(trimmed)) {
    return {
      ok: false,
      code: 'invalid_format',
      message: 'Ngày mở không hợp lệ.',
    };
  }

  const parsed = parseCalendarDate(trimmed);
  if (!parsed) {
    return {
      ok: false,
      code: 'invalid_date',
      message: 'Ngày mở không hợp lệ.',
    };
  }

  const normalized = formatIsoCalendarDate(parsed);
  const todayIso = formatIsoCalendarDate(getLocalCalendarDate(now, timeZone));
  if (normalized <= todayIso) {
    return {
      ok: false,
      code: 'not_future',
      message: 'Ngày mở phải ở tương lai.',
    };
  }

  const maxIso = getMaxUnlockDate(now, timeZone);
  if (normalized > maxIso) {
    return {
      ok: false,
      code: 'too_far',
      message: 'Ngày mở tối đa trong vòng 1 năm.',
    };
  }

  return { ok: true, value: normalized };
}

function getTimeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = getLocalDateTimeParts(new Date(utcMs), timeZone);
  const localAsUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return localAsUtcMs - utcMs;
}

function matchesCalendarDate(parts: CalendarDateParts, target: CalendarDateParts): boolean {
  return (
    parts.year === target.year && parts.month === target.month && parts.day === target.day
  );
}

/**
 * Computes the exact UTC Date corresponding to 00:00:00 local wall time on
 * `unlockDate` (`YYYY-MM-DD`) in the given IANA `timeZone`.
 *
 * Handles positive, negative, fractional, and DST-transitioning zones (including
 * zones where spring-forward skips local 00:00 -> 01:00, selecting the earliest
 * valid instant on `unlockDate`).
 */
export function computeUnlockAtUtc(unlockDate: string, timeZone: string): Date {
  const target = parseCalendarDate(unlockDate);
  if (!target) {
    throw new RangeError(`Invalid calendar date: "${unlockDate}"`);
  }
  if (!isValidTimeZone(timeZone)) {
    throw new RangeError(`Invalid IANA time zone: "${timeZone}"`);
  }

  const targetAsUtcMs = Date.UTC(target.year, target.month - 1, target.day, 0, 0, 0);

  const offset1 = getTimeZoneOffsetMs(targetAsUtcMs, timeZone);
  const guess1 = targetAsUtcMs - offset1;

  const offset2 = getTimeZoneOffsetMs(guess1, timeZone);
  if (offset1 === offset2) {
    return new Date(guess1);
  }

  const guess2 = targetAsUtcMs - offset2;
  const local2 = getLocalDateTimeParts(new Date(guess2), timeZone);
  if (
    matchesCalendarDate(local2, target) &&
    local2.hour === 0 &&
    local2.minute === 0 &&
    local2.second === 0
  ) {
    return new Date(guess2);
  }

  const local1 = getLocalDateTimeParts(new Date(guess1), timeZone);
  if (matchesCalendarDate(local1, target)) {
    return new Date(guess1);
  }

  const offset3 = getTimeZoneOffsetMs(guess2, timeZone);
  return new Date(targetAsUtcMs - offset3);
}

export function formatUnlockDateVi(unlockDate: string): string {
  const parsed = parseCalendarDate(unlockDate);
  if (!parsed) {
    return unlockDate;
  }
  return `${pad2(parsed.day)}/${pad2(parsed.month)}/${pad4(parsed.year)}`;
}
