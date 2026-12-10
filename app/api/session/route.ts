import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getSessionUserId,
  parseSubmitSchedule,
  sanitizeUser,
} from "@/lib/auth";
import { getSchedules, getUser, saveUser } from "@/lib/store";

export async function GET() {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ user: null, schedules: [] });
    }

    const user = await getUser(uid);
    if (!user) {
      const res = NextResponse.json({ user: null, schedules: [] });
      clearSessionCookie(res);
      return res;
    }

    const scheduleMap = await getSchedules(uid);
    const schedules = Object.values(scheduleMap).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    return NextResponse.json({ user: sanitizeUser(user), schedules });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal memuat sesi.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    const user = await getUser(uid);
    if (!user) {
      return NextResponse.json(
        { error: "Sesi tidak ditemukan." },
        { status: 404 },
      );
    }

    const body = (await req.json()) as {
      submit_hour?: unknown;
      submit_time?: unknown;
      notify_email?: unknown;
    };

    if (body.submit_hour !== undefined || body.submit_time !== undefined) {
      const { submit_hour, submit_time } = parseSubmitSchedule(body);
      user.submit_hour = submit_hour;
      user.submit_time = submit_time;
    }

    if (body.notify_email !== undefined) {
      const email =
        typeof body.notify_email === "string" ? body.notify_email.trim() : "";
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json(
          { error: "Format email notifikasi tidak valid." },
          { status: 400 },
        );
      }
      user.notify_email = email || null;
    }

    user.updated_at = new Date().toISOString();
    await saveUser(user);

    return NextResponse.json({ user: sanitizeUser(user) });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal memperbarui jam eksekusi.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
