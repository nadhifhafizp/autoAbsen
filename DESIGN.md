# Design Direction — MagangHub Auto Absen PWA

Referensi visual: `nadhifhafizp/photo-booth` (Kanna-style Neo-Brutalism).

## Palette
- **Brand:** `#5637f2` (primary violet), `#3a21c4` (dark)
- **Neutrals:** `#0e0b1f` (ink — teks utama & border 2.5px), `#fbf9ff` (paper — background), `#ffffff` (surface card), `#524e6e` (muted — >= 4.5:1 di atas putih/paper)
- **Accents:** `#c6ff3d` (lime — primary CTA & status `ACTIVE`/`SUBMITTED`), `#ffd84d` (yellow — highlight & focus ring), `#ff5fa2` (pink — status `EXPIRED`/`FAILED`)

## Typography
- **Display:** `Archivo Black` (uppercase, tight leading) untuk judul utama
- **Accent:** `Instrument Serif` (italic) untuk penekanan kata kunci
- **Body:** `Inter` untuk form, daftar jadwal, dan teks UI
- **Mono:** `JetBrains Mono` untuk tanggal (`YYYY-MM-DD`), jam WIB, dan status badge

## Dials
- **ENERGY:** 2 (Neo-brutalist border & offset shadow taktil pada card & tombol utama)
- **RHYTHM:** 2 (Hero/status bar ringkas di atas, workspace 2-kolom di desktop dan stack rapi di mobile)
- **MOTION:** 1 (Transisi tekan tombol `.btn-brutal` saja, tanpa animasi dekoratif berulang)
