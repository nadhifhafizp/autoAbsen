"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PwaInstallButton } from "@/components/PwaInstallButton";
import { TutorialModal, type TourViewConfig } from "@/components/TutorialModal";

interface UserInfo {
  participant_id: string;
  full_name: string | null;
  token_status: "ACTIVE" | "EXPIRED";
  submit_hour: number;
  submit_time?: string;
  notify_email?: string | null;
  updated_at: string;
}

interface ScheduleItem {
  date: string;
  activity_log: string;
  lesson_learned: string;
  obstacles: string;
  target_time?: string;
  status: "PENDING" | "SUBMITTED" | "FAILED";
  submitted_at: string | null;
  last_error: string | null;
}

interface MonevHistoryRow {
  date: string;
  status: string;
  approval_status: string;
  activity_log: string;
  lesson_learned: string;
  obstacles: string;
}

const ATTENDANCE_LABEL: Record<string, string> = {
  PRESENT: "Hadir",
  ON_LEAVE: "Izin",
  ABSENT: "Tidak Hadir",
};

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const DAY_INDEX_TO_NAME = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

interface PeriodInfo {
  index: number;
  label: string;
  start: string;
  end: string;
}

function getMonthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatShortDate(ymd: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${ymd}T00:00:00Z`));
}

function buildRangeGrid(startYmd: string, endYmd: string): Array<string | null> {
  const first = new Date(`${startYmd}T00:00:00Z`);
  const end = new Date(`${endYmd}T00:00:00Z`);
  const mondayOffset = (first.getUTCDay() + 6) % 7;

  const cells: Array<string | null> = Array(mondayOffset).fill(null);
  const cur = new Date(first);
  while (cur <= end) {
    cells.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

function normalizeTime24(raw: string): string | null {
  const clean = raw.trim().replace(".", ":");
  if (/^\d{1,2}$/.test(clean)) {
    const h = Number(clean);
    return h >= 0 && h <= 23 ? `${String(h).padStart(2, "0")}:00` : null;
  }
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(clean);
  if (!m) return null;
  const h = Number(m[1]);
  return h >= 0 && h <= 23 ? `${String(h).padStart(2, "0")}:${m[2]}` : null;
}

function getTodayWib(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const STATUS_STYLE: Record<ScheduleItem["status"], string> = {
  PENDING: "bg-yellow text-ink",
  SUBMITTED: "bg-lime text-ink",
  FAILED: "bg-pink text-ink",
};

export default function HomePage() {
  const todayWib = useMemo(() => getTodayWib(), []);

  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);

  // Onboarding / reconnect form
  const [siapUsername, setSiapUsername] = useState("");
  const [siapPassword, setSiapPassword] = useState("");
  const [submitTime, setSubmitTime] = useState("17:00");
  const [timeMode, setTimeMode] = useState<"fixed" | "random">("random");
  const [timeStart, setTimeStart] = useState("16:00");
  const [timeEnd, setTimeEnd] = useState("18:00");
  const [connecting, setConnecting] = useState(false);
  const [connectMsg, setConnectMsg] = useState<string | null>(null);

  // Schedule form (single vs weekly/monthly range)
  const [mode, setMode] = useState<"single" | "range">("range");
  const [singleDate, setSingleDate] = useState(todayWib);
  const [startDate, setStartDate] = useState(todayWib);
  const [endDate, setEndDate] = useState(() => addDays(todayWib, 6));
  const [skipWeekends, setSkipWeekends] = useState(true);
  const [activityLog, setActivityLog] = useState("");
  const [lessonLearned, setLessonLearned] = useState("");
  const [obstacles, setObstacles] = useState("");
  const [aiTopic, setAiTopic] = useState("");
  const [generatingAi, setGeneratingAi] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [scheduleMsg, setScheduleMsg] = useState<string | null>(null);
  const [runNowMsg, setRunNowMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"create" | "queue" | "calendar">(
    "create",
  );
  const [filter, setFilter] = useState<"ALL" | ScheduleItem["status"]>("ALL");
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const preTourStateRef = useRef<{
    activeTab: "create" | "queue" | "calendar";
    mode: "single" | "range";
    timeMode: "fixed" | "random";
    filter: "ALL" | ScheduleItem["status"];
  } | null>(null);

  const handleTourStart = useCallback(() => {
    preTourStateRef.current = { activeTab, mode, timeMode, filter };
  }, [activeTab, mode, timeMode, filter]);

  const handleTourEnsureView = useCallback((view: TourViewConfig) => {
    if (view.tab) setActiveTab(view.tab);
    if (view.mode) setMode(view.mode);
    if (view.timeMode) setTimeMode(view.timeMode);
    if (view.filter) setFilter(view.filter);
  }, []);

  const handleTourEnd = useCallback(() => {
    const snap = preTourStateRef.current;
    if (snap) {
      setActiveTab(snap.activeTab);
      setMode(snap.mode);
      setTimeMode(snap.timeMode);
      setFilter(snap.filter);
      preTourStateRef.current = null;
    }
  }, []);
  const [historyRows, setHistoryRows] = useState<MonevHistoryRow[]>([]);
  const [holidays, setHolidays] = useState<Array<{ date: string; name: string }>>([]);
  const [periods, setPeriods] = useState<PeriodInfo[]>([]);
  const [activePeriodIdx, setActivePeriodIdx] = useState(-1);
  const [offDays, setOffDays] = useState<string[]>(["SATURDAY", "SUNDAY"]);
  const [historyMonth, setHistoryMonth] = useState(() => todayWib.slice(0, 7));
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(
    todayWib,
  );
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyFetchedAt, setHistoryFetchedAt] = useState<string | null>(null);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const res = await fetch("/api/session", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat sesi.");
      setUser(data.user);
      setSchedules(data.schedules ?? []);
      if (data.user?.submit_time) {
        setSubmitTime(data.user.submit_time);
      } else if (data.user?.submit_hour !== undefined) {
        setSubmitTime(`${String(data.user.submit_hour).padStart(2, "0")}:00`);
      }
    } catch (err) {
      setPageError(
        err instanceof Error ? err.message : "Gagal terhubung ke server.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  async function handleSiapkerjaLogin(e: React.FormEvent) {
    e.preventDefault();
    setConnecting(true);
    setConnectMsg(null);
    try {
      const res = await fetch("/api/auth/siapkerja", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: siapUsername,
          password: siapPassword,
          submit_time: submitTime,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Login SIAPkerja gagal.");
      setUser(data.user);
      setSchedules(data.schedules ?? []);
      setSiapPassword("");
      setConnectMsg("Login SIAPkerja berhasil dan sesi otomatis tersambung.");
    } catch (err) {
      setConnectMsg(
        err instanceof Error ? err.message : "Terjadi kesalahan login.",
      );
    } finally {
      setConnecting(false);
    }
  }

  async function handleUpdateTime() {
    const normalized = normalizeTime24(submitTime);
    if (!normalized) {
      setScheduleMsg("Format jam harus HH:MM (contoh 17:00 atau 20).");
      return;
    }
    setSubmitTime(normalized);
    if (!user) return;
    try {
      const res = await fetch("/api/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submit_time: normalized }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memperbarui jam.");
      if (data.user) setUser(data.user);
      setScheduleMsg(`Jam eksekusi diperbarui ke ${normalized} WIB.`);
    } catch (err) {
      setScheduleMsg(
        err instanceof Error ? err.message : "Gagal memperbarui jam.",
      );
    }
  }

  function handleTimeBlur() {
    const normalized = normalizeTime24(submitTime);
    if (normalized) setSubmitTime(normalized);
  }

  async function handleLogout() {
    await fetch("/api/session", { method: "DELETE" });
    setUser(null);
    setSchedules([]);
    setConnectMsg(null);
    setScheduleMsg(null);
    setRunNowMsg(null);
  }

  async function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    setSavingSchedule(true);
    setScheduleMsg(null);
    try {
      let timePayload: Record<string, string> = {};

      if (timeMode === "random") {
        const normStart = normalizeTime24(timeStart);
        const normEnd = normalizeTime24(timeEnd);
        if (!normStart || !normEnd) {
          throw new Error("Format rentang jam acak harus HH:MM (contoh 16:00 dan 18:00).");
        }
        setTimeStart(normStart);
        setTimeEnd(normEnd);
        timePayload = {
          time_mode: "random",
          time_start: normStart,
          time_end: normEnd,
        };
      } else {
        const normalizedTime = normalizeTime24(submitTime);
        if (!normalizedTime) {
          throw new Error("Format jam harus HH:MM (contoh 17:00 atau 20).");
        }
        setSubmitTime(normalizedTime);
        timePayload = {
          time_mode: "fixed",
          submit_time: normalizedTime,
        };

        const timeRes = await fetch("/api/session", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submit_time: normalizedTime }),
        });
        const timeData = await timeRes.json();
        if (timeRes.ok && timeData.user) setUser(timeData.user);
      }

      const payload =
        mode === "single"
          ? {
            date: singleDate,
            activity_log: activityLog,
            lesson_learned: lessonLearned,
            obstacles,
            ...timePayload,
          }
          : {
            start_date: startDate,
            end_date: endDate,
            skip_weekends: skipWeekends,
            activity_log: activityLog,
            lesson_learned: lessonLearned,
            obstacles,
            ...timePayload,
          };

      const res = await fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan jadwal.");

      setSchedules(data.schedules ?? []);
      setScheduleMsg(
        `Berhasil menjadwalkan ${data.saved_count} hari kerja ke antrean otomatis.`,
      );
    } catch (err) {
      setScheduleMsg(
        err instanceof Error ? err.message : "Gagal menyimpan jadwal.",
      );
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleGenerateAi() {
    setGeneratingAi(true);
    setScheduleMsg(null);
    try {
      const res = await fetch("/api/generate-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: aiTopic }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal membuat draf AI.");
      setActivityLog(data.activity_log ?? "");
      setLessonLearned(data.lesson_learned ?? "");
      setObstacles(data.obstacles ?? "");
      setScheduleMsg("Draf AI berhasil dibuat. Cek isian lalu klik Simpan Jadwal.");
    } catch (err) {
      setScheduleMsg(
        err instanceof Error ? err.message : "Gagal membuat draf AI.",
      );
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleDeleteSchedule(date: string) {
    const res = await fetch(
      `/api/schedules?date=${encodeURIComponent(date)}`,
      { method: "DELETE" },
    );
    const data = await res.json();
    if (res.ok) {
      setSchedules(data.schedules ?? []);
    }
  }

  async function handleRunNow() {
    setRunningNow(true);
    setRunNowMsg(null);
    try {
      const res = await fetch("/api/schedules/run-now", { method: "POST" });
      const data = await res.json();
      if (data.user) setUser(data.user);
      if (data.schedules) setSchedules(data.schedules);
      if (!res.ok) throw new Error(data.error || "Gagal submit sekarang.");
      setRunNowMsg(`Berhasil submit absen & logbook untuk ${data.date}.`);
    } catch (err) {
      setRunNowMsg(
        err instanceof Error ? err.message : "Gagal menjalankan submit.",
      );
    } finally {
      setRunningNow(false);
    }
  }

  const handleLoadHistory = useCallback(
    async (opts?: { periodIndex?: number; month?: string }) => {
      setLoadingHistory(true);
      setHistoryError(null);
      let url = "/api/history";

      if (opts?.periodIndex !== undefined && periods[opts.periodIndex]) {
        const p = periods[opts.periodIndex];
        setActivePeriodIdx(opts.periodIndex);
        url = `/api/history?start=${encodeURIComponent(p.start)}&end=${encodeURIComponent(p.end)}`;
      } else if (opts?.month) {
        setHistoryMonth(opts.month);
        const { start, end } = getMonthBounds(opts.month);
        url = `/api/history?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
      }

      try {
        const res = await fetch(url, { cache: "no-store" });
        const data = await res.json();
        if (data.user) setUser(data.user);
        if (!res.ok) throw new Error(data.error || "Gagal memuat riwayat.");
        setHistoryRows(data.rows ?? []);
        if (Array.isArray(data.holidays)) {
          setHolidays(data.holidays);
        }
        if (Array.isArray(data.periods) && data.periods.length > 0) {
          setPeriods(data.periods);
          if (
            opts?.periodIndex === undefined &&
            typeof data.active_period_index === "number"
          ) {
            setActivePeriodIdx(data.active_period_index);
          }
        }
        if (Array.isArray(data.off_days)) {
          setOffDays(data.off_days);
        }
        setHistoryFetchedAt(data.fetched_at ?? null);
      } catch (err) {
        setHistoryError(
          err instanceof Error
            ? err.message
            : "Gagal memuat riwayat MagangHub.",
        );
      } finally {
        setLoadingHistory(false);
      }
    },
    [periods],
  );

  useEffect(() => {
    if (
      activeTab === "calendar" &&
      user &&
      user.token_status === "ACTIVE" &&
      !historyFetchedAt &&
      !loadingHistory &&
      !historyError
    ) {
      handleLoadHistory();
    }
  }, [
    activeTab,
    user,
    historyFetchedAt,
    loadingHistory,
    historyError,
    handleLoadHistory,
  ]);

  const historyMap = useMemo(() => {
    const map = new Map<string, MonevHistoryRow>();
    for (const r of historyRows) map.set(r.date, r);
    return map;
  }, [historyRows]);

  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidays) map.set(h.date, h.name);
    return map;
  }, [holidays]);

  const currentPeriod =
    activePeriodIdx >= 0 ? periods[activePeriodIdx] ?? null : null;

  const calendarBounds = useMemo(
    () =>
      currentPeriod
        ? { start: currentPeriod.start, end: currentPeriod.end }
        : getMonthBounds(historyMonth),
    [currentPeriod, historyMonth],
  );

  const calendarCells = useMemo(
    () => buildRangeGrid(calendarBounds.start, calendarBounds.end),
    [calendarBounds],
  );
  const selectedRow = selectedHistoryDate
    ? historyMap.get(selectedHistoryDate) ?? null
    : null;
  const selectedHolidayName = selectedHistoryDate
    ? holidayMap.get(selectedHistoryDate) ?? null
    : null;

  const filteredSchedules = schedules.filter((item) =>
    filter === "ALL" ? true : item.status === filter,
  );

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="border-b-[2.5px] border-ink bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[2.5px] border-ink bg-brand font-display text-base text-white shadow-stk-sm">
              AA
            </span>
            <div className="min-w-0">
              <p className="font-display text-base sm:text-lg leading-none truncate">
                MAGANGHUB AUTO ABSEN
              </p>
              <p className="font-mono text-[11px] text-muted mt-1">
                WIB TODAY: {todayWib}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {user && (
              <span
                className={`chip-brutal ${user.token_status === "ACTIVE" ? "bg-lime" : "bg-pink"
                  }`}
              >
                {user.token_status}
              </span>
            )}
            <TutorialModal
              isLoggedIn={Boolean(user)}
              isLoading={loading}
              hasSchedules={schedules.length > 0}
              onTourStart={handleTourStart}
              onEnsureView={handleTourEnsureView}
              onTourEnd={handleTourEnd}
            />
            <PwaInstallButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        {loading && (
          <div className="card-brutal p-6 text-center" role="status">
            <p className="font-mono text-sm font-bold">
              Memuat status sesi dan jadwal...
            </p>
          </div>
        )}

        {!loading && pageError && (
          <div className="card-brutal bg-pink/20 p-6 mb-6" role="alert">
            <p className="font-display text-lg mb-2">Gagal Memuat Data</p>
            <p className="text-sm mb-4">{pageError}</p>
            <button
              type="button"
              onClick={loadSession}
              className="btn-brutal btn-brutal-white"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {!loading && !user && (
          <section className="mx-auto max-w-xl">
            <div className="mb-6">
              <p className="font-mono text-xs font-bold uppercase tracking-wider text-brand mb-2">
                01 / KONEKSI AKUN MONEV
              </p>
              <h1 className="text-3xl sm:text-5xl">
                JADWALKAN LOGBOOK{" "}
                <span className="accent-serif">mingguan</span> OTOMATIS.
              </h1>
            </div>

            <div className="card-brutal p-5 sm:p-7">
              <form
                onSubmit={handleSiapkerjaLogin}
                className="flex flex-col gap-4"
              >
                <div>
                  <label
                    htmlFor="siap-username"
                    className="block font-mono text-xs font-bold uppercase mb-1.5"
                  >
                    Email / Username SIAPkerja
                  </label>
                  <input
                    id="siap-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={siapUsername}
                    onChange={(e) => setSiapUsername(e.target.value)}
                    placeholder="Email atau NIK akun SIAPkerja..."
                    className="input-brutal"
                  />
                </div>

                <div>
                  <label
                    htmlFor="siap-password"
                    className="block font-mono text-xs font-bold uppercase mb-1.5"
                  >
                    Password SIAPkerja
                  </label>
                  <input
                    id="siap-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={siapPassword}
                    onChange={(e) => setSiapPassword(e.target.value)}
                    placeholder="Password tidak disimpan oleh sistem..."
                    className="input-brutal"
                  />
                </div>

                {connectMsg && (
                  <p
                    role="status"
                    className="rounded-lg border-2 border-ink bg-brand-tint px-3 py-2 text-xs font-semibold"
                  >
                    {connectMsg}
                  </p>
                )}

                <button
                  type="submit"
                  data-tour="login-submit"
                  disabled={connecting}
                  className="btn-brutal w-full"
                >
                  {connecting
                    ? "Masuk & Menyambungkan..."
                    : "Masuk dengan SIAPkerja"}
                </button>
              </form>
            </div>
          </section>
        )}

        {!loading && user && (
          <div className="flex flex-col gap-6">
            <section className="card-brutal p-4 sm:p-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted">PESERTA TERHUBUNG</p>
                <h1 className="text-2xl sm:text-3xl mt-1 truncate">
                  {user.full_name || "Peserta MagangHub"}
                </h1>
                <p className="font-mono text-xs text-muted mt-1 break-all">
                  ID: {user.participant_id}
                </p>
                {user.notify_email && (
                  <p className="font-mono text-xs text-muted mt-0.5 break-all">
                    Notif: {user.notify_email}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-tour="run-now"
                  onClick={handleRunNow}
                  disabled={runningNow}
                  className="btn-brutal text-xs"
                >
                  {runningNow ? "Mengirim..." : "Submit Hari Ini Sekarang"}
                </button>

                <button
                  type="button"
                  data-tour="logout"
                  onClick={handleLogout}
                  className="btn-brutal btn-brutal-white text-xs"
                >
                  Keluar Sesi
                </button>
              </div>
            </section>

            {runNowMsg && (
              <p
                role="status"
                className="rounded-xl border-[2.5px] border-ink bg-brand-tint px-4 py-3 text-xs sm:text-sm font-semibold"
              >
                {runNowMsg}
              </p>
            )}

            {user.token_status === "EXPIRED" && (
              <section className="card-brutal bg-pink/20 p-5">
                <h2 className="text-xl mb-2">Sesi Kedaluwarsa</h2>
                <p className="text-sm mb-4">
                  Sesi MagangHub perlu disambungkan ulang. Masuk kembali dengan
                  akun SIAPkerja:
                </p>
                <form
                  onSubmit={handleSiapkerjaLogin}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                >
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={siapUsername}
                    onChange={(e) => setSiapUsername(e.target.value)}
                    placeholder="Email / Username SIAPkerja..."
                    className="input-brutal text-xs"
                  />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={siapPassword}
                    onChange={(e) => setSiapPassword(e.target.value)}
                    placeholder="Password SIAPkerja..."
                    className="input-brutal text-xs"
                  />
                  <button
                    type="submit"
                    disabled={connecting}
                    className="btn-brutal shrink-0"
                  >
                    {connecting ? "Menyambungkan..." : "Sambungkan Ulang"}
                  </button>
                </form>
                {connectMsg && (
                  <p className="mt-3 text-xs font-semibold">{connectMsg}</p>
                )}
              </section>
            )}

            <nav
              aria-label="Navigasi Dashboard"
              className="flex flex-wrap items-center gap-2.5"
            >
              <button
                type="button"
                data-tour="tab-create"
                aria-pressed={activeTab === "create"}
                onClick={() => setActiveTab("create")}
                className={`btn-brutal text-xs sm:text-sm ${
                  activeTab === "create"
                    ? "btn-brutal-brand"
                    : "btn-brutal-white"
                }`}
              >
                Buat Jadwal
              </button>
              <button
                type="button"
                data-tour="tab-queue"
                aria-pressed={activeTab === "queue"}
                onClick={() => setActiveTab("queue")}
                className={`btn-brutal text-xs sm:text-sm ${
                  activeTab === "queue"
                    ? "btn-brutal-brand"
                    : "btn-brutal-white"
                }`}
              >
                Antrean Jadwal ({schedules.length})
              </button>
              <button
                type="button"
                data-tour="tab-calendar"
                aria-pressed={activeTab === "calendar"}
                onClick={() => setActiveTab("calendar")}
                className={`btn-brutal text-xs sm:text-sm ${
                  activeTab === "calendar"
                    ? "btn-brutal-brand"
                    : "btn-brutal-white"
                }`}
              >
                Kalender MagangHub
              </button>
            </nav>

            {activeTab === "create" && (
              <section className="card-brutal p-5 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b-2 border-ink/15">
                  <div>
                    <h2 className="text-xl sm:text-2xl">Atur Jadwal</h2>
                    <p className="text-xs text-muted mt-0.5">
                      Pilih tanggal dan jam eksekusi di kiri, lalu isi atau
                      buat draft laporan harian di kanan.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      data-tour="mode-range"
                      onClick={() => setMode("range")}
                      className={`btn-brutal !min-h-[44px] !px-3 !py-1 text-xs ${mode === "range" ? "" : "btn-brutal-white"
                        }`}
                    >
                      Mingguan / Bulanan
                    </button>
                    <button
                      type="button"
                      data-tour="mode-single"
                      onClick={() => setMode("single")}
                      className={`btn-brutal !min-h-[44px] !px-3 !py-1 text-xs ${mode === "single" ? "" : "btn-brutal-white"
                        }`}
                    >
                      1 Hari
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleSaveSchedule}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-6"
                >
                  <div className="lg:col-span-5 space-y-4">
                  {mode === "single" ? (
                    <div>
                      <label
                        htmlFor="single-date"
                        className="block font-mono text-xs font-bold uppercase mb-1.5"
                      >
                        Tanggal (WIB)
                      </label>
                      <input
                        id="single-date"
                        type="date"
                        required
                        value={singleDate}
                        onChange={(e) => setSingleDate(e.target.value)}
                        className="input-brutal font-mono text-sm"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="start-date"
                            className="block font-mono text-xs font-bold uppercase mb-1.5"
                          >
                            Dari Tanggal
                          </label>
                          <input
                            id="start-date"
                            type="date"
                            required
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="input-brutal font-mono text-sm"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="end-date"
                            className="block font-mono text-xs font-bold uppercase mb-1.5"
                          >
                            Sampai Tanggal
                          </label>
                          <input
                            id="end-date"
                            type="date"
                            required
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="input-brutal font-mono text-sm"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          data-tour="skip-weekends"
                          className="flex items-center gap-2 text-xs font-semibold cursor-pointer min-h-[44px]"
                        >
                          <input
                            type="checkbox"
                            checked={skipWeekends}
                            onChange={(e) => setSkipWeekends(e.target.checked)}
                            className="h-4 w-4 accent-brand"
                          />
                          Lewati Sabtu &amp; Minggu
                        </label>

                        <div className="flex gap-2">
                          <button
                            type="button"
                            data-tour="preset-5d"
                            onClick={() => setEndDate(addDays(startDate, 4))}
                            className="chip-brutal bg-brand-tint cursor-pointer min-h-[36px]"
                          >
                            +5 Hari
                          </button>
                          <button
                            type="button"
                            data-tour="preset-30d"
                            onClick={() => setEndDate(addDays(startDate, 29))}
                            className="chip-brutal bg-brand-tint cursor-pointer min-h-[36px]"
                          >
                            +30 Hari
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <span className="font-mono text-xs font-bold uppercase">
                        Jam Eksekusi Harian (24 Jam WIB)
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          data-tour="time-random"
                          onClick={() => setTimeMode("random")}
                          className={`chip-brutal cursor-pointer min-h-[32px] ${timeMode === "random" ? "bg-lime" : "bg-white"
                            }`}
                        >
                          Jam Acak
                        </button>
                        <button
                          type="button"
                          data-tour="time-fixed"
                          onClick={() => setTimeMode("fixed")}
                          className={`chip-brutal cursor-pointer min-h-[32px] ${timeMode === "fixed" ? "bg-lime" : "bg-white"
                            }`}
                        >
                          Jam Tetap
                        </button>
                      </div>
                    </div>

                    {timeMode === "random" ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="time-start"
                            className="block font-mono text-[11px] text-muted mb-1"
                          >
                            Dari Jam
                          </label>
                          <input
                            id="time-start"
                            type="text"
                            inputMode="numeric"
                            maxLength={5}
                            required
                            placeholder="16:00"
                            value={timeStart}
                            onChange={(e) => setTimeStart(e.target.value)}
                            onBlur={() => {
                              const n = normalizeTime24(timeStart);
                              if (n) setTimeStart(n);
                            }}
                            className="input-brutal font-mono text-center"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="time-end"
                            className="block font-mono text-[11px] text-muted mb-1"
                          >
                            Sampai Jam
                          </label>
                          <input
                            id="time-end"
                            type="text"
                            inputMode="numeric"
                            maxLength={5}
                            required
                            placeholder="18:00"
                            value={timeEnd}
                            onChange={(e) => setTimeEnd(e.target.value)}
                            onBlur={() => {
                              const n = normalizeTime24(timeEnd);
                              if (n) setTimeEnd(n);
                            }}
                            className="input-brutal font-mono text-center"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          id="submit-time-schedule"
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          required
                          placeholder="17:00 atau 20"
                          value={submitTime}
                          onChange={(e) => setSubmitTime(e.target.value)}
                          onBlur={handleTimeBlur}
                          className="input-brutal font-mono flex-1"
                        />
                        <button
                          type="button"
                          data-tour="update-time"
                          onClick={handleUpdateTime}
                          className="btn-brutal btn-brutal-white text-xs shrink-0"
                        >
                          Update Jam
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="ai-topic"
                      className="block font-mono text-xs font-bold uppercase mb-1.5"
                    >
                      Topik Singkat (Isi Otomatis AI)
                    </label>
                    <div className="space-y-2.5">
                      <textarea
                        id="ai-topic"
                        rows={3}
                        value={aiTopic}
                        onChange={(e) => setAiTopic(e.target.value)}
                        placeholder="Contoh: Olah data defect Excel, koordinasi tim produksi, dan revisi dokumen PAD..."
                        className="input-brutal text-sm w-full"
                      />
                      <button
                        type="button"
                        data-tour="generate-ai"
                        onClick={handleGenerateAi}
                        disabled={generatingAi}
                        className="btn-brutal btn-brutal-brand w-full text-xs"
                      >
                        {generatingAi ? "Membuat..." : "Buat Draft AI"}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 flex flex-col gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                        htmlFor="activity-log"
                        className="font-mono text-xs font-bold uppercase"
                      >
                        Aktivitas Harian (activity_log)
                      </label>
                      <span className="font-mono text-[11px] text-muted">
                        {activityLog.trim().length}/100 min
                      </span>
                    </div>
                    <textarea
                      id="activity-log"
                      required
                      minLength={100}
                      rows={3}
                      value={activityLog}
                      onChange={(e) => setActivityLog(e.target.value)}
                      placeholder="Uraian aktivitas yang dikerjakan (minimal 100 karakter)..."
                      className="input-brutal"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="lesson-learned"
                        className="font-mono text-xs font-bold uppercase"
                      >
                        Pembelajaran (lesson_learned)
                      </label>
                      <span className="font-mono text-[11px] text-muted">
                        {lessonLearned.trim().length}/100 min
                      </span>
                    </div>
                    <textarea
                      id="lesson-learned"
                      required
                      minLength={100}
                      rows={3}
                      value={lessonLearned}
                      onChange={(e) => setLessonLearned(e.target.value)}
                      placeholder="Ilmu atau pengalaman yang diperoleh (minimal 100 karakter)..."
                      className="input-brutal"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="obstacles"
                        className="font-mono text-xs font-bold uppercase"
                      >
                        Kendala (obstacles)
                      </label>
                      <span className="font-mono text-[11px] text-muted">
                        {obstacles.trim().length}/100 min
                      </span>
                    </div>
                    <textarea
                      id="obstacles"
                      required
                      minLength={100}
                      rows={3}
                      value={obstacles}
                      onChange={(e) => setObstacles(e.target.value)}
                      placeholder="Kendala yang dialami atau kondisi di lapangan (minimal 100 karakter)..."
                      className="input-brutal"
                    />
                  </div>

                  {scheduleMsg && (
                    <p
                      role="status"
                      className="rounded-lg border-2 border-ink bg-brand-tint px-3 py-2 text-xs font-semibold"
                    >
                      {scheduleMsg}
                    </p>
                  )}

                    <button
                      type="submit"
                      data-tour="save-schedule"
                      disabled={savingSchedule}
                      className="btn-brutal btn-brutal-lime w-full mt-auto"
                    >
                      {savingSchedule ? "Menyimpan..." : "Simpan Jadwal"}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {activeTab === "queue" && (
              <section className="card-brutal p-5 sm:p-6 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <h2 className="text-xl sm:text-2xl">
                    Daftar Jadwal ({filteredSchedules.length})
                  </h2>
                  <div
                    data-tour="queue-filters"
                    className="flex flex-wrap gap-1.5"
                  >
                    {(["ALL", "PENDING", "SUBMITTED", "FAILED"] as const).map(
                      (tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setFilter(tab)}
                          className={`btn-brutal !min-h-[44px] !px-3 !py-1 text-xs ${filter === tab ? "btn-brutal-brand" : "btn-brutal-white"
                            }`}
                        >
                          {tab}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                {filteredSchedules.length === 0 ? (
                  <div
                    data-tour="queue-empty"
                    className="rounded-xl border-2 border-dashed border-ink/40 p-8 text-center"
                  >
                    <p className="font-mono text-sm font-bold mb-1">
                      Belum ada jadwal pada filter {filter}.
                    </p>
                    <p className="text-xs text-muted">
                      Gunakan tab Buat Jadwal untuk menjadwalkan 1 hari, 1
                      minggu, atau 1 bulan sekaligus.
                    </p>
                  </div>
                ) : (
                  <ul className="flex flex-col gap-2.5 flex-1 max-h-[640px] overflow-y-auto pr-1">
                    {filteredSchedules.map((item, idx) => {
                      const isExpanded = expandedDate === item.date;
                      return (
                        <li
                          key={item.date}
                          className="rounded-xl border-[2.5px] border-ink bg-paper p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                              <span className="font-mono text-sm font-bold">
                                {item.date}
                              </span>
                              <span
                                className={`chip-brutal ${STATUS_STYLE[item.status]
                                  }`}
                              >
                                {item.status}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                data-tour={idx === 0 ? "queue-detail" : undefined}
                                onClick={() =>
                                  setExpandedDate(isExpanded ? null : item.date)
                                }
                                aria-expanded={isExpanded}
                                className="btn-brutal btn-brutal-white !min-h-[38px] !px-3 !py-1 text-xs"
                              >
                                {isExpanded ? "Tutup" : "Detail"}
                              </button>
                              <button
                                type="button"
                                data-tour={idx === 0 ? "queue-delete" : undefined}
                                onClick={() => handleDeleteSchedule(item.date)}
                                aria-label={`Hapus jadwal ${item.date}`}
                                className="btn-brutal btn-brutal-white !min-h-[38px] !px-3 !py-1 text-xs"
                              >
                                Hapus
                              </button>
                            </div>
                          </div>

                          <p className="font-mono text-[11px] text-muted mt-1.5">
                            Absen disetting jam{" "}
                            <span className="font-bold text-ink">
                              {item.target_time ??
                                user.submit_time ??
                                `${String(user.submit_hour).padStart(2, "0")}:00`}{" "}
                              WIB
                            </span>
                          </p>

                          {!isExpanded ? (
                            <p className="text-xs text-muted mt-1.5 line-clamp-1">
                              {item.activity_log}
                            </p>
                          ) : (
                            <div className="mt-2.5 pt-2.5 border-t border-ink/15 space-y-1.5">
                              <p className="text-xs text-ink leading-relaxed">
                                <span className="font-semibold">Aktivitas:</span>{" "}
                                {item.activity_log}
                              </p>
                              <p className="text-xs text-muted leading-relaxed">
                                <span className="font-semibold text-ink">
                                  Pembelajaran:
                                </span>{" "}
                                {item.lesson_learned}
                              </p>
                              <p className="text-xs text-muted leading-relaxed">
                                <span className="font-semibold text-ink">
                                  Kendala:
                                </span>{" "}
                                {item.obstacles}
                              </p>
                              {item.submitted_at && (
                                <p className="font-mono text-[11px] text-muted pt-1">
                                  Disubmit: {item.submitted_at}
                                </p>
                              )}
                            </div>
                          )}

                          {item.last_error && (
                            <p className="font-mono text-xs text-ink bg-pink/30 border border-ink rounded px-2 py-1 mt-2">
                              Error: {item.last_error}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {activeTab === "calendar" && (
              <section className="card-brutal p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-xl sm:text-2xl">
                    Kalender Kehadiran MagangHub
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    Data langsung dari server Monev. Klik tanggal untuk melihat
                    detail laporan harian.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-tour="calendar-prev"
                    aria-label="Periode sebelumnya"
                    onClick={() =>
                      currentPeriod
                        ? handleLoadHistory({ periodIndex: activePeriodIdx - 1 })
                        : handleLoadHistory({ month: shiftMonth(historyMonth, -1) })
                    }
                    disabled={
                      loadingHistory ||
                      (currentPeriod ? activePeriodIdx <= 0 : false)
                    }
                    className="btn-brutal btn-brutal-white !px-3 text-xs"
                  >
                    &lt;
                  </button>
                  <div className="text-center px-2">
                    <p className="font-mono text-xs font-bold uppercase">
                      {currentPeriod
                        ? currentPeriod.label
                        : formatMonthLabel(historyMonth)}
                    </p>
                    {currentPeriod && (
                      <p className="font-mono text-[11px] text-muted">
                        {formatShortDate(currentPeriod.start)} -{" "}
                        {formatShortDate(currentPeriod.end)}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    data-tour="calendar-next"
                    aria-label="Periode berikutnya"
                    onClick={() =>
                      currentPeriod
                        ? handleLoadHistory({ periodIndex: activePeriodIdx + 1 })
                        : handleLoadHistory({ month: shiftMonth(historyMonth, 1) })
                    }
                    disabled={
                      loadingHistory ||
                      (currentPeriod
                        ? activePeriodIdx >= periods.length - 1
                        : false)
                    }
                    className="btn-brutal btn-brutal-white !px-3 text-xs"
                  >
                    &gt;
                  </button>
                  <button
                    type="button"
                    data-tour="calendar-refresh"
                    onClick={() =>
                      handleLoadHistory(
                        currentPeriod
                          ? { periodIndex: activePeriodIdx }
                          : undefined,
                      )
                    }
                    disabled={loadingHistory}
                    className="btn-brutal btn-brutal-brand text-xs"
                  >
                    {loadingHistory ? "Memuat..." : "Refresh"}
                  </button>
                </div>
              </div>

              {historyError && (
                <p
                  role="alert"
                  className="rounded-lg border-2 border-ink bg-pink/30 px-3 py-2 text-xs font-semibold mb-4"
                >
                  {historyError}
                </p>
              )}

              {historyFetchedAt && (
                <p className="font-mono text-[11px] text-muted mb-3">
                  Terakhir disinkronkan: {historyFetchedAt}
                </p>
              )}

              <div
                data-tour="calendar-grid"
                className="overflow-hidden rounded-xl border-[2.5px] border-ink bg-white"
              >
                <div className="grid grid-cols-7 border-b-[2.5px] border-ink bg-brand-tint text-center font-mono text-xs font-bold">
                  {WEEKDAYS.map((day) => (
                    <div
                      key={day}
                      className="py-2.5 border-r border-ink/20 last:border-r-0"
                    >
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7">
                  {calendarCells.map((dateStr, idx) => {
                    if (!dateStr) {
                      return (
                        <div
                          key={`empty-${idx}`}
                          className="min-h-[60px] border-b border-r border-ink/15 bg-paper/60"
                        />
                      );
                    }

                    const dayNum = Number(dateStr.slice(8, 10));
                    const dayName =
                      DAY_INDEX_TO_NAME[new Date(`${dateStr}T00:00:00Z`).getUTCDay()];
                    const isHoliday =
                      offDays.includes(dayName) || holidayMap.has(dateStr);
                    const isToday = dateStr === todayWib;
                    const isSelected = dateStr === selectedHistoryDate;
                    const row = historyMap.get(dateStr);

                    let symbol = isHoliday ? "■" : "○";
                    let symbolColor = isHoliday ? "text-ink/70" : "text-muted";

                    if (row) {
                      if (row.approval_status === "APPROVED") {
                        symbol = row.status === "ON_LEAVE" ? "—" : "✓";
                        symbolColor = "text-emerald-700";
                      } else if (row.approval_status === "SUBMITTED") {
                        symbol = "◆";
                        symbolColor = "text-brand";
                      } else if (row.approval_status === "REJECTED") {
                        symbol = "✕";
                        symbolColor = "text-rose-700";
                      } else if (row.approval_status === "NEEDS_REVISION") {
                        symbol = "▲";
                        symbolColor = "text-amber-700";
                      } else if (row.status === "ABSENT") {
                        symbol = "●";
                        symbolColor = "text-rose-700";
                      }
                    }

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        onClick={() => setSelectedHistoryDate(dateStr)}
                        className={`min-h-[60px] p-1.5 border-b border-r border-ink/15 flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${isHoliday ? "bg-paper" : "bg-white"
                          } ${isSelected
                            ? "ring-2 ring-inset ring-brand bg-brand-tint/40"
                            : "hover:bg-brand-tint/20"
                          }`}
                      >
                        <span
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs font-bold ${isToday
                            ? "bg-brand text-white"
                            : isHoliday
                              ? "text-muted"
                              : "text-ink"
                            }`}
                        >
                          {dayNum}
                        </span>
                        <span className={`text-xs font-bold leading-none ${symbolColor}`}>
                          {symbol}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold">
                <span className="text-emerald-700">✓ Hadir disetujui</span>
                <span className="text-emerald-700">— Izin disetujui</span>
                <span className="text-rose-700">● Tidak Hadir</span>
                <span className="text-rose-700">✕ Kehadiran Ditolak</span>
                <span className="text-amber-700">▲ Perlu Tindakan Anda</span>
                <span className="text-brand">◆ Menunggu Tindakan Mentor</span>
                <span className="text-muted">○ Belum Diisi</span>
                <span className="text-ink">■ Hari Libur</span>
              </div>

              {selectedHistoryDate && (
                <div className="mt-4 rounded-xl border-[2.5px] border-ink bg-paper p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="font-mono text-sm font-bold">
                      Detail {selectedHistoryDate}
                    </span>
                    {selectedRow ? (
                      <div className="flex gap-1.5">
                        <span className="chip-brutal bg-lime">
                          {ATTENDANCE_LABEL[selectedRow.status] ??
                            selectedRow.status}
                        </span>
                        <span
                          className={`chip-brutal ${selectedRow.approval_status === "APPROVED"
                            ? "bg-lime"
                            : selectedRow.approval_status === "SUBMITTED"
                              ? "bg-yellow"
                              : "bg-pink"
                            }`}
                        >
                          {selectedRow.approval_status}
                        </span>
                      </div>
                    ) : (
                      <span className="font-mono text-muted">
                        {selectedHolidayName
                          ? `Hari Libur: ${selectedHolidayName}`
                          : historyFetchedAt
                            ? "Belum ada catatan presensi di tanggal ini."
                            : "Klik 'Muat Kalender' untuk mengambil data."}
                      </span>
                    )}
                  </div>

                  {selectedRow?.activity_log && (
                    <div className="space-y-1 leading-relaxed">
                      <p>
                        <span className="font-semibold">Aktivitas:</span>{" "}
                        {selectedRow.activity_log}
                      </p>
                      <p className="text-muted">
                        <span className="font-semibold text-ink">
                          Pembelajaran:
                        </span>{" "}
                        {selectedRow.lesson_learned}
                      </p>
                      <p className="text-muted">
                        <span className="font-semibold text-ink">Kendala:</span>{" "}
                        {selectedRow.obstacles}
                      </p>
                    </div>
                  )}
                </div>
              )}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
