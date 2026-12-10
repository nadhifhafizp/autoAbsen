import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getWibDate, extractRefreshToken, MonevApiError } from "./monev.js";
import { runAbsen } from "./absen.js";

function withTempFiles(session, jadwal, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "maganghub-absen-"));
  const sessionPath = path.join(dir, "session.json");
  const jadwalPath = path.join(dir, "jadwal.json");
  fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2));
  fs.writeFileSync(jadwalPath, JSON.stringify(jadwal, null, 2));
  return Promise.resolve()
    .then(() => fn({ sessionPath, jadwalPath }))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

function makeResponse(status, body, setCookies = []) {
  const headers = new Headers({ "Content-Type": "application/json" });
  for (const cookie of setCookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

test("getWibDate handles WIB midnight rollover across UTC boundary", () => {
  assert.equal(getWibDate(new Date("2026-12-10T16:59:59.000Z")), "2026-12-10");
  assert.equal(getWibDate(new Date("2026-12-10T17:30:00.000Z")), "2026-12-11");
});

test("extractRefreshToken parses rotated cookie from multiple Set-Cookie headers", () => {
  const headers = new Headers();
  headers.append("Set-Cookie", "other_cookie=123; Path=/");
  headers.append("Set-Cookie", "monev_refresh_token=; Max-Age=0; Path=/");
  headers.append(
    "Set-Cookie",
    "monev_refresh_token=rt_rotated_999; Path=/; HttpOnly; Secure; SameSite=Lax",
  );
  assert.equal(extractRefreshToken(headers), "rt_rotated_999");

  assert.throws(() => extractRefreshToken(new Headers()), MonevApiError);
});

test("dry-run makes zero fetch calls and leaves session.json and jadwal.json untouched", async () => {
  const session = { participant_id: "uid-1", refresh_token: "rt_keep", updated_at: "2026-12-10T00:00:00.000Z" };
  const jadwal = {
    "2026-12-14": {
      activity_log: "Kerja fitur A",
      lesson_learned: "Belajar B",
      obstacles: "Tidak ada.",
      submitted: false,
      submitted_at: null,
    },
  };

  await withTempFiles(session, jadwal, async ({ sessionPath, jadwalPath }) => {
    const beforeSession = fs.readFileSync(sessionPath, "utf8");
    const beforeJadwal = fs.readFileSync(jadwalPath, "utf8");
    let fetchCalls = 0;

    const result = await runAbsen({
      dryRun: true,
      date: "2026-12-14",
      sessionPath,
      jadwalPath,
      log: () => {},
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error("fetch must not be called in dry-run");
      },
    });

    assert.equal(result.status, "DRY_RUN");
    assert.equal(fetchCalls, 0);
    assert.equal(fs.readFileSync(sessionPath, "utf8"), beforeSession);
    assert.equal(fs.readFileSync(jadwalPath, "utf8"), beforeJadwal);
  });
});

test("persists rotated refresh_token atomically even when downstream attendance fails", async () => {
  const session = { participant_id: "uid-1", refresh_token: "rt_old", updated_at: "2026-12-10T00:00:00.000Z" };
  const jadwal = {
    "2026-12-14": {
      activity_log: "Kerja fitur A",
      lesson_learned: "Belajar B",
      obstacles: "Tidak ada.",
      submitted: false,
      submitted_at: null,
    },
  };

  await withTempFiles(session, jadwal, async ({ sessionPath, jadwalPath }) => {
    const fetchImpl = async (url) => {
      if (url.endsWith("/auth/refresh")) {
        return makeResponse(200, { access_token: "jwt_1" }, [
          "monev_refresh_token=rt_new; Path=/; HttpOnly; Secure; SameSite=Lax",
        ]);
      }
      if (url.endsWith("/attendances/with-daily-log")) {
        return makeResponse(500, { message: "server error" });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    await assert.rejects(
      () => runAbsen({ date: "2026-12-14", sessionPath, jadwalPath, fetchImpl, log: () => {} }),
      MonevApiError,
    );

    const savedSession = JSON.parse(fs.readFileSync(sessionPath, "utf8"));
    assert.equal(savedSession.refresh_token, "rt_new");
  });
});

test("recovers from partial daily-log failure without duplicate attendance and skips on third run", async () => {
  const session = { participant_id: "uid-1", refresh_token: "rt_1", updated_at: "2026-12-10T00:00:00.000Z" };
  const jadwal = {
    "2026-12-14": {
      activity_log: "Kerja fitur A",
      lesson_learned: "Belajar B",
      obstacles: "Tidak ada.",
      submitted: false,
      submitted_at: null,
    },
  };

  await withTempFiles(session, jadwal, async ({ sessionPath, jadwalPath }) => {
    const calls = [];
    let failDailyLog = true;
    let refreshCount = 0;

    const fetchImpl = async (url, init) => {
      const endpoint = new URL(url).pathname;
      calls.push(endpoint);

      if (endpoint.endsWith("/auth/refresh")) {
        refreshCount += 1;
        return makeResponse(200, { data: { access_token: `jwt_${refreshCount}` } }, [
          `monev_refresh_token=rt_${refreshCount + 1}; Path=/; HttpOnly`,
        ]);
      }
      if (endpoint.endsWith("/attendances/with-daily-log")) {
        assert.equal(init.headers.Authorization, "Bearer jwt_1");
        return makeResponse(201, { ok: true });
      }
      if (endpoint.endsWith("/daily-logs")) {
        if (failDailyLog) {
          failDailyLog = false;
          return makeResponse(400, { error: "bad payload" });
        }
        return makeResponse(201, { ok: true });
      }
      throw new Error(`Unexpected endpoint: ${endpoint}`);
    };

    await assert.rejects(
      () => runAbsen({ date: "2026-12-14", sessionPath, jadwalPath, separateDailyLog: true, fetchImpl, log: () => {} }),
      MonevApiError,
    );

    const retryResult = await runAbsen({
      date: "2026-12-14",
      sessionPath,
      jadwalPath,
      separateDailyLog: true,
      fetchImpl,
      log: () => {},
    });
    assert.equal(retryResult.status, "SUBMITTED");
    assert.deepEqual(calls, [
      "/api/v1/auth/refresh",
      "/api/v1/attendances/with-daily-log",
      "/api/v1/daily-logs",
      "/api/v1/auth/refresh",
      "/api/v1/daily-logs",
    ]);

    const savedJadwal = JSON.parse(fs.readFileSync(jadwalPath, "utf8"));
    assert.equal(savedJadwal["2026-12-14"].submitted, true);
    assert.ok(savedJadwal["2026-12-14"].submitted_at);
    assert.equal("attendance_submitted" in savedJadwal["2026-12-14"], false);

    const savedSession = JSON.parse(fs.readFileSync(sessionPath, "utf8"));
    assert.equal(savedSession.refresh_token, "rt_3");

    const thirdResult = await runAbsen({
      date: "2026-12-14",
      sessionPath,
      jadwalPath,
      log: () => {},
      fetchImpl: async () => {
        throw new Error("fetch must not run for already-submitted date");
      },
    });
    assert.equal(thirdResult.status, "SKIP_ALREADY_SUBMITTED");
  });
});
