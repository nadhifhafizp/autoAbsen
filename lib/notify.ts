import nodemailer from "nodemailer";

export async function sendStatusEmail(params: {
  to?: string | null;
  fullName?: string | null;
  date: string;
  status: "SUBMITTED" | "FAILED" | "EXPIRED" | "LATE_PENDING";
  detail?: string;
  throwOnError?: boolean;
}): Promise<void> {
  if (!params.to) {
    if (params.throwOnError) throw new Error("Email notifikasi belum diisi.");
    return;
  }

  const name = params.fullName || "Peserta MagangHub";
  const subjectMap = {
    SUBMITTED: `[AutoAbsen] Absen & Logbook ${params.date} Berhasil`,
    FAILED: `[AutoAbsen] Gagal Submit ${params.date}`,
    EXPIRED: `[AutoAbsen] Sesi MagangHub Kedaluwarsa`,
    LATE_PENDING: `[AutoAbsen] Peringatan: Absen ${params.date} Belum Terkirim`,
  };

  const bodyMap = {
    SUBMITTED: `Halo ${name},\n\nKehadiran dan laporan harian untuk tanggal ${params.date} berhasil dikirim otomatis ke Monev MagangHub.`,
    FAILED: `Halo ${name},\n\nPengiriman otomatis untuk tanggal ${params.date} gagal.\nDetail: ${params.detail || "Tidak diketahui"}\n\nSilakan cek dashboard AutoAbsen.`,
    EXPIRED: `Halo ${name},\n\nSesi MagangHub Anda kedaluwarsa (401) saat cron berjalan pada ${params.date}. Silakan buka dashboard AutoAbsen dan masuk ulang dengan akun SIAPkerja.`,
    LATE_PENDING: `Halo ${name},\n\nAbsen hari ini belum terkirim, segera cek atau isi manual sebelum batas 23:59 WIB`,
  };

  const brevoKey = process.env.BREVO_API_KEY;
  const brevoSender = process.env.BREVO_SENDER_EMAIL || process.env.GMAIL_USER;

  if (brevoKey && brevoSender) {
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: "MagangHub AutoAbsen", email: brevoSender },
          to: [{ email: params.to, name }],
          subject: subjectMap[params.status],
          textContent: bodyMap[params.status],
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Brevo HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      return;
    } catch (err) {
      if (params.throwOnError) throw err;
      return;
    }
  }

  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    if (params.throwOnError) {
      throw new Error(
        "BREVO_API_KEY + BREVO_SENDER_EMAIL (atau GMAIL_USER + GMAIL_APP_PASSWORD) belum dikonfigurasi.",
      );
    }
    return;
  }

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: `"MagangHub AutoAbsen" <${user}>`,
      to: params.to,
      subject: subjectMap[params.status],
      text: bodyMap[params.status],
    });
  } catch (err) {
    if (params.throwOnError) throw err;
  }
}
