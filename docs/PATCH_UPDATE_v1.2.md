# Patch Update v1.2 — Jejak Bansos

> **Dari:** v1.1 → **Ke:** v1.2.0
> **Tanggal Rilis:** 24 November 2026
> **Sifat Migrasi:** Non-breaking (inkremental melalui `db/06_hardening_v12.sql` dan `schema_migrations`; berkas `db/00_roles.sql` s.d. `db/05_seed_reference.sql` tidak diubah).

---

## 1. Ringkasan Perubahan

Patch v1.2 mengubah prototipe v1.1 menjadi aplikasi yang dapat dibangun bersih, teruji end-to-end (unit + 60 abuse DB + 39 E2E HTTP), memiliki perlindungan anti-korupsi penuh tanpa celah bypass, mendukung MFA TOTP & audit autentikasi, memiliki rekonsiliasi keuangan 100% akurat, serta dilengkapi landing page dan antarmuka lengkap untuk setiap aktor.

---

## 2. Rincian Patch per Lapisan

### A. Basis Data (`db/06_hardening_v12.sql` — BARU)
1. **Keamanan Akun & Sesi**:
   - Menambah kolom MFA & higiene kata sandi pada `app_user` (`mfa_enabled`, `mfa_secret_enc`, `mfa_recovery_hashes`, `must_change_password`, `password_changed_at`).
   - Menambah aktor non-login `system_auth` (`role = 'SYSTEM'`, `aktif = false`) untuk pencatatan gagal login username tak dikenal ke `audit_log`.
   - Mengaktifkan enum `session_purpose` (`FULL`, `MFA_PENDING`, dll.) dan `user_agent` pada `app_session`.
   - Mencabut hak `SELECT`/`UPDATE` langsung atas kolom rahasia (`password_hash`, `mfa_secret_enc`) dari `jb_app`; memindahkan operasi autentikasi ke 11 fungsi `SECURITY DEFINER` (`api_auth_*`) yang otomatis menulis ke hash-chain `audit_log`.
2. **Hardening Trigger Anti-Korupsi**:
   - `fn_pengajuan_guard()`: mengunci kolom inti di semua status; menutup bypass `IN_BATCH -> BATCH_SUBMITTED` tanpa `KEC_KASI`; menutup bypass `APPROVED -> DISBURSED` tanpa SP2D (`app.via_penyaluran`); mengunci `nilai_disetujui` pasca-`VERIFIED`; melarang penimpaan `approved_by`; membatasi `RECEIVED` sesuai wilayah kecamatan.
   - `fn_penyaluran_guard()` & `fn_penyaluran_after()`: menambah pengecekan SoD Bendahara (`SOD_VIOLATION`) dan menyetel GUC `app.via_penyaluran`.
   - `fn_reversal_guard()` & `fn_apply_reversal()`: mengunci `approved_by`/`co_approved_by`, mewajibkan pengisian aktor sesuai transisi, mencatat `rejected_by`, mengunci baris `pengajuan FOR UPDATE`, membatasi Kasi ke wilayahnya, dan menambah partial unique index `ux_reversal_active_pengajuan`.
3. **Tata Kelola Konfigurasi 4-Mata (`config_change_request`)**:
   - Mengaktifkan enum `config_change_status` dan tabel `config_change_request` dengan `chk_cfg_4eyes` (`decided_by <> requested_by`).
   - Mengunci `system_config` agar hanya dapat diubah lewat persetujuan 2 `KOMDIGI_ADMIN` serta tercatat pada `audit_log`.
4. **Skalabilitas Audit & Rekonsiliasi Publik**:
   - Menambah tabel `audit_checkpoint` serta fungsi `fn_verify_audit_chain_fast()` dan `fn_checkpoint_audit_chain()`.
   - Merekonsiliasi `api_stats_public()` agar `SUM(per_program.nilai_disalurkan) === total_disalurkan`, serta mengekspos `audit_head_hash`, `threshold_4eyes`, dan `total_reversal_diterapkan`.
   - Menambah `api_pengajuan_timeline(uuid)` yang mematuhi visibilitas peran untuk halaman detail `/pengajuan/[id]`.
   - Menambah deteksi anomali otomatis `LARGE_VALUE_CUT` (>50% pemotongan nilai) dan pemindai `fn_run_anomaly_scan()` (`OPERATOR_VOLUME_SPIKE`, `STALE_APPROVED_UNDISBURSED`, `STALE_DISBURSED_UNCONFIRMED`).
   - Menambah 5 indeks performa (`ix_pengajuan_created`, `ix_pengajuan_batch`, `ix_audit_at`, `ix_session_expires`, `ix_anomaly_open`).

### B. Backend, Keamanan & API (`src/lib/`, `src/app/api/`, `src/proxy.ts`)
- **`src/lib/totp.ts` (BARU)**: Implementasi RFC 6238 TOTP berbasis `node:crypto`, QR SVG lokal offline (`qrcode`), dan 8 kode pemulihan sekali pakai ter-hash `scrypt`.
- **`src/lib/http.ts` (BARU)**: `extractClientIp()` tahan pemalsuan `X-Forwarded-For` berbasis `TRUST_PROXY_HOPS`.
- **`src/lib/crypto.ts`**: Guard anti-crash pada `verifyPassword()`, validator kekuatan password OWASP, enkripsi `secretEncrypt`/`secretDecrypt` (`MFA_ENC_KEY`).
- **`src/lib/auth.ts`**: Dual rate-limit (IP + username), `COOKIE_SECURE` aman default di produksi, alur `MFA_PENDING` + rotasi token sesi anti-fixation, manajemen sesi & ganti password.
- **`src/lib/services.ts`**: Menghapus seluruh string interpolation SQL (`${where}`, `${limit}`); menambah layanan detail pengajuan, riwayat SP2D, konfigurasi 4-mata, pemindai anomali, checkpoint audit, dan ekspor audit.
- **`src/lib/format.ts`**: Pemetaan error kode DB baru + `sanitizeCsvCell()` anti CSV Formula Injection.
- **API baru & diperbarui**:
  - `POST /api/auth/login`, `POST /api/auth/logout` (dengan validasi `Origin`)
  - `GET /api/export/audit` (CSV audit khusus Komdigi, `no-store`, sanitasi formula)
  - `GET /api/export/transparansi` (Open Data publik JSON/CSV, zero PII)
  - `POST /api/lacak` (dual rate-limit IP + nomor pengajuan)
  - `GET /api/health` (latensi DB & versi `1.2.0`)
- **`src/proxy.ts`**: Memperluas proteksi rute ke `/keamanan/:path*` dan `/pengajuan/:path*`.

### C. Antarmuka Pengguna & Halaman Publik (`src/app/`, `src/components/`)
- **Landing Page (`/`)**: Redesign eksekutif dengan hero institusional, 4 kartu portal aktor interaktif, tabel rekonsiliasi SP2D vs nilai terkini, kartu Bukti Integritas Hash-Chain Publik + unduh Open Data, dan 6 pilar anti-korupsi.
- **Login (`/login`) & MFA (`/login/mfa`)**: Tombol "Isi" 1-klik untuk 12 akun demo (hanya saat `DEMO_MODE=true`) + tantangan verifikasi TOTP/kode pemulihan.
- **Keamanan Akun (`/keamanan` — BARU)**: Ubah password, aktivasi/nonaktivasi MFA TOTP dengan QR SVG lokal, tampilan 8 kode pemulihan, daftar sesi aktif & cabut perangkat lain.
- **Detail Pengajuan (`/pengajuan/[id]` — BARU)**: Detail lengkap + timeline audit berantai + tanda tangan 4-mata + bukti SP2D + riwayat reversal + tombol cetak.
- **Dasbor Aktor (`/masyarakat`, `/kecamatan`, `/kemensos`, `/komdigi`)**: Pencarian & filter status/tabel, tautan detail pengajuan, panel reversal untuk `KEC_KASI`, ambang batas dinamis di Kemensos, tabel riwayat SP2D, panel tata kelola `threshold_4eyes`, pemindai anomali, checkpoint audit, dan tombol unduh CSV audit.
- **Kepatuhan & SEO**: Halaman `/privasi` & `/syarat` bebas placeholder mentah, `error.tsx`, `not-found.tsx`, `robots.ts`, `sitemap.ts`, dan perbaikan cascade CSS `@layer` Tailwind v4.

### D. DevOps, Testing & Tooling
- `package.json`: Melengkapi dependensi & skrip QC; `npm audit --omit=dev` = 0 kerentanan.
- `scripts/db-setup.ts`: Perbaikan `.replaceAll()` dan pelacakan `schema_migrations`.
- `scripts/seed-demo.ts`: Menambah `admin_komdigi_2` (12 akun demo) dan membersihkan warning ESLint.
- `scripts/test-abuse.ts`: Diperluas dari 36 menjadi **60 skenario** (100% lulus).
- `tests/unit/*`: 18 unit test Vitest (100% lulus).
- `scripts/test-e2e.ts`: 39 pengujian E2E HTTP produksi (100% lulus).
- `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.github/workflows/ci.yml`, `.env.example`.

---

## 3. Panduan Migrasi & Rollback

### Upgrade dari v1.1 ke v1.2 (Data Eksisting Tetap Aman)
```bash
npm install
npm run db:setup        # otomatis mendeteksi 01..05 dan hanya menerapkan 06_hardening_v12.sql
npm run build
```

### Fresh Install (Lingkungan Baru / Demo)
```bash
npm install
RESET=1 npm run db:setup
npm run db:seed
npm run build
```

### Prosedur Rollback (Jika Diperlukan)
1. Kembalikan backup snapshot PostgreSQL sebelum migrasi `06_hardening_v12.sql` (`pg_restore`).
2. Checkout tag/commit v1.1 pada aplikasi dan jalankan ulang `npm run build`.
3. Catatan: Karena `audit_log` bersifat append-only, jangan pernah melakukan `DELETE`/`TRUNCATE` pada `audit_log` di produksi.
