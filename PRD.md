# Product Requirements Document (PRD): MagangHub Auto-Attendance & Daily Log System

## 1. Overview
Sistem otomatisasi pengisian kehadiran (`attendances`) dan laporan harian (`daily-logs`) untuk portal **Monev MagangHub Kemnaker** (`https://monev.maganghub.kemnaker.go.id/`). Pengguna dapat menjadwalkan isian logbook untuk beberapa hari ke depan sekaligus (mingguan/bulanan), dan sistem akan menembak API resmi secara otomatis sesuai jadwal harian.

Pengembangan dibagi menjadi dua fase:
- **Fase 1 (Core CLI Engine):** Mematangkan script Node.js mandiri berbasis file JSON lokal (`session.json` & `jadwal.json`) untuk memastikan stabilitas autentikasi, rotasi token, dan akurasi payload API.
- **Fase 2 (Multi-User Web Dashboard):** Mengembangkan aplikasi web Next.js tanpa database SQL (menggunakan Upstash Redis JSON store) agar beberapa peserta magang dapat mendaftarkan sesi dan menjadwalkan logbook mereka melalui antarmuka web.

---

## 2. Reverse-Engineered API Specifications

### Base Configuration
- **Frontend Origin:** `https://monev.maganghub.kemnaker.go.id`
- **API Base URL:** `https://monev-api.maganghub.kemnaker.go.id/api/v1`
- **Mandatory Headers:**
  ```json
  {
    "Accept": "application/json",
    "Origin": "https://monev.maganghub.kemnaker.go.id",
    "Referer": "https://monev.maganghub.kemnaker.go.id/",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
  }
  ```

### Authentication & Token Lifecycle
- **Access Token (JWT):** Dikirim via header `Authorization: Bearer <access_token>`. Masa berlaku **6 jam** (`ttl: 21600`). Di frontend disimpan pada `sessionStorage` (`monev_access_token`).
- **Refresh Token (HttpOnly Cookie):** Disimpan sebagai cookie `monev_refresh_token` dengan masa aktif **30 hari**.
- **Critical Constraint — Refresh Token Rotation:** Server menerapkan *single-use refresh token*. Setiap request `POST /auth/refresh` yang sukses akan menghanguskan `monev_refresh_token` lama dan mengirimkan `monev_refresh_token` baru melalui response header `Set-Cookie`.

### Endpoints
1. **Refresh Session Token**
   - **Endpoint:** `POST /api/v1/auth/refresh`
   - **Headers:** `Cookie: monev_refresh_token=<current_refresh_token>`
   - **Response (`200 OK`):**
     - Body JSON: `{ "access_token": "eyJ..." }` (atau `data.access_token`)
     - Response Header `Set-Cookie`: `monev_refresh_token=<new_refresh_token>; Path=/; HttpOnly; Secure; SameSite=Lax`

2. **Get User Profile**
   - **Endpoint:** `GET /api/v1/me`
   - **Headers:** `Authorization: Bearer <access_token>`
   - **Purpose:** Mengambil `participant_id` (UUID) dan nama lengkap peserta secara otomatis saat onboarding user baru.

3. **Submit Attendance (Kehadiran)**
   - **Endpoint:** `POST /api/v1/attendances` *(verifikasi path & field status saat capture manual)*
   - **Headers:** `Authorization: Bearer <access_token>`, `Content-Type: application/json`
   - **Expected Payload:**
     ```json
     {
       "participant_id": "<uuid>",
       "date": "YYYY-MM-DD"
     }
     ```
     *(Catatan: Tambahkan field status kehadiran seperti `"status": "PRESENT"` sesuai hasil inspect network).*

4. **Submit Daily Log (Laporan Harian)**
   - **Endpoint:** `POST /api/v1/daily-logs`
   - **Headers:** `Authorization: Bearer <access_token>`, `Content-Type: application/json`
   - **Known Schema Payload:**
     ```json
     {
       "participant_id": "<uuid>",
       "date": "YYYY-MM-DD",
       "activity_log": "String uraian aktivitas harian",
       "lesson_learned": "String pembelajaran yang diperoleh",
       "obstacles": "String kendala yang dialami"
     }
     ```
     *(Catatan: Verifikasi apakah field `"state": "SUBMITTED"` perlu disertakan dalam request body).*

---

## 3. Functional Requirements — Fase 1 (Core CLI Script)

### Struktur Direktori
```text
/
├── absen.js          # Entry point utama eksekusi harian
├── monev.js          # Core API client (stateless, reusable untuk Fase 2)
├── session.json      # State penyimpanan participant_id & refresh_token aktif
├── jadwal.json       # Daftar jadwal logbook berdasarkan tanggal (YYYY-MM-DD)
└── package.json      # Konfigurasi Node.js (v20+ native fetch)
```

### Alur Eksekusi (`absen.js`)
1. **Timezone Resolution:** Hitung tanggal hari ini secara ketat dalam zona waktu **WIB (`UTC+7` / `Asia/Jakarta`)** dengan format `YYYY-MM-DD`.
2. **Schedule Lookup & Idempotency:**
   - Baca `jadwal.json` untuk key tanggal hari ini.
   - Jika tanggal tidak ditemukan atau `submitted === true`, hentikan proses dengan log `[SKIP]`.
3. **Atomic Token Rotation:**
   - Panggil `POST /api/v1/auth/refresh` menggunakan `refresh_token` dari `session.json`.
   - Ekstrak value `monev_refresh_token` baru dari `res.headers.getSetCookie()`.
   - **Wajib langsung tulis ulang `session.json`** sebelum menjalankan request berikutnya agar token baru tidak hilang jika terjadi error pada tahap submit absen/logbook.
4. **Sequential Submission:**
   - Kirim `POST /api/v1/attendances` menggunakan `access_token` baru.
   - Kirim `POST /api/v1/daily-logs` menggunakan `access_token` baru.
5. **State Persistence:**
   - Jika kedua request mengembalikan status `2xx`, ubah `submitted: true` dan catat `submitted_at` (ISO timestamp) pada tanggal terkait di `jadwal.json`.

### Data Schema Fase 1

**`session.json`**
```json
{
  "participant_id": "bce855ff-3cf0-41c1-9c4e-2107dc0eead1",
  "refresh_token": "<MONEV_REFRESH_TOKEN>",
  "updated_at": "2026-12-10T15:00:00.000Z"
}
```

**`jadwal.json`**
```json
{
  "2026-12-14": {
    "activity_log": "Uraian aktivitas...",
    "lesson_learned": "Pembelajaran yang diperoleh...",
    "obstacles": "Tidak ada kendala.",
    "submitted": false,
    "submitted_at": null
  }
}
```

---

## 4. Functional Requirements — Fase 2 (Multi-User Web App)

### Tech Stack
- **Framework:** Next.js (App Router) + TypeScript
- **Styling:** Tailwind CSS (UI minimalis, kontras tinggi, bersih tanpa dekorasi berlebihan)
- **Storage (No-SQL / Serverless-Safe):** Upstash Redis (menyimpan state user dan jadwal dalam struktur JSON key-value sehingga kompatibel dengan filesystem read-only Vercel tanpa perlu setup database relasional)
- **Scheduler:** External Cron (`cron-job.org`) menembak endpoint `/api/cron/absen` setiap jam (pukul 16:00–18:00 WIB) dengan header `Authorization: Bearer <CRON_SECRET>`

### Fitur Utama Fase 2
1. **1-Step Account Onboarding:**
   - User menempelkan `monev_refresh_token` pada form koneksi akun.
   - Backend langsung menembak `/auth/refresh` (mengamankan token rotasi pertama) lalu memanggil `GET /me` untuk mengisi `participant_id` dan `full_name` secara otomatis.
2. **Weekly Schedule Manager:**
   - Form input untuk menambahkan/mengedit jadwal logbook per tanggal (`activity_log`, `lesson_learned`, `obstacles`) serta memilih jam eksekusi harian (`submit_hour` dalam WIB).
   - Indikator status sesi (`ACTIVE` / `EXPIRED`) dan status logbook (`PENDING` / `SUBMITTED` / `FAILED`).
3. **Anti-Rate-Limit Cron Worker (`/api/cron/absen`):**
   - Memfilter user dengan `token_status === "ACTIVE"`, jadwal `PENDING` pada tanggal hari ini, dan `submit_hour` yang sesuai.
   - Menambahkan jeda acak (**3–8 detik**) antar eksekusi user untuk menghindari lonjakan trafik dari satu IP server.
   - Jika `/auth/refresh` mengembalikan `401`, ubah `token_status` user menjadi `"EXPIRED"` agar user mendapat notifikasi untuk menyambungkan ulang tokennya.

---

## 5. Edge Cases & Operational Constraints
- **Session Collision:** Jika user melakukan login manual di browser resmi MagangHub setelah mendaftarkan token ke sistem ini, browser akan me-rotasi `monev_refresh_token` dan membuat token yang tersimpan di sistem menjadi hangus (`401`). UI harus menampilkan peringatan mengenai hal ini.
- **Dry-Run Mode:** Script Fase 1 harus mendukung flag `--dry-run` (`node absen.js --dry-run`) untuk menguji pembacaan jadwal dan simulasi payload tanpa menembak endpoint `POST` absensi/logbook (dan tanpa menghanguskan refresh token).

---

## 6. Implementation Roadmap
- [x] **Step 1:** Inisialisasi project Fase 1 (`package.json`, `session.json`, `jadwal.json`, `absen.js`) dengan arsitektur modular agar core logic API client mudah dipindahkan ke Fase 2.
- [ ] **Step 2:** Lengkapi field payload `POST /attendances` dan `POST /daily-logs` setelah capture request manual terakhir.
- [ ] **Step 3:** Uji coba end-to-end Fase 1 pada 1 hari kerja dan verifikasi pembaruan otomatis `session.json` dan `jadwal.json`.
- [ ] **Step 4:** Migrasi core API client ke Next.js App Router + Upstash Redis untuk mendukung multi-user onboarding dan web dashboard (Fase 2).
