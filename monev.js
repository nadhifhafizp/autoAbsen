export const API_BASE_URL = "https://monev-api.maganghub.kemnaker.go.id/api/v1";

export const BASE_HEADERS = {
  Accept: "application/json",
  Origin: "https://monev.maganghub.kemnaker.go.id",
  Referer: "https://monev.maganghub.kemnaker.go.id/",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
};

// Verified against Monev frontend (POST /attendances/with-daily-log).
export const PAYLOAD_DEFAULTS = {
  attendancePath: "/attendances/with-daily-log",
  attendanceExtra: { status: "PRESENT" },
  dailyLogPath: "/daily-logs",
  dailyLogExtra: {},
  separateDailyLog: false,
};

export class MonevApiError extends Error {
  constructor(message, { status = 0, endpoint = "", body = null } = {}) {
    super(message);
    this.name = "MonevApiError";
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
  }
}

// WIB (Asia/Jakarta) is fixed at UTC+7 with no DST.
export function getWibDate(now = new Date()) {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function extractRefreshToken(headers) {
  const cookies =
    typeof headers?.getSetCookie === "function"
      ? headers.getSetCookie()
      : [headers?.get?.("set-cookie")].filter(Boolean);

  let token = null;
  for (const cookie of cookies) {
    for (const match of cookie.matchAll(/(?:^|,\s*)monev_refresh_token=([^;,\s]*)/g)) {
      if (match[1]) token = match[1];
    }
  }

  if (!token) {
    throw new MonevApiError("Response missing rotated monev_refresh_token cookie", {
      status: 500,
      endpoint: "/auth/refresh",
      body: null,
    });
  }
  return token;
}

export function buildAttendancePayload(participantId, date, entry = {}, overrides = {}) {
  return {
    participant_id: participantId,
    date,
    ...(entry?.activity_log ? { activity_log: entry.activity_log } : {}),
    ...(entry?.lesson_learned ? { lesson_learned: entry.lesson_learned } : {}),
    ...(entry?.obstacles ? { obstacles: entry.obstacles } : {}),
    ...PAYLOAD_DEFAULTS.attendanceExtra,
    ...(overrides?.attendanceExtra ?? {}),
  };
}

export function buildDailyLogPayload(participantId, date, entry, overrides = {}) {
  return {
    participant_id: participantId,
    date,
    activity_log: entry.activity_log,
    lesson_learned: entry.lesson_learned,
    obstacles: entry.obstacles,
    ...PAYLOAD_DEFAULTS.dailyLogExtra,
    ...(overrides?.dailyLogExtra ?? {}),
  };
}

async function parseResponseBody(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function request(endpoint, { method = "GET", headers = {}, body, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${API_BASE_URL}${endpoint}`, {
    method,
    headers: { ...BASE_HEADERS, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const data = await parseResponseBody(res);
  if (!res.ok) {
    const detail = typeof data === "string" ? data.slice(0, 200) : JSON.stringify(data)?.slice(0, 200);
    throw new MonevApiError(`HTTP ${res.status} on ${method} ${endpoint}${detail ? `: ${detail}` : ""}`, {
      status: res.status,
      endpoint,
      body: data,
    });
  }
  return { res, data };
}

export async function refreshSession(refreshToken, fetchImpl = fetch) {
  const { res, data } = await request("/auth/refresh", {
    method: "POST",
    headers: { Cookie: `monev_refresh_token=${refreshToken}` },
    fetchImpl,
  });

  const accessToken = data?.access_token ?? data?.data?.access_token ?? null;
  if (!accessToken) {
    throw new MonevApiError("Response missing access_token", {
      status: res.status,
      endpoint: "/auth/refresh",
      body: data,
    });
  }

  return {
    accessToken,
    refreshToken: extractRefreshToken(res.headers),
    raw: data,
  };
}

function findParticipantId(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 4) return null;
  if (typeof obj.participant_id === "string" && obj.participant_id) {
    return obj.participant_id;
  }
  if (typeof obj.participant?.id === "string" && obj.participant.id) {
    return obj.participant.id;
  }
  if (Array.isArray(obj.participants) && typeof obj.participants[0]?.id === "string") {
    return obj.participants[0].id;
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object") {
      const found = findParticipantId(val, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export async function getMe(accessToken, fetchImpl = fetch) {
  const { data } = await request("/me", {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
    fetchImpl,
  });

  let participantId =
    findParticipantId(data) ??
    data?.data?.id ??
    data?.id ??
    null;

  let fullName =
    data?.full_name ??
    data?.name ??
    data?.participant?.full_name ??
    data?.participant?.name ??
    data?.data?.full_name ??
    data?.data?.name ??
    data?.data?.participant?.full_name ??
    data?.data?.participant?.name ??
    null;

  let homeData = null;
  if (!participantId) {
    try {
      const homeRes = await request("/home", {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
        fetchImpl,
      });
      homeData = homeRes.data;
      participantId =
        findParticipantId(homeData) ??
        homeData?.data?.id ??
        homeData?.id ??
        null;
      fullName ??=
        homeData?.full_name ??
        homeData?.name ??
        homeData?.participant?.full_name ??
        homeData?.participant?.name ??
        homeData?.data?.full_name ??
        homeData?.data?.name ??
        null;
    } catch {
      // Keep original /me result if /home is unavailable.
    }
  }

  return { participantId, fullName, raw: data ?? homeData };
}

export async function submitAttendance(
  accessToken,
  payload,
  { fetchImpl = fetch, path = PAYLOAD_DEFAULTS.attendancePath } = {},
) {
  const { data } = await request(path, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: payload,
    fetchImpl,
  });
  return data;
}

export async function submitDailyLog(
  accessToken,
  payload,
  { fetchImpl = fetch, path = PAYLOAD_DEFAULTS.dailyLogPath } = {},
) {
  const { data } = await request(path, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: payload,
    fetchImpl,
  });
  return data;
}

export async function fetchMonevHistory(
  accessToken,
  participantId,
  { startDate = "", endDate = "", fetchImpl = fetch } = {},
) {
  const end = endDate || getWibDate();
  const start =
    startDate ||
    new Date(new Date(`${end}T00:00:00Z`).getTime() - 30 * 86400_000)
      .toISOString()
      .slice(0, 10);

  const authHeaders = { Authorization: `Bearer ${accessToken}` };
  const months = [...new Set([`${start.slice(0, 7)}-01`, `${end.slice(0, 7)}-01`])];

  const [attRes, ...logResponses] = await Promise.all([
    request(
      `/attendances?participant_id=${encodeURIComponent(participantId)}&start_date=${start}&end_date=${end}&page=0&page_size=100`,
      { method: "GET", headers: authHeaders, fetchImpl },
    ),
    ...months.map((monthDate) =>
      request(
        `/daily-logs?participant_id=${encodeURIComponent(participantId)}&date=${monthDate}&limit=100`,
        { method: "GET", headers: authHeaders, fetchImpl },
      ).catch(() => ({ data: { data: [] } })),
    ),
  ]);

  const logsByDate = new Map();
  for (const res of logResponses) {
    const list = Array.isArray(res?.data?.data) ? res.data.data : [];
    for (const item of list) {
      if (item?.date) logsByDate.set(item.date, item);
    }
  }

  const attendances = Array.isArray(attRes?.data?.data) ? attRes.data.data : [];
  const rowsByDate = new Map();

  for (const att of attendances) {
    const log = logsByDate.get(att.date);
    rowsByDate.set(att.date, {
      date: att.date,
      status: att.status ?? "-",
      approval_status: att.approval_status ?? log?.state ?? "-",
      activity_log: log?.activity_log ?? "",
      lesson_learned: log?.lesson_learned ?? "",
      obstacles: log?.obstacles ?? "",
    });
  }

  return [...rowsByDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function normRegionCode(v) {
  return String(v || "").replace(/\./g, "").trim();
}

export async function fetchMonevHolidays(
  accessToken,
  { provinceCode = "", regencyCode = "", fetchImpl = fetch } = {},
) {
  const authHeaders = { Authorization: `Bearer ${accessToken}` };
  const rawHolidays = [];
  let page = 1;
  let total = 0;

  do {
    const res = await request(`/holidays?page=${page}&limit=100`, {
      method: "GET",
      headers: authHeaders,
      fetchImpl,
    });
    const list = Array.isArray(res?.data?.data) ? res.data.data : [];
    total = Number(res?.data?.total ?? list.length);
    rawHolidays.push(...list);
    page += 1;
  } while (rawHolidays.length < total && page <= 10);

  const userProv = normRegionCode(provinceCode);
  const userReg = normRegionCode(regencyCode);
  const scopeRank = { NATIONAL: 1, PROVINCE: 2, REGENCY: 3 };
  const typeRank = { NATIONAL: 1, REGIONAL: 2, FORCE_MAJEURE: 3 };

  const byDate = new Map();
  for (const h of rawHolidays) {
    const scope = String(h?.scope || "NATIONAL").toUpperCase();
    const matches =
      scope === "NATIONAL"
        ? true
        : !userProv && !userReg
          ? false
          : scope === "PROVINCE"
            ? Boolean(userProv && normRegionCode(h?.province_code) === userProv)
            : Boolean(userReg && normRegionCode(h?.regency_code) === userReg);
    if (!matches) continue;

    const rawDate = h?.date ?? h?.holiday_date ?? h?.start_date;
    if (typeof rawDate !== "string" || rawDate.length < 10) continue;
    const date = rawDate.slice(0, 10);

    const prev = byDate.get(date);
    const sRank = scopeRank[scope] ?? 0;
    const tRank = typeRank[String(h?.type || "").toUpperCase()] ?? 0;
    if (
      !prev ||
      sRank > prev.sRank ||
      (sRank === prev.sRank && tRank > prev.tRank)
    ) {
      byDate.set(date, {
        date,
        name: String(h?.name ?? h?.title ?? h?.description ?? "Hari Libur"),
        sRank,
        tRank,
      });
    }
  }

  return [...byDate.values()].map(({ date, name }) => ({ date, name }));
}

function mergeCookies(jar, headers) {
  const raw =
    typeof headers?.getSetCookie === "function"
      ? headers.getSetCookie()
      : [headers?.get?.("set-cookie")].filter(Boolean);

  for (const line of raw) {
    for (const part of line.split(/,(?=[^;,\s]+=)/)) {
      const pair = part.split(";")[0]?.trim();
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value) {
        jar.set(name, value);
      } else {
        jar.delete(name);
      }
    }
  }
}

function formatCookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

export async function loginWithSiapkerja(username, password, fetchImpl = fetch) {
  const ssoOrigin = "https://account.kemnaker.go.id";
  const monevJar = new Map();
  const jar = new Map();

  // 1. Get OAuth2 authorize URL and monev_oauth_state cookie from Monev API.
  const initRes = await fetchImpl(`${API_BASE_URL}/auth/login`, {
    method: "GET",
    headers: BASE_HEADERS,
  });
  mergeCookies(monevJar, initRes.headers);
  const initBody = await parseResponseBody(initRes);
  if (!initRes.ok) {
    throw new MonevApiError("Gagal memulai login SSO MagangHub.", {
      status: initRes.status,
      endpoint: "/auth/login",
      body: initBody,
    });
  }
  const authorizeUrl =
    typeof initBody === "string"
      ? initBody.replace(/^"|"$/g, "")
      : initBody?.url ?? initBody?.data?.url ?? initBody?.data;
  if (typeof authorizeUrl !== "string" || !authorizeUrl.startsWith("http")) {
    throw new MonevApiError("URL authorize SSO tidak valid.", {
      status: 502,
      endpoint: "/auth/login",
      body: initBody,
    });
  }

  // 2. Visit authorize URL to initialize account.kemnaker.go.id session & XSRF cookies.
  let currentUrl = authorizeUrl;
  for (let hop = 0; hop < 5; hop += 1) {
    const res = await fetchImpl(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": BASE_HEADERS["User-Agent"],
        Accept: "text/html,application/xhtml+xml,application/json",
        ...(jar.size > 0 ? { Cookie: formatCookieHeader(jar) } : {}),
      },
    });
    mergeCookies(jar, res.headers);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    break;
  }

  // 3. Submit SIAPkerja credentials.
  const xsrf = jar.get("XSRF-TOKEN");
  const loginRes = await fetchImpl(`${ssoOrigin}/auth/login`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "User-Agent": BASE_HEADERS["User-Agent"],
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: ssoOrigin,
      Referer: currentUrl,
      ...(jar.size > 0 ? { Cookie: formatCookieHeader(jar) } : {}),
      ...(xsrf ? { "X-XSRF-TOKEN": decodeURIComponent(xsrf) } : {}),
    },
    body: JSON.stringify({ username, password }),
  });
  mergeCookies(jar, loginRes.headers);
  const loginBody = await parseResponseBody(loginRes);

  if (!loginRes.ok && (loginRes.status < 300 || loginRes.status >= 400)) {
    const detail =
      typeof loginBody === "object" && loginBody !== null
        ? loginBody.message || loginBody.error || JSON.stringify(loginBody)
        : String(loginBody || "Login SIAPkerja ditolak.");
    throw new MonevApiError(detail, {
      status: loginRes.status,
      endpoint: "/auth/login (SIAPkerja)",
      body: loginBody,
    });
  }

  // 4. Follow authorize URL with authenticated SSO session until redirect_uri?code=...&state=...
  let callbackLocation = null;
  let nextUrl =
    (typeof loginBody === "object" && loginBody?.redirect_url) ||
    loginRes.headers.get("location") ||
    authorizeUrl;

  for (let hop = 0; hop < 8; hop += 1) {
    const resolved = new URL(nextUrl, ssoOrigin).toString();
    if (resolved.startsWith(BASE_HEADERS.Origin)) {
      callbackLocation = resolved;
      break;
    }
    const res = await fetchImpl(resolved, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": BASE_HEADERS["User-Agent"],
        Accept: "text/html,application/xhtml+xml,application/json",
        ...(jar.size > 0 ? { Cookie: formatCookieHeader(jar) } : {}),
      },
    });
    mergeCookies(jar, res.headers);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      const target = new URL(location, resolved).toString();
      if (target.startsWith(BASE_HEADERS.Origin)) {
        callbackLocation = target;
        break;
      }
      nextUrl = target;
      continue;
    }
    break;
  }

  if (!callbackLocation) {
    throw new MonevApiError(
      "SSO tidak mengarahkan ke callback MagangHub (kemungkinan butuh verifikasi tambahan/CAPTCHA di browser).",
      { status: 401, endpoint: "/auth/authorize", body: null },
    );
  }

  const cbUrl = new URL(callbackLocation);
  const code = cbUrl.searchParams.get("code");
  const state = cbUrl.searchParams.get("state");
  if (!code || !state) {
    throw new MonevApiError("Parameter code/state OAuth tidak ditemukan.", {
      status: 502,
      endpoint: "/sso/callback",
      body: callbackLocation,
    });
  }

  if (!monevJar.has("monev_oauth_state")) {
    monevJar.set("monev_oauth_state", state);
  }

  // 5. Exchange authorization code at Monev API to receive access_token + monev_refresh_token cookie.
  const { res: cbRes, data: cbData } = await request(
    `/auth/login/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    {
      method: "GET",
      headers: { Cookie: formatCookieHeader(monevJar) },
      fetchImpl,
    },
  );

  const accessToken = cbData?.access_token ?? cbData?.data?.access_token ?? null;
  if (!accessToken) {
    throw new MonevApiError("Callback tidak mengembalikan access_token.", {
      status: cbRes.status,
      endpoint: "/auth/login/callback",
      body: cbData,
    });
  }

  return {
    accessToken,
    refreshToken: extractRefreshToken(cbRes.headers),
    raw: cbData,
  };
}
