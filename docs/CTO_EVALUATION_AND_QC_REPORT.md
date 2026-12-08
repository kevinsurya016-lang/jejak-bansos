# Laporan Evaluasi Komprehensif CTO & Quality Control (QC) — Jejak Bansos

> **Disusun oleh:** CTO Evaluation & Engineering Team
> **Versi Produk:** v1.1 (audit awal) → **v1.2 (hardened & public-preview ready)**
> **Tanggal:** 24 November 2026
> **Status Rilis:** ✅ **Lulus Seluruh 6 Gerbang QC Teknis** (Siap Uji Publik/Staging; wajib menyelesaikan item non-teknis di `docs/GO_LIVE_CHECKLIST.md` sebelum operasional dana nyata).

---

## 1. Ringkasan Eksekutif

Audit menyeluruh terhadap repositori aktual `jejak-bansos` menemukan bahwa kode dasar telah berkembang jauh melampaui dokumen konteks v1.0 (beralih ke Next.js 16.4.6 + React 19 + raw `pg` + PostgreSQL 18 dengan pemisahan `jb_owner`/`jb_app` dan 57 kelurahan). Namun pada saat audit dimulai, aplikasi **belum dapat dibangun maupun dijalankan** (37 error TypeScript akibat dependensi hilang di `package.json`) serta mengandung **beberapa celah keamanan, anti-korupsi, dan rekonsiliasi keuangan kritis** yang berbahaya jika langsung dipublikasikan.

Seluruh temuan kritis dan tinggi telah ditutup melalui **Patch Update v1.2** (`db/06_hardening_v12.sql`, hardening autentikasi + MFA TOTP, parameterisasi penuh layanan, peningkatan UI multi-aktor, Docker/CI, dan suite QC berlapis).

---

## 2. Daftar Temuan Audit CTO & Status Penyelesaian

### A. Blocker (Menghalangi Build & Operasional)

| ID | Lokasi | Temuan | Dampak | Perbaikan v1.2 | Status |
|---|---|---|---|---|---|
| **BLK-01** | `package.json` | Dependensi `pg`, `zod`, `recharts`, `qrcode`, `@types/pg`, `tsx`, `vitest` tidak terdaftar/terpasang | 37 error `tsc`, aplikasi gagal build & jalan | Dipasang lengkap + tambah skrip `typecheck`, `db:*`, `test:*` | ✅ Selesai |
| **BLK-02** | `scripts/db-setup.ts` | `.replace()` hanya mengganti kemunculan pertama `__JB_OWNER_PASSWORD__` (yang ada di komentar `00_roles.sql`) | `db-setup` gagal syntax error saat membuat role | Diubah ke `.replaceAll()` + tabel `schema_migrations` idempotent | ✅ Selesai |
| **BLK-03** | `scripts/with-db.ps1` | Pipe `pg_ctl start \| Out-Null` menggantung tanpa batas di Windows akibat handle stdout | Otomasi DB lokal macet | Diperbaiki dengan `Start-Process` + pengecekan status | ✅ Selesai |
| **BLK-04** | `.env.example`, `README.md`, Docker/CI | Tidak ada `.env.example`, `README.md` masih boilerplate, tidak ada `Dockerfile`/CI | Tidak reproducible untuk tim/deployment publik | Dibuat lengkap (`.env.example`, `Dockerfile`, `docker-compose.yml`, CI GitHub Actions) | ✅ Selesai |

### B. Temuan Kritis Keamanan & Anti-Korupsi

| ID | Lokasi | Temuan & Skenario Eksploitasi | Perbaikan v1.2 | Bukti Uji |
|---|---|---|---|---|
| **CRT-01** | `db/03_triggers_audit.sql` (`fn_pengajuan_guard`) | Transisi `IN_BATCH -> BATCH_SUBMITTED` tidak memeriksa peran `KEC_KASI` maupun status batch → **Operator dapat melompati persetujuan 4-mata Kasi** | Guard ketat mewajibkan `KEC_KASI` wilayah terkait + `batch_rekap.status = 'SUBMITTED'` oleh Kasi tersebut | Abuse #37 ✅ |
| **CRT-02** | `db/03_triggers_audit.sql` (`fn_pengajuan_guard`) | Transisi `APPROVED -> DISBURSED` tidak memeriksa keberadaan SP2D → **Aktor dapat memalsukan status `DISBURSED` tanpa catatan `penyaluran`** | Wajib GUC `app.via_penyaluran` dari trigger `fn_penyaluran_after()` + eksistensi baris `penyaluran` | Abuse #38 ✅ |
| **CRT-03** | `db/03_triggers_audit.sql` (`fn_pengajuan_guard`) | Data inti (`nilai_diajukan`, `alasan`, dll.) dan `nilai_disetujui` saat status `VERIFIED` masih bisa diubah tanpa reversal; `approved_by` langkah 1 bisa diisi non-approver atau ditimpa | Immutability data inti di semua status; `nilai_disetujui` terkunci pasca-verifikasi; `approved_by` hanya oleh `KEMOS_APPROVER` & tidak dapat ditimpa | Abuse #39, #40, #41, #42 ✅ |
| **CRT-04** | `db/03_triggers_audit.sql` (`fn_reversal_guard`) | `PENDING -> APPROVED_1` bisa tanpa mengisi `approved_by`; `approved_by` bisa ditimpa; pengajuan sama bisa punya beberapa reversal aktif bersamaan | Kunci `approved_by`/`co_approved_by`, wajib terisi sesuai transisi, + partial unique index `ux_reversal_active_pengajuan` | Abuse #44, #45, #46 ✅ |
| **CRT-05** | `db/04_rls_api.sql`, `src/lib/auth.ts` | `jb_app` bisa `SELECT password_hash FROM app_user`; login/gagal/logout **tidak dicatat ke `audit_log`** walau halaman login mengklaim "Semua login tercatat" | `REVOKE SELECT` kolom rahasia pada `app_user`; fungsi `SECURITY DEFINER` `api_auth_*` menulis seluruh event auth/MFA ke hash-chain `audit_log` | Abuse #47, #51 & E2E CSV ✅ |
| **CRT-06** | `db/04_rls_api.sql` (`api_stats_public`) | **Ketidakcocokan akuntansi Rp 200.000** antara `total_disalurkan` (dari `penyaluran.nilai`) dan `per_program` (dari `pengajuan.nilai_disetujui` pasca-reversal) | Rekonsiliasi: `per_program.nilai_disalurkan` dihitung dari `penyaluran.nilai` (`SUM === total_disalurkan`), dan `nilai_disetujui_terkini` ditampilkan terpisah | Abuse #52 & E2E `/api/stats` ✅ |
| **CRT-07** | `src/app/api/lacak/route.ts`, `src/app/actions.ts` | Header `X-Forwarded-For` langsung dipercaya → **penyerang bisa memalsukan IP untuk melewati rate-limit** | Helper `extractClientIp()` berbasis `TRUST_PROXY_HOPS` + dual rate-limit (per-IP & per-username / per-nomor pengajuan) | Unit `http.test.ts` ✅ |

### C. Temuan Tinggi (Skalabilitas, Tata Kelola, & Kepatuhan)

| ID | Lokasi | Temuan | Perbaikan v1.2 | Status |
|---|---|---|---|---|
| **HGH-01** | `src/app/komdigi/page.tsx` | `fn_verify_audit_chain()` melakukan full scan O(N) di setiap buka halaman `/komdigi` → rawan timeout 15 detik | Tabel `audit_checkpoint` + `fn_verify_audit_chain_fast()` inkremental + tombol "Verifikasi Penuh & Checkpoint" | ✅ Selesai |
| **HGH-02** | `src/lib/services.ts` | String interpolation `${where}` dan `LIMIT ${limit}` pada query SQL | Dihapus total; diganti filter bertipe & parameter terikat `$1..$n` | ✅ Selesai |
| **HGH-03** | `src/lib/auth.ts`, `db/02_tables.sql` | Tidak ada MFA TOTP & ubah password untuk peran berwenang tinggi; `COOKIE_SECURE` default `false` | MFA TOTP RFC 6238 (QR lokal offline + 8 kode pemulihan), rotasi sesi anti-fixation, `/keamanan`, `COOKIE_SECURE` aman default di produksi | ✅ Selesai |
| **HGH-04** | `system_config` (`threshold_4eyes`) | Tidak ada tata kelola perubahan ambang batas 4-mata; `/kemensos` hardcode `10_000_000` | Tabel `config_change_request` (wajib 2 Admin Komdigi), trigger pengunci `system_config`, `/kemensos` baca dinamis `fn_threshold()` | ✅ Selesai |
| **HGH-05** | `src/app/kecamatan/page.tsx`, `src/app/kemensos/page.tsx` | Kasi tidak punya panel reversal di UI; Bendahara tidak punya tabel riwayat SP2D; tidak ada halaman detail/timeline pengajuan | Panel reversal Kasi aktif, tabel SP2D aktif, halaman detail `/pengajuan/[id]` + cetak bukti, pencarian & filter semua dasbor | ✅ Selesai |
| **HGH-06** | `src/app/privasi/page.tsx`, `src/app/lacak/page.tsx`, `src/app/globals.css` | Placeholder `[Isi nama instansi...]` tampil di UI; banner demo tidak gated `DEMO_MODE`; CSS unlayered di Tailwind v4 | Konfigurasi env `NEXT_PUBLIC_ORG_*`, gating `DEMO_MODE`, `@layer base`/`@layer components`, `robots.ts`, `sitemap.ts`, `error.tsx`, `not-found.tsx` | ✅ Selesai |
| **HGH-07** | `src/app/loading.tsx` (ditemukan saat E2E QC) | Root `loading.tsx` menyebabkan `redirect()` RBAC mengirim HTTP `200` streaming alih-alih HTTP `307` | Root `loading.tsx` dihapus agar pelanggaran RBAC mengembalikan HTTP `307 Temporary Redirect` sejati | ✅ Selesai |

---

## 3. Matriks Hasil Quality Control (QC) Per Tahap

| Tahap QC | Ruang Lingkup Verifikasi | Perintah Uji | Hasil Aktual |
|---|---|---|---|
| **QC Gate 1** | Dependensi, TypeScript, ESLint, Audit Prod Deps | `npm run typecheck`, `npm run lint`, `npm audit --omit=dev` | **0 error TS, 0 error/warning lint, 0 prod vulnerabilities** |
| **QC Gate 2** | Migrasi DB `01..06`, Seed 12 Aktor, Guard Anti-Korupsi & RLS | `RESET=1 npm run db:setup`, `npm run db:seed`, `npm run test:abuse` | **60/60 skenario abuse & keamanan LULUS** |
| **QC Gate 3** | Kriptografi AES-256-GCM, scrypt, TOTP RFC 6238, Sanitasi CSV, Anti-Spoof IP | `npm run test:unit` (Vitest) | **4/4 berkas, 18/18 unit test LULUS** |
| **QC Gate 4** | Production Build Next.js 16 (Turbopack), 21 Rute & Proxy | `npm run build` | **Build produksi bersih (exit 0)** |
| **QC Gate 5** | Uji E2E HTTP Produksi, Header Keamanan, RBAC Semua Aktor, Ekspor CSV, Rekonsiliasi | `npm run test:e2e` | **39/39 pemeriksaan E2E HTTP LULUS** |
| **QC Gate 6** | Sertifikasi Akhir Regresi & Verifikasi Visual Browser | Re-run full suite + inspeksi live preview | **100% LULUS** |

---

## 4. Catatan Dev Dependency & Rekomendasi Lanjutan

- `npm audit --omit=dev` (seluruh 101 paket produksi yang dijalankan di server) memiliki **0 kerentanan**.
- Terdapat 3 advisory dev-only pada `vitest@3.2.7` (`@vitest/mocker`, `tinypool`, tidak pernah dibundel ke server produksi). Dapat ditingkatkan ke `vitest@5.1+` bersamaan dengan upgrade `@types/node` ke `^22` pada siklus pemeliharaan berikutnya.
- Sebelum go-live dana sungguhan: wajib menuntaskan integrasi KMS/Vault eksternal, verifikasi kode wilayah Kemendagri (Permendagri 72/2019), peninjauan hukum UU PDP, dan pentest independen sesuai [`GO_LIVE_CHECKLIST.md`](./GO_LIVE_CHECKLIST.md).
