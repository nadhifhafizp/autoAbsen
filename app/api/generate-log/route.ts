import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY belum dikonfigurasi di server." },
        { status: 503 },
      );
    }

    const body = (await req.json()) as { topic?: unknown };
    const topic = typeof body.topic === "string" ? body.topic.trim() : "";
    if (topic.length < 3) {
      return NextResponse.json(
        { error: "Masukkan topik atau ringkasan kegiatan minimal 3 karakter." },
        { status: 400 },
      );
    }

    const prompt = [
      "Kamu adalah asisten penulis laporan harian magang (logbook MagangHub Kemnaker) dalam Bahasa Indonesia yang natural, profesional, dan spesifik.",
      `Topik kegiatan hari ini: "${topic}".`,
      "Buat 3 field JSON: activity_log, lesson_learned, dan obstacles.",
      "Syarat wajib:",
      "- Setiap field HARUS sepanjang 140 sampai 280 karakter (minimal mutlak 110 karakter).",
      "- Jangan pakai tanda em-dash (—) atau bullet list.",
      "- Untuk obstacles, tulis kendala teknis/operasional kecil yang realistis atau penyesuaian koordinasi yang dapat diatasi.",
    ].join("\n");

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                activity_log: { type: "STRING" },
                lesson_learned: { type: "STRING" },
                obstacles: { type: "STRING" },
              },
              required: ["activity_log", "lesson_learned", "obstacles"],
            },
          },
        }),
      },
    );

    const data = await res.json();
    if (!res.ok) {
      const msg =
        data?.error?.message || `Gemini API error HTTP ${res.status}`;
      return NextResponse.json({ error: msg }, { status: 502 });
    }

    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawText !== "string") {
      return NextResponse.json(
        { error: "Respons Gemini tidak berisi teks JSON." },
        { status: 502 },
      );
    }

    const parsed = JSON.parse(rawText) as {
      activity_log?: unknown;
      lesson_learned?: unknown;
      obstacles?: unknown;
    };

    return NextResponse.json({
      activity_log: String(parsed.activity_log ?? "").trim(),
      lesson_learned: String(parsed.lesson_learned ?? "").trim(),
      obstacles: String(parsed.obstacles ?? "").trim(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal membuat draft otomatis.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
