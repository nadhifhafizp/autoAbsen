import { NextResponse } from "next/server";
import { MonevApiError, getMe, loginWithSiapkerja } from "@/monev.js";
import { getSchedules, getUser, saveUser } from "@/lib/store";
import { parseSubmitSchedule, sanitizeUser, setSessionCookie } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      username?: unknown;
      password?: unknown;
      submit_hour?: unknown;
      submit_time?: unknown;
    };

    const username =
      typeof body.username === "string" ? body.username.trim() : "";
    const password =
      typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      return NextResponse.json(
        { error: "Username/email dan password SIAPkerja wajib diisi." },
        { status: 400 },
      );
    }

    const { submit_hour: submitHour, submit_time: submitTime } =
      parseSubmitSchedule(body);

    const auth = await loginWithSiapkerja(username, password);
    const cbRaw =
      auth.raw && typeof auth.raw === "object"
        ? (auth.raw as Record<string, unknown>)
        : null;

    let participantId =
      typeof cbRaw?.user_id === "string" && cbRaw.user_id
        ? cbRaw.user_id
        : null;
    let fullName =
      typeof cbRaw?.name === "string" && cbRaw.name ? cbRaw.name : null;

    if (!participantId) {
      const profile = await getMe(auth.accessToken);
      participantId = profile.participantId;
      fullName ??= profile.fullName;
    }

    if (!participantId) {
      return NextResponse.json(
        { error: "Tidak dapat mengambil participant_id dari callback maupun /me." },
        { status: 502 },
      );
    }

    const existingUser = await getUser(participantId);
    let defaultEmail = username.includes("@") ? username : null;
    if (!defaultEmail && !existingUser?.notify_email) {
      try {
        const profile = await getMe(auth.accessToken);
        const rawEmail = (profile.raw as { data?: { email?: unknown } })?.data
          ?.email;
        if (typeof rawEmail === "string" && rawEmail.includes("@")) {
          defaultEmail = rawEmail;
        }
      } catch {
        // Ignore if /me does not expose email.
      }
    }

    const user = {
      participant_id: participantId,
      full_name: fullName,
      refresh_token: auth.refreshToken,
      token_status: "ACTIVE" as const,
      submit_hour: submitHour,
      submit_time: submitTime,
      notify_email: existingUser?.notify_email ?? defaultEmail,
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
      return NextResponse.json(
        { error: err.message },
        { status: err.status || 502 },
      );
    }
    const message =
      err instanceof Error ? err.message : "Gagal login dengan akun SIAPkerja.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
