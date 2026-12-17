"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const STORAGE_KEY = "autoabsen_tutorial_seen_v2";

type BadgeVariant = "lime" | "brand" | "white" | "tint";

interface TutorialButtonItem {
  label: string;
  variant: BadgeVariant;
  description: string;
}

interface TutorialStep {
  badge: string;
  title: string;
  subtitle: string;
  buttons: TutorialButtonItem[];
  note?: string;
}

const BADGE_VARIANT_CLASS: Record<BadgeVariant, string> = {
  lime: "bg-lime text-ink",
  brand: "bg-brand text-white",
  white: "bg-white text-ink",
  tint: "bg-brand-tint text-ink",
};

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    badge: "01 / HEADER & SESI",
    title: "Tombol Atas & Koneksi Akun",
    subtitle: "Fungsi tombol di header atas, halaman login, dan kartu peserta.",
    buttons: [
      {
        label: "Panduan",
        variant: "white",
        description:
          "Membuka kembali panduan fungsi seluruh tombol ini kapan saja.",
      },
      {
        label: "Install PWA",
        variant: "white",
        description:
          "Memasang website ke layar utama HP atau komputer layaknya aplikasi.",
      },
      {
        label: "Masuk dengan SIAPkerja",
        variant: "lime",
        description:
          "Menghubungkan sesi MagangHub memakai akun SIAPkerja (atau tombol Sambungkan Ulang saat sesi kedaluwarsa). Password tidak disimpan di server, hanya dipakai menukar token sesi terenkripsi.",
      },
      {
        label: "Submit Hari Ini Sekarang",
        variant: "lime",
        description:
          "Mengirim absen dan logbook jadwal hari ini secara instan detik itu juga tanpa menunggu jadwal jam otomatis.",
      },
      {
        label: "Keluar Sesi",
        variant: "white",
        description:
          "Mengeluarkan akun dari browser perangkat ini, sedangkan jadwal otomatis yang sudah disimpan di cloud tetap berjalan.",
      },
    ],
  },
  {
    badge: "02 / TAB MENU UTAMA",
    title: "Tombol Pindah Halaman Dashboard",
    subtitle: "Gunakan 3 tab utama di bawah kartu peserta untuk berpindah menu.",
    buttons: [
      {
        label: "Buat Jadwal",
        variant: "brand",
        description:
          "Membuka halaman formulir untuk mengatur tanggal, jam absen, dan membuat laporan harian.",
      },
      {
        label: "Antrean Jadwal (N)",
        variant: "white",
        description:
          "Membuka daftar seluruh jadwal absen yang sudah tersimpan beserta status pengirimannya.",
      },
      {
        label: "Kalender MagangHub",
        variant: "white",
        description:
          "Membuka kalender kehadiran resmi yang tersinkron langsung dari server Monev Kemnaker.",
      },
    ],
  },
  {
    badge: "03 / TANGGAL & JAM",
    title: "Tombol Pengaturan Waktu Absen",
    subtitle: "Kontrol tanggal dan jam eksekusi di kolom kiri tab Buat Jadwal.",
    buttons: [
      {
        label: "Mingguan / Bulanan & 1 Hari",
        variant: "lime",
        description:
          "Memilih mode pembuatan jadwal untuk rentang banyak hari sekaligus (maksimal 45 hari kerja) atau 1 tanggal saja.",
      },
      {
        label: "Lewati Sabtu & Minggu",
        variant: "tint",
        description:
          "Kotak centang untuk otomatis melewati hari Sabtu dan Minggu saat membuat jadwal rentang tanggal.",
      },
      {
        label: "+5 Hari & +30 Hari",
        variant: "tint",
        description:
          "Pintasan cepat untuk mengatur tanggal akhir otomatis 5 hari atau 30 hari ke depan dari tanggal mulai.",
      },
      {
        label: "Jam Acak & Jam Tetap",
        variant: "lime",
        description:
          "Jam Acak mengacak jam absen tiap hari di dalam rentang pilihan Anda (misal 16:00 sampai 18:00 WIB) agar natural; Jam Tetap memakai jam yang sama setiap hari.",
      },
      {
        label: "Update Jam",
        variant: "white",
        description:
          "Menyimpan perubahan jam eksekusi default akun pada mode Jam Tetap tanpa perlu membuat jadwal baru.",
      },
    ],
  },
  {
    badge: "04 / AI & SIMPAN",
    title: "Tombol Pembuat Laporan & Simpan",
    subtitle: "Isi logbook cepat dengan AI lalu simpan ke antrean cloud.",
    buttons: [
      {
        label: "Buat Draft AI",
        variant: "brand",
        description:
          "Mengisi otomatis 3 kolom laporan harian (activity_log, lesson_learned, dan obstacles, minimal 100 karakter) berdasarkan teks di kotak Topik Singkat.",
      },
      {
        label: "Simpan Jadwal",
        variant: "lime",
        description:
          "Menyimpan tanggal, pengaturan jam, dan isi laporan ke antrean otomatis di cloud (jadwal yang sudah berstatus SUBMITTED aman tidak akan tertimpa).",
      },
    ],
    note: "Otomatis di Cloud: Setelah jadwal tersimpan, absen tetap terkirim otomatis sesuai jam WIB meski browser atau HP Anda mati.",
  },
  {
    badge: "05 / ANTREAN & KALENDER",
    title: "Tombol Kelola Daftar & Kalender",
    subtitle: "Tombol di tab Antrean Jadwal dan tab Kalender MagangHub.",
    buttons: [
      {
        label: "ALL / PENDING / SUBMITTED / FAILED",
        variant: "brand",
        description:
          "Menyaring daftar antrean jadwal berdasarkan status (Semua, Menunggu jam kirim, Berhasil terkirim, atau Gagal).",
      },
      {
        label: "Detail / Tutup",
        variant: "white",
        description:
          "Menampilkan atau menyembunyikan teks lengkap laporan harian serta waktu pengiriman pada kartu jadwal.",
      },
      {
        label: "Hapus",
        variant: "white",
        description:
          "Menghapus jadwal pada tanggal tersebut dari antrean otomatis.",
      },
      {
        label: "< dan >",
        variant: "white",
        description:
          "Berpindah melihat periode magang atau bulan sebelumnya dan berikutnya pada Kalender MagangHub.",
      },
      {
        label: "Refresh & Angka Tanggal",
        variant: "brand",
        description:
          "Refresh menyinkronkan data terbaru dari server Monev, sedangkan klik angka tanggal di kalender menampilkan detail status mentor, hari libur, dan isi laporan tanggal tersebut.",
      },
    ],
    note: "Jaring Pengaman Email: Sistem mengirim email saat absen berhasil, saat sesi kedaluwarsa, serta pengingat pukul 21:00 WIB jika absen hari itu belum terkirim.",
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
              className="card-brutal w-full max-w-xl max-h-[90dvh] overflow-y-auto p-5 sm:p-7 text-ink"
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
                    aria-label={`Langkah ${idx + 1}: ${item.title}`}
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
                className="text-2xl sm:text-3xl mt-4 mb-1.5"
              >
                {current.title}
              </h2>

              <p className="text-xs sm:text-sm text-muted mb-4">
                {current.subtitle}
              </p>

              <ul className="space-y-2.5 mb-4">
                {current.buttons.map((btn) => (
                  <li
                    key={btn.label}
                    className="rounded-xl border-2 border-ink bg-paper p-3 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3"
                  >
                    <span
                      className={`inline-flex items-center justify-center shrink-0 self-start rounded-full border-2 border-ink px-3 py-1 text-xs font-extrabold shadow-[2px_2px_0_#0e0b1f] ${BADGE_VARIANT_CLASS[btn.variant]}`}
                    >
                      {btn.label}
                    </span>
                    <p className="text-xs sm:text-sm text-ink leading-relaxed">
                      {btn.description}
                    </p>
                  </li>
                ))}
              </ul>

              {current.note && (
                <div className="rounded-xl border-2 border-ink bg-brand-tint p-3.5 text-xs leading-relaxed font-medium text-ink">
                  {current.note}
                </div>
              )}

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
                    Bagian 1 / {TUTORIAL_STEPS.length}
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
