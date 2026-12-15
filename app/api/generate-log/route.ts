import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const uid = await getSessionUserId();
    if (!uid) {
      return NextResponse.json({ error: "Belum terhubung." }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY belum diset di environment server." },
        { status: 500 },
      );
    }

    const body = (await req.json()) as { topic?: unknown };
    const topic = typeof body.topic === "string" ? body.topic.trim() : "";
    if (topic.length < 5) {
      return NextResponse.json(
        { error: "Masukkan topik atau ringkasan kegiatan minimal 5 karakter." },
        { status: 400 },
      );
    }

    const prompt = [
      "Kamu adalah asisten penulis laporan harian magang (Monev MagangHub Kemnaker).",
      `Buatkan draf laporan harian dalam bahasa Indonesia yang natural, spesifik, dan profesional berdasarkan topik berikut: "${topic}".`,
      "Kembalikan HANYA JSON dengan 3 field string: activity_log, lesson_learned, obstacles.",
      "Syarat wajib: SETIAP field (activity_log, lesson_learned, dan obstacles) harus memiliki panjang minimal 150 karakter dan maksimal 350 karakter, tanpa bullet point, tanpa emoji.",
    ].join("\n");

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.7,
          },
        }),
      },
    );

    const data = (await res.json()) as {
      error?: { message?: string };
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    if (!res.ok) {
      return NextResponse.json(
        {
          error:
            data.error?.message ||
            `Gemini API mengembalikan status ${res.status}.`,
        },
        { status: 502 },
      );
    }

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const parsed = JSON.parse(rawText) as {
      activity_log?: string;
      lesson_learned?: string;
      obstacles?: string;
    };

    if (!parsed.activity_log || !parsed.lesson_learned || !parsed.obstacles) {
      return NextResponse.json(
        { error: "Output AI tidak lengkap, silakan coba lagi." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      activity_log: parsed.activity_log.trim(),
      lesson_learned: parsed.lesson_learned.trim(),
      obstacles: parsed.obstacles.trim(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal membuat draf dengan AI.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
