const pwaUrlInput = document.getElementById("pwa-url");
const hourSelect = document.getElementById("submit-hour");
const connectBtn = document.getElementById("connect-btn");
const statusBox = document.getElementById("status");

const savedUrl = localStorage.getItem("autoabsen_pwa_url");
if (savedUrl) pwaUrlInput.value = savedUrl;

function setStatus(message, bg = "#ece8ff") {
  statusBox.textContent = message;
  statusBox.style.background = bg;
  statusBox.classList.add("visible");
}

async function findRefreshCookie() {
  const cookies = await chrome.cookies.getAll({ name: "monev_refresh_token" });
  return (
    cookies.find((c) => c.domain.includes("maganghub.kemnaker.go.id")) ??
    cookies[0] ??
    null
  );
}

connectBtn.addEventListener("click", async () => {
  const pwaUrl = pwaUrlInput.value.trim().replace(/\/+$/, "");
  if (!pwaUrl) {
    setStatus("Masukkan URL PWA terlebih dahulu.", "#ffd84d");
    return;
  }

  localStorage.setItem("autoabsen_pwa_url", pwaUrl);
  connectBtn.disabled = true;
  setStatus("Mencari cookie monev_refresh_token...");

  try {
    const cookie = await findRefreshCookie();
    if (!cookie || !cookie.value) {
      setStatus(
        "Cookie belum ditemukan. Silakan login dulu di monev.maganghub.kemnaker.go.id.",
        "#ffd84d",
      );
      return;
    }

    setStatus("Menghubungkan ke PWA AutoAbsen...");
    const res = await fetch(`${pwaUrl}/api/onboard`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        refresh_token: cookie.value,
        submit_hour: Number(hourSelect.value),
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const label = data.user?.full_name || data.user?.participant_id || "Akun";
    setStatus(
      `Terhubung: ${label}. Jangan login ulang di tab MagangHub agar token tidak hangus.`,
      "#c6ff3d",
    );
    chrome.tabs.create({ url: pwaUrl });
  } catch (err) {
    setStatus(
      err instanceof Error ? err.message : "Gagal menghubungkan ke PWA.",
      "#ff5fa2",
    );
  } finally {
    connectBtn.disabled = false;
  }
});
