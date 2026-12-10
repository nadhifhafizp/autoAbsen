import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  API_BASE_URL,
  PAYLOAD_DEFAULTS,
  MonevApiError,
  getWibDate,
  buildAttendancePayload,
  buildDailyLogPayload,
  refreshSession,
  getMe,
  submitAttendance,
  submitDailyLog,
} from "./monev.js";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SESSION_PATH = path.join(ROOT_DIR, "session.json");
const DEFAULT_JADWAL_PATH = path.join(ROOT_DIR, "jadwal.json");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

// Rename over target so an interrupted write never corrupts the rotated refresh token.
function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function parseArgs(argv) {
  const opts = { dryRun: false, onboard: false, date: null };
  for (const arg of argv) {
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--onboard") {
      opts.onboard = true;
    } else if (arg.startsWith("--date=")) {
      const value = arg.slice("--date=".length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error(`Format --date tidak valid (${value}). Gunakan YYYY-MM-DD.`);
      }
      opts.date = value;
    } else {
      throw new Error(`Argumen tidak dikenal: ${arg}`);
    }
  }
  return opts;
}

function validateScheduleEntry(date, entry) {
  for (const field of ["activity_log", "lesson_learned", "obstacles"]) {
    if (typeof entry[field] !== "string" || entry[field].trim() === "") {
      throw new Error(`Jadwal ${date} tidak valid: field "${field}" wajib diisi.`);
    }
  }
}

export async function runAbsen({
  dryRun = false,
  onboard = false,
  date = null,
  now = new Date(),
  sessionPath = DEFAULT_SESSION_PATH,
  jadwalPath = DEFAULT_JADWAL_PATH,
  separateDailyLog = PAYLOAD_DEFAULTS.separateDailyLog,
  fetchImpl = fetch,
  log = console.log,
} = {}) {
  let targetDate = null;
  let jadwal = null;
  let entry = null;

  if (!onboard) {
    targetDate = date ?? getWibDate(now);
    jadwal = readJson(jadwalPath);
    entry = jadwal[targetDate];

    if (!entry) {
      log(`[SKIP] Tidak ada jadwal untuk tanggal ${targetDate}.`);
      return { status: "SKIP_NO_SCHEDULE", date: targetDate };
    }
    if (entry.submitted === true) {
      log(`[SKIP] Jadwal ${targetDate} sudah disubmit pada ${entry.submitted_at}.`);
      return { status: "SKIP_ALREADY_SUBMITTED", date: targetDate };
    }
    validateScheduleEntry(targetDate, entry);
  }

  const session = readJson(sessionPath);
  const overrides = session.payload_overrides ?? {};
  const attendancePath = overrides.attendancePath ?? PAYLOAD_DEFAULTS.attendancePath;
  const dailyLogPath = overrides.dailyLogPath ?? PAYLOAD_DEFAULTS.dailyLogPath;

  if (dryRun) {
    if (onboard) {
      log(`[DRY-RUN] Mode --onboard akan memanggil POST ${API_BASE_URL}/auth/refresh lalu GET ${API_BASE_URL}/me.`);
      log("[DRY-RUN] Tidak ada request yang dikirim; refresh_token tidak tersentuh.");
      return { status: "DRY_RUN_ONBOARD" };
    }

    const participantId = session.participant_id || "<PARTICIPANT_ID>";
    const attendancePayload = buildAttendancePayload(participantId, targetDate, entry, overrides);
    const dailyLogPayload = buildDailyLogPayload(participantId, targetDate, entry, overrides);

    log(`[DRY-RUN] Tanggal WIB: ${targetDate}`);
    log(`[DRY-RUN] POST ${API_BASE_URL}${attendancePath}`);
    log(JSON.stringify(attendancePayload, null, 2));
    if (separateDailyLog) {
      log(`[DRY-RUN] POST ${API_BASE_URL}${dailyLogPath}`);
      log(JSON.stringify(dailyLogPayload, null, 2));
    }
    log("[DRY-RUN] Selesai. Tidak ada request dikirim dan refresh_token tidak tersentuh.");

    return { status: "DRY_RUN", date: targetDate, attendancePayload, dailyLogPayload };
  }

  if (
    typeof session.refresh_token !== "string" ||
    session.refresh_token.trim() === "" ||
    session.refresh_token.startsWith("<")
  ) {
    throw new Error(
      `refresh_token di ${path.basename(sessionPath)} belum diisi. Tempel nilai cookie monev_refresh_token terlebih dahulu.`,
    );
  }

  let refreshed;
  try {
    refreshed = await refreshSession(session.refresh_token, fetchImpl);
  } catch (err) {
    if (err instanceof MonevApiError && (err.status === 401 || err.status === 403)) {
      throw new Error(
        `Refresh token ditolak (${err.status}). Kemungkinan token kedaluwarsa atau hangus akibat login manual di browser (Session Collision). Ambil ulang cookie monev_refresh_token.`,
        { cause: err },
      );
    }
    throw err;
  }

  // Persist rotated single-use refresh token immediately before any downstream API call.
  session.refresh_token = refreshed.refreshToken;
  session.updated_at = new Date().toISOString();
  writeJsonAtomic(sessionPath, session);

  const needsProfile =
    onboard ||
    typeof session.participant_id !== "string" ||
    session.participant_id.trim() === "" ||
    session.participant_id.startsWith("<");

  if (needsProfile) {
    const profile = await getMe(refreshed.accessToken, fetchImpl);
    if (!profile.participantId) {
      throw new Error("Endpoint GET /me tidak mengembalikan participant_id.");
    }
    session.participant_id = profile.participantId;
    if (profile.fullName) session.full_name = profile.fullName;
    session.updated_at = new Date().toISOString();
    writeJsonAtomic(sessionPath, session);

    if (onboard) {
      log(
        `[ONBOARD] Sesi aktif untuk ${session.full_name ?? session.participant_id} (participant_id=${session.participant_id}).`,
      );
      return {
        status: "ONBOARDED",
        participantId: session.participant_id,
        fullName: session.full_name ?? null,
      };
    }
  }

  const attendancePayload = buildAttendancePayload(session.participant_id, targetDate, entry, overrides);

  if (entry.attendance_submitted !== true) {
    await submitAttendance(refreshed.accessToken, attendancePayload, {
      fetchImpl,
      path: attendancePath,
    });
    if (separateDailyLog) {
      entry.attendance_submitted = true;
      writeJsonAtomic(jadwalPath, jadwal);
    }
  }

  if (separateDailyLog) {
    const dailyLogPayload = buildDailyLogPayload(session.participant_id, targetDate, entry, overrides);
    await submitDailyLog(refreshed.accessToken, dailyLogPayload, {
      fetchImpl,
      path: dailyLogPath,
    });
  }

  const submittedAt = new Date().toISOString();
  entry.submitted = true;
  entry.submitted_at = submittedAt;
  delete entry.attendance_submitted;
  writeJsonAtomic(jadwalPath, jadwal);

  log(`[DONE] Kehadiran dan laporan harian ${targetDate} berhasil disubmit pada ${submittedAt}.`);
  return { status: "SUBMITTED", date: targetDate, submittedAt };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  try {
    const cliOptions = parseArgs(process.argv.slice(2));
    await runAbsen(cliOptions);
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
    process.exitCode = 1;
  }
}
