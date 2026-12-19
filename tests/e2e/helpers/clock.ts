import type { APIRequestContext } from '@playwright/test';

export interface ServerClockSnapshot {
  serverNow: string;
  offsetMs: number;
}

export type ClockShiftPayload =
  | { targetIso: string }
  | { offsetMs: number }
  | { advanceMs: number };

export async function getServerClock(
  request: APIRequestContext,
): Promise<ServerClockSnapshot> {
  const response = await request.get('/api/__test/clock');
  if (!response.ok()) {
    throw new Error(`GET /api/__test/clock failed with status ${response.status()}`);
  }
  return (await response.json()) as ServerClockSnapshot;
}

export async function shiftServerClock(
  request: APIRequestContext,
  payload: ClockShiftPayload,
): Promise<ServerClockSnapshot> {
  const response = await request.post('/api/__test/clock', {
    data: payload,
  });
  if (!response.ok()) {
    throw new Error(`POST /api/__test/clock failed with status ${response.status()}`);
  }
  return (await response.json()) as ServerClockSnapshot;
}

export async function resetServerClock(
  request: APIRequestContext,
): Promise<ServerClockSnapshot> {
  const response = await request.delete('/api/__test/clock');
  if (!response.ok()) {
    throw new Error(`DELETE /api/__test/clock failed with status ${response.status()}`);
  }
  return (await response.json()) as ServerClockSnapshot;
}
