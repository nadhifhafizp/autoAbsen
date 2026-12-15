export const API_BASE_URL: string;

export const BASE_HEADERS: Record<string, string>;

export const PAYLOAD_DEFAULTS: {
  attendancePath: string;
  attendanceExtra: Record<string, unknown>;
  dailyLogPath: string;
  dailyLogExtra: Record<string, unknown>;
  separateDailyLog: boolean;
};

export class MonevApiError extends Error {
  status: number;
  endpoint: string;
  body: unknown;
  constructor(
    message: string,
    options?: { status?: number; endpoint?: string; body?: unknown },
  );
}

export function getWibDate(now?: Date): string;
export function extractRefreshToken(headers: Headers): string;
export function buildAttendancePayload(
  participantId: string,
  date: string,
  entry?: { activity_log?: string; lesson_learned?: string; obstacles?: string },
  overrides?: { attendanceExtra?: Record<string, unknown> },
): Record<string, unknown>;
export function buildDailyLogPayload(
  participantId: string,
  date: string,
  entry: { activity_log: string; lesson_learned: string; obstacles: string },
  overrides?: { dailyLogExtra?: Record<string, unknown> },
): Record<string, unknown>;
export function refreshSession(
  refreshToken: string,
  fetchImpl?: typeof fetch,
): Promise<{ accessToken: string; refreshToken: string; raw: unknown }>;
export function getMe(
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<{ participantId: string | null; fullName: string | null; raw: unknown }>;
export function submitAttendance(
  accessToken: string,
  payload: Record<string, unknown>,
  options?: { fetchImpl?: typeof fetch; path?: string },
): Promise<unknown>;
export function submitDailyLog(
  accessToken: string,
  payload: Record<string, unknown>,
  options?: { fetchImpl?: typeof fetch; path?: string },
): Promise<unknown>;
export interface MonevHistoryRow {
  date: string;
  status: string;
  approval_status: string;
  activity_log: string;
  lesson_learned: string;
  obstacles: string;
}

export function fetchMonevHistory(
  accessToken: string,
  participantId: string,
  options?: { startDate?: string; endDate?: string; fetchImpl?: typeof fetch },
): Promise<MonevHistoryRow[]>;

export interface MonevHoliday {
  date: string;
  name: string;
}

export function fetchMonevHolidays(
  accessToken: string,
  options?: {
    provinceCode?: string;
    regencyCode?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<MonevHoliday[]>;

export function loginWithSiapkerja(
  username: string,
  password: string,
  fetchImpl?: typeof fetch,
): Promise<{ accessToken: string; refreshToken: string; raw: unknown }>;
