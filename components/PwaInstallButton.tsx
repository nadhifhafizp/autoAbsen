"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstallButton() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    if (standalone) {
      setInstalled(true);
      return;
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;

  async function handleInstall() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowIosHint((prev) => !prev);
  }

  return (
    <div className="relative">
      <button
        type="button"
        data-tour="install-pwa"
        onClick={handleInstall}
        className="btn-brutal btn-brutal-white text-xs sm:text-sm"
      >
        Install PWA
      </button>
      {showIosHint && (
        <div
          role="status"
          className="card-brutal absolute right-0 top-14 z-30 w-72 p-4 text-xs text-ink"
        >
          <p className="font-bold mb-1">Pasang di Layar Utama</p>
          <p className="text-muted leading-relaxed">
            Di iPhone/Safari: ketuk tombol Bagikan (Share), lalu pilih{" "}
            <strong>Add to Home Screen</strong>. Di Chrome/Edge desktop atau
            Android: pilih menu browser lalu <strong>Install App</strong>.
          </p>
        </div>
      )}
    </div>
  );
}
