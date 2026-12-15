"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const STORAGE_KEY = "autoabsen_tutorial_seen_v1";

interface TutorialStep {
  badge: string;
  title: string;
  description: string;
  note: string;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    badge: "01 / KONEKSI AKUN",
    title: "Sambungkan Akun MagangHub",
    description:
      "Masuk menggunakan email atau NIK beserta password akun SIAPkerja Anda.",
    note: "Aman: Password tidak pernah disimpan di server. Sistem hanya menukar sesi resmi MagangHub, lalu mengenkripsi token sesi Anda.",
  },
  {
    badge: "02 / ISI LOGBOOK",
    title: "Jadwalkan Harian atau Sebulan Sekaligus",
    description:
      "Pilih mode 1 Hari atau Mingguan / Bulanan (centang Lewati Sabtu & Minggu untuk hari kerja). Ketik topik kegiatan singkat lalu klik Buat Draft AI agar 3 kolom laporan minimal 100 karakter terisi otomatis, atau tulis sendiri.",
    note: "Tips: Tanggal yang sudah berstatus SUBMITTED tidak akan tertimpa saat Anda menyimpan jadwal baru.",
  },
  {
    badge: "03 / JAM OTOMATIS",
    title: "Atur Jam Eksekusi Harian (WIB)",
    description:
      "Gunakan mode Jam Acak (misalnya 16:00 sampai 18:00 WIB) agar waktu absen berubah secara natural setiap hari, atau pilih Jam Tetap jika ingin di jam yang sama. Klik Simpan Jadwal untuk memasukkan ke antrean.",
    note: "Otomatis di Cloud: Setelah jadwal tersimpan, absen tetap terkirim otomatis meski browser atau HP Anda mati.",
  },
  {
    badge: "04 / PANTAU & NOTIFIKASI",
    title: "Pantau Status & Terima Notifikasi Email",
    description:
      "Cek antrean absen di tab Antrean Jadwal dan sinkronisasi kehadiran resmi di tab Kalender MagangHub. Tombol Submit Hari Ini Sekarang juga tersedia jika ingin mengirim absen detik itu juga.",
    note: "Jaring Pengaman: Sistem mengirim email saat absen berhasil, saat sesi kedaluwarsa, serta pengingat pukul 21:00 WIB jika absen hari itu belum terkirim.",
  },
];

export function TutorialModal() {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const handleClose = useCallback(() => {
    setOpen(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Ignore storage write errors in restricted browsing modes.
    }
  }, []);

  const handleOpen = useCallback(() => {
    setStep(0);
    setOpen(true);
  }, []);

  useEffect(() => {
    setMounted(true);
    try {
      const seen = window.localStorage.getItem(STORAGE_KEY);
      if (!seen) {
        setOpen(true);
      }
    } catch {
      setOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, handleClose]);

  const current = TUTORIAL_STEPS[step];
  const isLastStep = step === TUTORIAL_STEPS.length - 1;

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="btn-brutal btn-brutal-white text-xs sm:text-sm"
      >
        Panduan
      </button>

      {mounted &&
        open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
            onClick={handleClose}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="tutorial-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="card-brutal w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5 sm:p-7 text-ink"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="chip-brutal bg-yellow">{current.badge}</span>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={handleClose}
                  className="btn-brutal btn-brutal-white !px-3.5 text-xs"
                >
                  Tutup
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {TUTORIAL_STEPS.map((item, idx) => (
                  <button
                    key={item.badge}
                    type="button"
                    aria-label={`Langkah ${idx + 1}`}
                    aria-current={idx === step ? "step" : undefined}
                    onClick={() => setStep(idx)}
                    className={`btn-brutal !min-w-[44px] !px-3 text-xs font-mono ${
                      idx === step ? "btn-brutal-brand" : "btn-brutal-white"
                    }`}
                  >
                    {String(idx + 1).padStart(2, "0")}
                  </button>
                ))}
              </div>

              <h2
                id="tutorial-modal-title"
                className="text-2xl sm:text-3xl mt-4 mb-2.5"
              >
                {current.title}
              </h2>

              <p className="text-sm text-ink leading-relaxed mb-4">
                {current.description}
              </p>

              <div className="rounded-xl border-2 border-ink bg-brand-tint p-3.5 text-xs leading-relaxed font-medium text-ink">
                {current.note}
              </div>

              <div className="mt-6 pt-4 border-t-2 border-ink/15 flex flex-wrap items-center justify-between gap-2.5">
                {step > 0 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => s - 1)}
                    className="btn-brutal btn-brutal-white text-xs sm:text-sm"
                  >
                    Sebelumnya
                  </button>
                ) : (
                  <span className="font-mono text-xs text-muted">
                    Langkah 1 / {TUTORIAL_STEPS.length}
                  </span>
                )}

                {!isLastStep ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => s + 1)}
                    className="btn-brutal text-xs sm:text-sm"
                  >
                    Lanjut ({step + 1}/{TUTORIAL_STEPS.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleClose}
                    className="btn-brutal text-xs sm:text-sm"
                  >
                    Mengerti, Mulai Sekarang
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
