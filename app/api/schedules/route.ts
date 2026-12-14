import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";
import {
  deleteSchedule,
  getSchedules,
  upsertSchedules,
  type ScheduleItem,
} from "@/lib/store";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function randomTimeBetween(startHhmm: string, endHhmm: string): string {
  const min = toMinutes(startHhmm);
  const max = toMinutes(endHhmm);
  const firstSlot = Math.ceil(min / 15) * 15;
  const lastSlot = Math.floor(max / 15) * 15;

  if (firstSlot <= lastSlot) {
    const slotCount = Math.floor((lastSlot - firstSlot) / 15) + 1;
    const pickedSlot = firstSlot + Math.floor(Math.random() * slotCount) * 15;
    return fromMinutes(pickedSlot);
  }

  const picked = min + Math.floor(Math.random() * (max - min + 1));
  return fromMinutes(picked);
}

function expandDateRange(
  startDate: string,
  endDate: string,
  skipWeekends: boolean,
): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);

  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error("Format tanggal tidak valid.");
  }
  if (cursor > end) {
    throw new Error("Tanggal mulai tidak boleh lebih besar dari tanggal akhir.");
  }

  while (cursor <= end) {
    const day = cursor.getUTCDay();
    if (!skipWeekends || (day !== 0 && day !== 6)) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    if (dates.length > 45) {
      throw new Error("Maksimal 45 hari per pengisian sekaligus.");
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export async function POST(req: Request) {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    const body = (await req.json()) as {
      date?: unknown;
      start_date?: unknown;
      end_date?: unknown;
      skip_weekends?: unknown;
      time_mode?: unknown;
      submit_time?: unknown;
      time_start?: unknown;
      time_end?: unknown;
      activity_log?: unknown;
      lesson_learned?: unknown;
      obstacles?: unknown;
    };

    const activityLog =
      typeof body.activity_log === "string" ? body.activity_log.trim() : "";
    const lessonLearned =
      typeof body.lesson_learned === "string" ? body.lesson_learned.trim() : "";
    const obstacles =
      typeof body.obstacles === "string" ? body.obstacles.trim() : "";

    if (!activityLog || !lessonLearned || !obstacles) {
      return NextResponse.json(
        { error: "activity_log, lesson_learned, dan obstacles wajib diisi." },
        { status: 400 },
      );
    }

    if (
      activityLog.length < 100 ||
      lessonLearned.length < 100 ||
      obstacles.length < 100
    ) {
      return NextResponse.json(
        {
          error:
            "activity_log, lesson_learned, dan obstacles masing-masing minimal 100 karakter.",
        },
        { status: 400 },
      );
    }

    let targetDates: string[];
    if (typeof body.start_date === "string" && typeof body.end_date === "string") {
      if (!DATE_RE.test(body.start_date) || !DATE_RE.test(body.end_date)) {
        return NextResponse.json(
          { error: "Format tanggal rentang harus YYYY-MM-DD." },
          { status: 400 },
        );
      }
      targetDates = expandDateRange(
        body.start_date,
        body.end_date,
        Boolean(body.skip_weekends),
      );
    } else if (typeof body.date === "string" && DATE_RE.test(body.date)) {
      targetDates = [body.date];
    } else {
      return NextResponse.json(
        { error: "Pilih tanggal (YYYY-MM-DD) atau rentang tanggal yang valid." },
        { status: 400 },
      );
    }

    if (targetDates.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada hari kerja dalam rentang tanggal yang dipilih." },
        { status: 400 },
      );
    }

    let fixedTargetTime: string | undefined;
    let randomRange: { start: string; end: string } | null = null;

    if (body.time_mode === "random") {
      const startT =
        typeof body.time_start === "string" ? body.time_start.trim() : "";
      const endT =
        typeof body.time_end === "string" ? body.time_end.trim() : "";
      if (!TIME_RE.test(startT) || !TIME_RE.test(endT)) {
        return NextResponse.json(
          { error: "Rentang jam acak harus berformat HH:MM (contoh 16:00 dan 18:00)." },
          { status: 400 },
        );
      }
      if (toMinutes(startT) > toMinutes(endT)) {
        return NextResponse.json(
          { error: "Jam mulai tidak boleh lebih besar dari jam akhir." },
          { status: 400 },
        );
      }
      randomRange = { start: startT, end: endT };
    } else if (
      typeof body.submit_time === "string" &&
      TIME_RE.test(body.submit_time.trim())
    ) {
      fixedTargetTime = body.submit_time.trim();
    }

    const existing = await getSchedules(uid);
    const items: ScheduleItem[] = [];
    for (const date of targetDates) {
      if (existing[date]?.status === "SUBMITTED") continue;
      items.push({
        date,
        activity_log: activityLog,
        lesson_learned: lessonLearned,
        obstacles,
        target_time: randomRange
          ? randomTimeBetween(randomRange.start, randomRange.end)
          : fixedTargetTime,
        status: "PENDING",
        submitted_at: null,
        last_error: null,
      });
    }

    const updated =
      items.length > 0 ? await upsertSchedules(uid, items) : existing;
    const schedules = Object.values(updated).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    return NextResponse.json({
      saved_count: items.length,
      schedules,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal menyimpan jadwal.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date") ?? "";
    if (!DATE_RE.test(date)) {
      return NextResponse.json(
        { error: "Parameter ?date=YYYY-MM-DD tidak valid." },
        { status: 400 },
      );
    }

    const updated = await deleteSchedule(uid, date);
    const schedules = Object.values(updated).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return NextResponse.json({ schedules });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal menghapus jadwal.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
