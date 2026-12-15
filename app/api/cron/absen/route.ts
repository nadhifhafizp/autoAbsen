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
import {
  acquireAbsenLock,
  getSchedules,
  getUser,
  listUserIds,
  releaseAbsenLock,
  saveUser,
  updateScheduleItem,
} from "@/lib/store";
import { sendStatusEmail } from "@/lib/notify";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getWibTimeHHMM(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(11, 16);
}

async function handleCron(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "CRON_SECRET belum dikonfigurasi." },
      { status: 500 },
    );
  }

  const { searchParams } = new URL(req.url);
  const force = searchParams.get("force") === "1";

  const now = new Date();
  const startedAt = Date.now();
  const today = getWibDate(now);
  const currentTime = getWibTimeHHMM(now);
  const userIds = await listUserIds();

  const results: Array<{
    participant_id: string;
    outcome: string;
    detail?: string;
  }> = [];

  let processedCount = 0;

  for (const uid of userIds) {
    const user = await getUser(uid);
    if (!user) continue;

    const schedules = await getSchedules(uid);
    const entry = schedules[today];
    if (!entry || entry.status !== "PENDING") continue;

    const targetTime =
      entry.target_time ??
      user.submit_time ??
      `${String(user.submit_hour).padStart(2, "0")}:00`;

    let stillPending = true;

    if (user.token_status === "ACTIVE" && (force || currentTime >= targetTime)) {
      if (Date.now() - startedAt > 7500) {
        results.push({
          participant_id: uid,
          outcome: "DEFERRED",
          detail: "Melewati batas waktu eksekusi aman, dilanjutkan siklus berikutnya.",
        });
        continue;
      }

      const locked = await acquireAbsenLock(uid);
      if (!locked) {
        results.push({
          participant_id: uid,
          outcome: "LOCKED",
          detail: "Sedang diproses oleh request lain.",
        });
        continue;
      }

      try {
        const freshUser = await getUser(uid);
        if (!freshUser || freshUser.token_status !== "ACTIVE") continue;

        // Anti-rate-limit jitter (1-2.5s) between consecutive user submissions.
        if (processedCount > 0) {
          const jitterMs = 1000 + Math.floor(Math.random() * 1500);
          await sleep(jitterMs);
        }
        processedCount += 1;

        let accessToken: string | null = null;
        try {
          const refreshed = await refreshSession(freshUser.refresh_token);
          accessToken = refreshed.accessToken;
          freshUser.refresh_token = refreshed.refreshToken;
          freshUser.updated_at = new Date().toISOString();
          await saveUser(freshUser);
        } catch (err) {
          if (err instanceof MonevApiError && (err.status === 401 || err.status === 403)) {
            freshUser.token_status = "EXPIRED";
            freshUser.updated_at = new Date().toISOString();
            await saveUser(freshUser);
            await sendStatusEmail({
              to: freshUser.notify_email,
              fullName: freshUser.full_name,
              date: today,
              status: "EXPIRED",
            });
            results.push({
              participant_id: uid,
              outcome: "EXPIRED",
              detail: "Refresh token ditolak (401/403).",
            });
          } else {
            const detail = err instanceof Error ? err.message : "Refresh gagal";
            await updateScheduleItem(uid, {
              ...entry,
              last_error: `Sementara gagal refresh (${detail}), akan dicoba ulang.`,
            });
            results.push({ participant_id: uid, outcome: "ERROR", detail });
          }
        }

        if (accessToken) {
          try {
            const existing = await fetchMonevHistory(accessToken, uid, {
              startDate: today,
              endDate: today,
            });
            if (existing.length > 0) {
              await updateScheduleItem(uid, {
                ...entry,
                status: "SUBMITTED",
                submitted_at: entry.submitted_at ?? new Date().toISOString(),
                last_error: "Sudah melakukan absen sebelumnya di MagangHub.",
              });
              results.push({
                participant_id: uid,
                outcome: "ALREADY_SUBMITTED",
                detail: "Sudah melakukan absen; refresh token tetap diperbarui.",
              });
              stillPending = false;
            } else {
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
                to: freshUser.notify_email,
                fullName: freshUser.full_name,
                date: today,
                status: "SUBMITTED",
              });

              results.push({ participant_id: uid, outcome: "SUBMITTED" });
              stillPending = false;
            }
          } catch (err) {
            const detail = err instanceof Error ? err.message : "Submit gagal";
            await updateScheduleItem(uid, {
              ...entry,
              status: "FAILED",
              last_error: detail,
            });
            await sendStatusEmail({
              to: freshUser.notify_email,
              fullName: freshUser.full_name,
              date: today,
              status: "FAILED",
              detail,
            });
            results.push({ participant_id: uid, outcome: "FAILED", detail });
            stillPending = false;
          }
        }
      } finally {
        await releaseAbsenLock(uid);
      }
    }

    if (stillPending && currentTime >= "21:00" && !entry.late_notified) {
      await sendStatusEmail({
        to: user.notify_email,
        fullName: user.full_name,
        date: today,
        status: "LATE_PENDING",
      });
      await updateScheduleItem(uid, { ...entry, late_notified: true });
      results.push({ participant_id: uid, outcome: "LATE_REMINDER_SENT" });
    }
  }

  return NextResponse.json({
    date: today,
    wib_time: currentTime,
    processed: processedCount,
    results,
  });
}

export async function GET(req: Request) {
  return handleCron(req);
}

export async function POST(req: Request) {
  return handleCron(req);
}
