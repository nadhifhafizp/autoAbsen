import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { signValue, verifySignedValue } from "./crypto";
import type { UserRecord } from "./store";

export const SESSION_COOKIE_NAME = "autoabsen_uid";

export async function getSessionUserId(): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return verifySignedValue(raw);
}

export function setSessionCookie(res: NextResponse, participantId: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, signValue(participantId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function parseSubmitSchedule(body: {
  submit_time?: unknown;
  submit_hour?: unknown;
}): { submit_hour: number; submit_time: string } {
  if (typeof body.submit_time === "string") {
    const raw = body.submit_time.trim().replace(".", ":");
    if (/^\d{1,2}$/.test(raw)) {
      const h = Number(raw);
      if (h >= 0 && h <= 23) {
        return { submit_hour: h, submit_time: `${String(h).padStart(2, "0")}:00` };
      }
    }
    const m = /^(\d{1,2}):([0-5]\d)$/.exec(raw);
    if (m) {
      const h = Number(m[1]);
      if (h >= 0 && h <= 23) {
        return {
          submit_hour: h,
          submit_time: `${String(h).padStart(2, "0")}:${m[2]}`,
        };
      }
    }
  }
  const parsed = Number(body.submit_hour ?? 17);
  const hour =
    Number.isInteger(parsed) && parsed >= 0 && parsed <= 23 ? parsed : 17;
  return {
    submit_hour: hour,
    submit_time: `${String(hour).padStart(2, "0")}:00`,
  };
}

export function sanitizeUser(user: UserRecord) {
  return {
    participant_id: user.participant_id,
    full_name: user.full_name,
    token_status: user.token_status,
    submit_hour: user.submit_hour,
    submit_time:
      user.submit_time ?? `${String(user.submit_hour).padStart(2, "0")}:00`,
    notify_email: user.notify_email ?? null,
    updated_at: user.updated_at,
  };
}
