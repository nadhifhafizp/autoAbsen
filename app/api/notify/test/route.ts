import { NextResponse } from "next/server";
import { getWibDate } from "@/monev.js";
import { getSessionUserId } from "@/lib/auth";
import { getUser } from "@/lib/store";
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

    await sendStatusEmail({
      to: user.notify_email,
      fullName: user.full_name,
      date: getWibDate(),
      status: "SUBMITTED",
      throwOnError: true,
    });

    return NextResponse.json({
      ok: true,
      to: user.notify_email,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal mengirim email tes.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
