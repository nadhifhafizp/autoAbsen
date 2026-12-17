"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const LOGIN_TOUR_KEY = "autoabsen_spotlight_login_v2";
const DASHBOARD_TOUR_KEY = "autoabsen_spotlight_dashboard_v2";

export interface TourViewConfig {
  tab?: "create" | "queue" | "calendar";
  mode?: "single" | "range";
  timeMode?: "fixed" | "random";
  filter?: "ALL" | "PENDING" | "SUBMITTED" | "FAILED";
}

interface SpotlightStep {
  id: string;
  selector: string;
  title: string;
  description: string;
  view?: TourViewConfig;
  requiresSchedules?: boolean;
  onlyWhenEmptySchedules?: boolean;
  optionalDom?: boolean;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface TutorialModalProps {
  isLoggedIn: boolean;
  isLoading: boolean;
  hasSchedules: boolean;
  onTourStart?: () => void;
  onEnsureView?: (view: TourViewConfig) => void;
  onTourEnd?: () => void;
}

const LOGIN_STEPS: SpotlightStep[] = [
  {
    id: "login-submit",
    selector: '[data-tour="login-submit"]',
    title: "Masuk dengan SIAPkerja",
    description:
      "Isi Email/NIK dan Password akun SIAPkerja di atas, lalu klik tombol ini untuk menyambungkan akun. Password aman tidak disimpan di server.",
  },
  {
    id: "open-tour",
    selector: '[data-tour="open-tour"]',
    title: "Tombol Panduan",
    description:
      "Klik tombol ini kapan saja untuk membuka ulang panduan singkat fitur utama.",
  },
];

const DASHBOARD_STEPS: SpotlightStep[] = [
  {
    id: "mode-range",
    selector: '[data-tour="mode-range"]',
    title: "Pilih Rentang Tanggal / 1 Hari",
    description:
      "Jadwalkan absen sekaligus untuk seminggu atau sebulan ke depan (bisa otomatis lewati Sabtu & Minggu), atau pilih 1 Hari saja.",
    view: { tab: "create", mode: "range", timeMode: "random" },
  },
  {
    id: "time-random",
    selector: '[data-tour="time-random"]',
    title: "Atur Jam Acak / Jam Tetap",
    description:
      "Gunakan Jam Acak (misalnya 16:00 sampai 18:00 WIB) agar waktu absen berubah natural setiap hari, atau pilih Jam Tetap.",
    view: { tab: "create", mode: "range", timeMode: "random" },
  },
  {
    id: "generate-ai",
    selector: '[data-tour="generate-ai"]',
    title: "Buat Draft Laporan AI",
    description:
      "Ketik ringkasan kegiatan singkat di kotak atasnya, lalu klik tombol ini agar AI mengisi otomatis 3 kolom laporan minimal 100 karakter.",
    view: { tab: "create" },
  },
  {
    id: "save-schedule",
    selector: '[data-tour="save-schedule"]',
    title: "Simpan Jadwal Otomatis",
    description:
      "Simpan jadwal ke server cloud. Setelah disimpan, absen tetap terkirim otomatis sesuai jam WIB meski browser atau HP mati.",
    view: { tab: "create" },
  },
  {
    id: "run-now",
    selector: '[data-tour="run-now"]',
    title: "Submit Hari Ini Sekarang",
    description:
      "Butuh absen detik ini juga? Klik tombol ini untuk langsung mengirim jadwal hari ini tanpa menunggu jam otomatis.",
    view: { tab: "create" },
  },
  {
    id: "tab-queue",
    selector: '[data-tour="tab-queue"]',
    title: "Antrean Jadwal",
    description:
      "Pantau status pengiriman semua jadwal (PENDING, SUBMITTED, FAILED), lihat detail laporan, atau hapus jadwal.",
    view: { tab: "queue", filter: "ALL" },
  },
  {
    id: "tab-calendar",
    selector: '[data-tour="tab-calendar"]',
    title: "Kalender MagangHub",
    description:
      "Buka tab ini untuk mengecek sinkronisasi kehadiran resmi, status persetujuan mentor, dan hari libur langsung dari server Monev.",
  },
];

const SPOTLIGHT_PAD = 6;

export function TutorialModal({
  isLoggedIn,
  isLoading,
  hasSchedules,
  onTourStart,
  onEnsureView,
  onTourEnd,
}: TutorialModalProps) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeKind, setActiveKind] = useState<"login" | "dashboard">("login");
  const [activeSteps, setActiveSteps] = useState<SpotlightStep[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState({ w: 1024, h: 768 });
  const tooltipRef = useRef<HTMLDivElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const autoCheckedRef = useRef<{ login: boolean; dashboard: boolean }>({
    login: false,
    dashboard: false,
  });

  const buildActiveSteps = useCallback(
    (kind: "login" | "dashboard"): SpotlightStep[] => {
      const source = kind === "dashboard" ? DASHBOARD_STEPS : LOGIN_STEPS;
      return source.filter((item) => {
        if (item.requiresSchedules && !hasSchedules) return false;
        if (item.onlyWhenEmptySchedules && hasSchedules) return false;
        if (item.optionalDom && !document.querySelector(item.selector)) {
          return false;
        }
        return true;
      });
    },
    [hasSchedules],
  );

  const finishTour = useCallback(() => {
    const key =
      activeKind === "dashboard" ? DASHBOARD_TOUR_KEY : LOGIN_TOUR_KEY;
    setOpen(false);
    setTargetRect(null);
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // Ignore storage write errors in restricted browsing modes.
    }
    onTourEnd?.();
  }, [activeKind, onTourEnd]);

  const startTour = useCallback(
    (kind: "login" | "dashboard") => {
      const steps = buildActiveSteps(kind);
      if (steps.length === 0) return;
      onTourStart?.();
      setActiveKind(kind);
      setActiveSteps(steps);
      setStepIdx(0);
      setTargetRect(null);
      setOpen(true);
    },
    [buildActiveSteps, onTourStart],
  );

  const handleNext = useCallback(() => {
    if (stepIdx < activeSteps.length - 1) {
      setStepIdx((prev) => prev + 1);
    } else {
      finishTour();
    }
  }, [stepIdx, activeSteps.length, finishTour]);

  const handlePrev = useCallback(() => {
    if (stepIdx > 0) {
      setStepIdx((prev) => prev - 1);
    }
  }, [stepIdx]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || isLoading || open) return;

    const kind: "login" | "dashboard" = isLoggedIn ? "dashboard" : "login";
    if (autoCheckedRef.current[kind]) return;
    autoCheckedRef.current[kind] = true;

    const key = kind === "dashboard" ? DASHBOARD_TOUR_KEY : LOGIN_TOUR_KEY;
    let seen: string | null = null;
    try {
      seen = window.localStorage.getItem(key);
    } catch {
      seen = null;
    }

    if (!seen) {
      const timer = window.setTimeout(() => {
        startTour(kind);
      }, 250);
      return () => window.clearTimeout(timer);
    }
  }, [mounted, isLoading, isLoggedIn, open, startTour]);

  const currentStep = activeSteps[stepIdx] ?? null;

  useEffect(() => {
    if (!open || !currentStep) return;

    if (currentStep.view) {
      onEnsureView?.(currentStep.view);
    }

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    let timer1 = 0;
    let timer2 = 0;

    const measure = (shouldScroll: boolean) => {
      if (cancelled) return;
      const el = document.querySelector(
        currentStep.selector,
      ) as HTMLElement | null;

      if (!el) {
        if (shouldScroll) {
          if (stepIdx < activeSteps.length - 1) {
            setStepIdx((prev) => prev + 1);
          } else {
            finishTour();
          }
        }
        return;
      }

      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ w: vw, h: vh });

      if (shouldScroll && (rect.top < 80 || rect.bottom > vh - 180)) {
        el.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest",
        });
      }

      const updated = el.getBoundingClientRect();
      setTargetRect({
        top: updated.top,
        left: updated.left,
        width: updated.width,
        height: updated.height,
      });
    };

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        measure(true);
        timer1 = window.setTimeout(() => measure(false), 180);
        timer2 = window.setTimeout(() => measure(false), 400);
      });
    });

    const onViewportChange = () => measure(false);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [open, currentStep, stepIdx, activeSteps.length, onEnsureView, finishTour]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finishTour();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, finishTour, handleNext, handlePrev]);

  useEffect(() => {
    if (open && targetRect) {
      nextBtnRef.current?.focus({ preventScroll: true });
    }
  }, [open, stepIdx, targetRect]);

  const isLastStep = stepIdx === activeSteps.length - 1;

  const spotlightStyle = targetRect
    ? (() => {
        const left = Math.max(4, targetRect.left - SPOTLIGHT_PAD);
        const top = Math.max(4, targetRect.top - SPOTLIGHT_PAD);
        const width = Math.min(
          targetRect.width + SPOTLIGHT_PAD * 2,
          viewport.w - left - 4,
        );
        const height = Math.min(
          targetRect.height + SPOTLIGHT_PAD * 2,
          viewport.h - top - 4,
        );
        return { top, left, width, height };
      })()
    : null;

  const tooltipPosition = spotlightStyle
    ? (() => {
        const cardWidth = Math.min(350, viewport.w - 24);
        const measuredHeight = tooltipRef.current?.offsetHeight || 235;
        const spaceBelow =
          viewport.h - (spotlightStyle.top + spotlightStyle.height + 12);
        const spaceAbove = spotlightStyle.top - 12;

        let top: number;
        if (spaceBelow >= measuredHeight) {
          top = spotlightStyle.top + spotlightStyle.height + 12;
        } else if (spaceAbove >= measuredHeight) {
          top = Math.max(12, spotlightStyle.top - measuredHeight - 12);
        } else {
          top = Math.max(12, viewport.h - measuredHeight - 12);
        }

        const centerLeft =
          spotlightStyle.left + spotlightStyle.width / 2 - cardWidth / 2;
        const left = Math.max(
          12,
          Math.min(centerLeft, viewport.w - cardWidth - 12),
        );

        return { top, left, width: cardWidth };
      })()
    : null;

  return (
    <>
      <button
        type="button"
        data-tour="open-tour"
        onClick={() => startTour(isLoggedIn ? "dashboard" : "login")}
        className="btn-brutal btn-brutal-white text-xs sm:text-sm"
      >
        Panduan
      </button>

      {mounted &&
        open &&
        currentStep &&
        spotlightStyle &&
        tooltipPosition &&
        createPortal(
          <>
            <div className="fixed inset-0 z-50" aria-hidden="true" />

            <div
              role="button"
              tabIndex={0}
              aria-label={`Klik sorotan ${currentStep.title} untuk lanjut`}
              onClick={handleNext}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleNext();
                }
              }}
              style={{
                position: "fixed",
                top: spotlightStyle.top,
                left: spotlightStyle.left,
                width: spotlightStyle.width,
                height: spotlightStyle.height,
                zIndex: 51,
                borderRadius: "16px",
                border: "3px solid #ffd84d",
                outline: "2.5px solid #0e0b1f",
                boxShadow: "0 0 0 9999px rgba(14, 11, 31, 0.72)",
                cursor: "pointer",
                transition:
                  "top 0.18s ease, left 0.18s ease, width 0.18s ease, height 0.18s ease",
              }}
            />

            <div
              ref={tooltipRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="spotlight-tour-title"
              style={{
                position: "fixed",
                top: tooltipPosition.top,
                left: tooltipPosition.left,
                width: tooltipPosition.width,
                zIndex: 52,
                maxHeight: "calc(100dvh - 24px)",
              }}
              className="card-brutal overflow-y-auto p-4 sm:p-5 text-ink"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="chip-brutal bg-yellow">
                  FITUR {stepIdx + 1} / {activeSteps.length}
                </span>
                <button
                  type="button"
                  onClick={finishTour}
                  className="btn-brutal btn-brutal-white !px-3 text-xs"
                >
                  Lewati
                </button>
              </div>

              <h2
                id="spotlight-tour-title"
                className="text-lg sm:text-xl mt-3 mb-1.5"
              >
                {currentStep.title}
              </h2>

              <p className="text-xs sm:text-sm text-ink leading-relaxed mb-2.5">
                {currentStep.description}
              </p>

              <p className="font-mono text-[11px] text-muted mb-3">
                Klik tombol yang disorot atau tekan{" "}
                {isLastStep ? "Selesai" : "Lanjut"}.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t-2 border-ink/15">
                {stepIdx > 0 ? (
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="btn-brutal btn-brutal-white text-xs"
                  >
                    Sebelumnya
                  </button>
                ) : (
                  <span className="font-mono text-[11px] text-muted">
                    {activeKind === "dashboard" ? "Panduan Dashboard" : "Panduan Awal"}
                  </span>
                )}

                <button
                  ref={nextBtnRef}
                  type="button"
                  onClick={handleNext}
                  className="btn-brutal text-xs"
                >
                  {isLastStep ? "Selesai" : "Lanjut"}
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
