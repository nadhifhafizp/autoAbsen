import { NextResponse } from "next/server";
import {
  MonevApiError,
  PAYLOAD_DEFAULTS,
  buildAttendancePayload,
  buildDailyLogPayload,
  fetchMonevHistory,
  getWibDate,
  refreshSession,
  submitAttendance,
  submitDailyLog,
} from "@/monev.js";
import { getSessionUserId, sanitizeUser } from "@/lib/auth";
import {
  acquireAbsenLock,
  getSchedules,
  getUser,
  releaseAbsenLock,
  saveUser,
  updateScheduleItem,
} from "@/lib/store";
import { sendStatusEmail } from "@/lib/notify";

export async function POST() {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    const user = await getUser(uid);
    if (!user) {
      return NextResponse.json(
        { error: "Sesi user tidak ditemukan." },
        { status: 404 },
      );
    }

    const today = getWibDate();
    const scheduleMap = await getSchedules(uid);
    const entry = scheduleMap[today];

    if (!entry) {
      return NextResponse.json(
        { error: `Tidak ada jadwal untuk hari ini (${today}). Buat jadwal ${today} dulu.` },
        { status: 400 },
      );
    }
    if (entry.status === "SUBMITTED") {
      return NextResponse.json(
        { error: `Jadwal ${today} sudah disubmit pada ${entry.submitted_at}.` },
        { status: 400 },
      );
    }

    const locked = await acquireAbsenLock(uid);
    if (!locked) {
      return NextResponse.json(
        { error: "Absen untuk akun ini sedang diproses. Coba beberapa detik lagi." },
        { status: 409 },
      );
    }

    try {
      let accessToken: string;
    try {
      const refreshed = await refreshSession(user.refresh_token);
      accessToken = refreshed.accessToken;
      user.refresh_token = refreshed.refreshToken;
      user.token_status = "ACTIVE";
      user.updated_at = new Date().toISOString();
      await saveUser(user);
    } catch (err) {
      if (err instanceof MonevApiError && (err.status === 401 || err.status === 403)) {
        user.token_status = "EXPIRED";
        user.updated_at = new Date().toISOString();
        await saveUser(user);
        await sendStatusEmail({
          to: user.notify_email,
          fullName: user.full_name,
          date: today,
          status: "EXPIRED",
        });
        return NextResponse.json(
          { error: "Refresh token kedaluwarsa (401). Silakan login ulang." },
          { status: 401 },
        );
      }
      throw err;
    }

    try {
      const existing = await fetchMonevHistory(accessToken, uid, {
        startDate: today,
        endDate: today,
      });
      if (existing.length > 0) {
        const msg = `Sudah melakukan absen untuk tanggal ${today}. Token sesi tetap diperbarui.`;
        await updateScheduleItem(uid, {
          ...entry,
          status: "SUBMITTED",
          submitted_at: entry.submitted_at ?? new Date().toISOString(),
          last_error: msg,
        });
        const updatedMap = await getSchedules(uid);
        const schedules = Object.values(updatedMap).sort((a, b) =>
          a.date.localeCompare(b.date),
        );
        return NextResponse.json(
          { error: msg, user: sanitizeUser(user), schedules },
          { status: 409 },
        );
      }

      const attendancePayload = buildAttendancePayload(uid, today, entry);
      await submitAttendance(accessToken, attendancePayload);

      if (PAYLOAD_DEFAULTS.separateDailyLog) {
        const dailyLogPayload = buildDailyLogPayload(uid, today, entry);
        await submitDailyLog(accessToken, dailyLogPayload);
      }

      const submittedAt = new Date().toISOString();
      await updateScheduleItem(uid, {
        ...entry,
        status: "SUBMITTED",
        submitted_at: submittedAt,
        last_error: null,
      });

      await sendStatusEmail({
        to: user.notify_email,
        fullName: user.full_name,
        date: today,
        status: "SUBMITTED",
      });

      const updatedMap = await getSchedules(uid);
      const schedules = Object.values(updatedMap).sort((a, b) =>
        a.date.localeCompare(b.date),
      );

      return NextResponse.json({
        outcome: "SUBMITTED",
        date: today,
        user: sanitizeUser(user),
        schedules,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Submit gagal";
      await updateScheduleItem(uid, {
        ...entry,
        status: "FAILED",
        last_error: detail,
      });
      await sendStatusEmail({
        to: user.notify_email,
        fullName: user.full_name,
        date: today,
        status: "FAILED",
        detail,
      });
      const updatedMap = await getSchedules(uid);
      const schedules = Object.values(updatedMap).sort((a, b) =>
        a.date.localeCompare(b.date),
      );

      return NextResponse.json(
        { error: detail, user: sanitizeUser(user), schedules },
        { status: 502 },
      );
    }
    } finally {
      await releaseAbsenLock(uid);
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal menjalankan submit.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
