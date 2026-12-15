import { NextResponse } from "next/server";
import {
  MonevApiError,
  fetchMonevHistory,
  fetchMonevHolidays,
  getMe,
  getWibDate,
  refreshSession,
} from "@/monev.js";
import { getSessionUserId, sanitizeUser } from "@/lib/auth";
import {
  acquireAbsenLock,
  getUser,
  releaseAbsenLock,
  saveUser,
  type UserRecord,
} from "@/lib/store";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface PeriodItem {
  index: number;
  label: string;
  start: string;
  end: string;
}

function addMonthsYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, d));
  return target.toISOString().slice(0, 10);
}

function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function buildPeriods(startYmd: string, endYmd: string): PeriodItem[] {
  const periods: PeriodItem[] = [];
  let cursor = startYmd;
  let index = 1;
  while (cursor <= endYmd && index <= 24) {
    const nextCursor = addMonthsYmd(cursor, 1);
    const rawEnd = addDaysYmd(nextCursor, -1);
    const end = rawEnd < endYmd ? rawEnd : endYmd;
    periods.push({ index, label: `Periode ${index}`, start: cursor, end });
    cursor = nextCursor;
    index += 1;
  }
  return periods;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedStart = searchParams.get("start") ?? undefined;
    const requestedEnd = searchParams.get("end") ?? undefined;

    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    let locked = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (await acquireAbsenLock(uid)) {
        locked = true;
        break;
      }
      await sleep(800);
    }

    if (!locked) {
      return NextResponse.json(
        {
          error:
            "Sesi sedang disinkronkan oleh proses lain. Silakan klik Refresh beberapa detik lagi.",
        },
        { status: 409 },
      );
    }

    let user: UserRecord | null = null;
    let accessToken: string;
    try {
      user = await getUser(uid);
      if (!user) {
        return NextResponse.json(
          { error: "Sesi user tidak ditemukan." },
          { status: 404 },
        );
      }

      try {
        const refreshed = await refreshSession(user.refresh_token);
        accessToken = refreshed.accessToken;
        user.refresh_token = refreshed.refreshToken;
        user.token_status = "ACTIVE";
        user.updated_at = new Date().toISOString();
        await saveUser(user);
      } catch (err) {
        if (
          err instanceof MonevApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          user.token_status = "EXPIRED";
          user.updated_at = new Date().toISOString();
          await saveUser(user);
          return NextResponse.json(
            {
              error: "Sesi MagangHub kedaluwarsa (401). Silakan masuk ulang.",
              user: sanitizeUser(user),
            },
            { status: 401 },
          );
        }
        throw err;
      }
    } finally {
      await releaseAbsenLock(uid);
    }

    let periods: PeriodItem[] = [];
    let offDays: string[] = ["SATURDAY", "SUNDAY"];
    let provinceCode = "";
    let regencyCode = "";

    try {
      const me = await getMe(accessToken);
      const rawData = (me.raw as { data?: Record<string, unknown> })?.data ?? {};
      const startIso = rawData.internship_start_date;
      const endIso = rawData.internship_end_date;
      if (typeof startIso === "string" && typeof endIso === "string") {
        periods = buildPeriods(startIso.slice(0, 10), endIso.slice(0, 10));
      }
      if (Array.isArray(rawData.off_days)) {
        offDays = rawData.off_days.filter(
          (d): d is string => typeof d === "string",
        );
      }
      if (typeof rawData.internship_location_province_code === "string") {
        provinceCode = rawData.internship_location_province_code;
      }
      if (typeof rawData.internship_location_regency_code === "string") {
        regencyCode = rawData.internship_location_regency_code;
      }
    } catch {
      // Fallback to requested/current month bounds if /me metadata is unavailable.
    }

    const today = getWibDate();

    // Fallback to standard 10th-to-9th periods if /me did not return internship dates.
    if (periods.length === 0) {
      const [y, m, d] = today.split("-").map(Number);
      const anchorMonth = d >= 10 ? m : m - 1;
      const baseStart = new Date(Date.UTC(y, anchorMonth - 1 - 4, 10))
        .toISOString()
        .slice(0, 10);
      const baseEnd = new Date(Date.UTC(y, anchorMonth - 1 + 2, 9))
        .toISOString()
        .slice(0, 10);
      periods = buildPeriods(baseStart, baseEnd);
    }

    let activePeriodIndex = periods.findIndex(
      (p) => today >= p.start && today <= p.end,
    );
    if (activePeriodIndex < 0 && periods.length > 0) {
      activePeriodIndex = periods.length - 1;
    }

    const activePeriod =
      activePeriodIndex >= 0 ? periods[activePeriodIndex] : null;
    const startDate = requestedStart ?? activePeriod?.start;
    const endDate = requestedEnd ?? activePeriod?.end;

    const [rows, holidays] = await Promise.all([
      fetchMonevHistory(accessToken, uid, { startDate, endDate }),
      fetchMonevHolidays(accessToken, { provinceCode, regencyCode }).catch(
        () => [],
      ),
    ]);
    return NextResponse.json({
      rows,
      holidays,
      periods,
      active_period_index: activePeriodIndex,
      off_days: offDays,
      fetched_at: new Date().toISOString(),
      user: sanitizeUser(user),
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Gagal mengambil riwayat dari MagangHub.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
