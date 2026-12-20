import { parseCalendarDate } from './treeDates.js';

export interface ServerCountdownAnchor {
  unlockAtMs: number;
  serverNowMs: number;
  capturedAtPerfMs: number;
}

export interface CountdownParts {
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isZero: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Returns the exact Owner pre-unlock waiting phrase per spec §2.5:
 * - "Chờ tới Giáng sinh nhé!" when unlockDate is December 25 (YYYY-12-25)
 * - "Chờ tới ngày dd/mm nhé!" for any other date
 */
export function getWaitingPhrase(unlockDate: string): string {
  const parsed = parseCalendarDate(unlockDate.trim());
  if (!parsed) {
    return 'Chờ tới ngày mở nhé!';
  }
  if (parsed.month === 12 && parsed.day === 25) {
    return 'Chờ tới Giáng sinh nhé!';
  }
  return `Chờ tới ngày ${pad2(parsed.day)}/${pad2(parsed.month)} nhé!`;
}

/**
 * Anchors the countdown to authoritative server timestamps (`unlockAt`, `serverNow`)
 * paired with a monotonic `performance.now()` snapshot taken at fetch completion so
 * client system/Date clock changes cannot skew the displayed countdown.
 */
export function createCountdownAnchor(
  unlockAt: string,
  serverNow: string,
  capturedAtPerfMs: number,
): ServerCountdownAnchor {
  return {
    unlockAtMs: Date.parse(unlockAt),
    serverNowMs: Date.parse(serverNow),
    capturedAtPerfMs,
  };
}

export function getRemainingUnlockMs(
  anchor: ServerCountdownAnchor,
  currentPerfMs: number,
): number {
  if (!Number.isFinite(anchor.unlockAtMs) || !Number.isFinite(anchor.serverNowMs)) {
    return 0;
  }
  const elapsedMs = Number.isFinite(currentPerfMs)
    ? Math.max(0, currentPerfMs - anchor.capturedAtPerfMs)
    : 0;
  return Math.max(0, anchor.unlockAtMs - anchor.serverNowMs - elapsedMs);
}

export function getCountdownParts(remainingMs: number): CountdownParts {
  const clampedMs = Number.isFinite(remainingMs) ? Math.max(0, remainingMs) : 0;
  const totalSeconds = Math.floor(clampedMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return {
    remainingMs: clampedMs,
    days,
    hours,
    minutes,
    seconds,
    isZero: clampedMs <= 0,
  };
}

export function formatCountdownValue(remainingMs: number): string {
  const { days, hours, minutes, seconds } = getCountdownParts(remainingMs);
  return `${days} ngày ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

export function formatCountdownLabel(remainingMs: number): string {
  return `⏳ Mở sau ${formatCountdownValue(remainingMs)}`;
}
