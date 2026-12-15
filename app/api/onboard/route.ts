import { NextResponse } from "next/server";
import { MonevApiError, getMe, refreshSession } from "@/monev.js";
import { getSchedules, getUser, saveUser } from "@/lib/store";
import { parseSubmitSchedule, sanitizeUser, setSessionCookie } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      refresh_token?: unknown;
      submit_hour?: unknown;
      submit_time?: unknown;
    };

    const rawToken =
      typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
    if (!rawToken || rawToken.startsWith("<")) {
      return NextResponse.json(
        { error: "Tempelkan nilai cookie monev_refresh_token yang valid." },
        { status: 400 },
      );
    }

    const { submit_hour: submitHour, submit_time: submitTime } =
      parseSubmitSchedule(body);

    const refreshed = await refreshSession(rawToken);
    const profile = await getMe(refreshed.accessToken);
    if (!profile.participantId) {
      return NextResponse.json(
        { error: "Endpoint /me tidak mengembalikan participant_id." },
        { status: 502 },
      );
    }

    const existingUser = await getUser(profile.participantId);
    const user = {
      participant_id: profile.participantId,
      full_name: profile.fullName,
      refresh_token: refreshed.refreshToken,
      token_status: "ACTIVE" as const,
      submit_hour: submitHour,
      submit_time: submitTime,
      notify_email: existingUser?.notify_email ?? null,
      updated_at: new Date().toISOString(),
    };

    await saveUser(user);
    const scheduleMap = await getSchedules(user.participant_id);
    const schedules = Object.values(scheduleMap).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const res = NextResponse.json({
      user: sanitizeUser(user),
      schedules,
    });
    setSessionCookie(res, user.participant_id);
    return res;
  } catch (err) {
    if (err instanceof MonevApiError) {
      const msg =
        err.status === 401 || err.status === 403
          ? "Refresh token ditolak (401/403). Ambil ulang cookie monev_refresh_token dari browser."
          : err.message;
      return NextResponse.json({ error: msg }, { status: err.status || 502 });
    }
    const message =
      err instanceof Error ? err.message : "Gagal menghubungkan akun.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
