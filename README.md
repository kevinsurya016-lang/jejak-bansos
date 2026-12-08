# Jejak Bansos (v1.2) — Sistem Audit & Akuntabilitas Distribusi Bantuan Sosial

Platform transparansi dan akuntabilitas distribusi bantuan sosial (prototipe Kota Malang: **5 kecamatan / 57 kelurahan**) dengan penegakan anti-korupsi **langsung di tingkat basis data PostgreSQL 18** (trigger, constraint, RLS, hash-chain SHA-256) — bukan hanya di kode aplikasi.

---

## Arsitektur & Fitur Utama (v1.2)

- **Multi-Aktor dengan Pemisahan Tugas (SoD) di Level DB**:
  - **Publik / Masyarakat**: Portal transparansi real-time (zero PII), lacak pengajuan tanpa login (`/lacak`), dasbor warga (`/masyarakat`), dan bukti pengajuan cetak (`/pengajuan/[id]`).
  - **Kecamatan (`KEC_OPERATOR`, `KEC_KASI`)**: Input pengajuan warga, verifikasi lapangan, penyusunan rekap (batch), pengiriman 4-mata oleh Kasi (pembuat ≠ pengirim), konfirmasi penerimaan, dan pengajuan reversal (`/kecamatan`).
  - **Kemensos (`KEMOS_VERIFIKATOR`, `KEMOS_APPROVER`, `KEMOS_BENDAHARA`)**: Penetapan nilai, persetujuan 4-mata wajib di atas ambang batas dinamis (`threshold_4eyes`, default Rp 10 juta), penyaluran SP2D idempotent anti-ganda, dan riwayat SP2D (`/kemensos`).
  - **Komdigi (`KOMDIGI_AUDITOR`, `KOMDIGI_ADMIN`)**: Verifikasi rantai hash audit (penuh & inkremental dengan checkpoint), pemindai anomali otomatis, tata kelola perubahan `threshold_4eyes` 4-mata (2 Admin), reversal 2-approver, dan ekspor CSV audit aman formula (`/komdigi`).
- **Keamanan & Kepatuhan UU PDP**:
  - NIK dienkripsi **AES-256-GCM** di lapisan aplikasi (kunci di luar DB) + **HMAC-SHA256** blind index.
  - Role database terpisah (`jb_owner` untuk migrasi vs `jb_app` non-owner untuk aplikasi web dengan Row Level Security & proteksi kolom `password_hash`).
  - Autentikasi **scrypt (OWASP)** + **MFA TOTP (RFC 6238)** dengan QR lokal offline & 8 kode pemulihan (`/keamanan`, `/login/mfa`).
  - Seluruh mutasi data maupun event autentikasi (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `ACCOUNT_LOCKED`, `LOGOUT`, `MFA_*`, `PASSWORD_CHANGED`) masuk ke **hash-chain `audit_log` append-only**.

---

## Prasyarat & Menjalankan Secara Lokal

- **Node.js 22+** dan **PostgreSQL 18**
- Salin `.env.example` ke `.env.local` dan isi password serta kunci 32-byte base64:

```bash
cp .env.example .env.local
```

Jalankan setup database, seed demo, dan aplikasi:

```bash
# 1. Install dependensi
npm install

# 2. Buat role, database, seluruh migrasi (01..06), dan seed demo (12 akun + data alur nyata)
RESET=1 npm run db:setup
npm run db:seed

# 3. Jalankan server pengembangan
npm run dev
# Buka http://localhost:3000
```

---

## Perintah Pengujian & Quality Control (QC)

| Perintah | Fungsi |
|---|---|
| `npm run typecheck` | Type-check TypeScript (`tsc --noEmit`) |
| `npm run lint` | Pemeriksaan ESLint (`eslint-config-next`) |
| `npm run test:unit` | Unit test Vitest (kriptografi, TOTP RFC 6238, sanitasi CSV, anti-spoofing IP) |
| `npm run test:abuse` | **60 skenario abuse-case** terhadap PostgreSQL 18 nyata (seluruh transaksi di-ROLLBACK) |
| `npm run build` | Production build Next.js 16 (Turbopack) |
| `npm run test:e2e` | **39 pengujian E2E HTTP** terhadap server produksi (`next start`), header keamanan, RBAC, & rekonsiliasi |

---

## Deployment Produksi (Docker)

```bash
docker compose up -d --build
```

Untuk panduan lengkap sebelum rilis publik, baca dokumentasi di folder [`docs/`](./docs):
- [`docs/CEO_EXECUTIVE_HANDBOOK.md`](./docs/CEO_EXECUTIVE_HANDBOOK.md) — Panduan Eksekutif CEO & Naskah Demo Stakeholder
- [`docs/CTO_EVALUATION_AND_QC_REPORT.md`](./docs/CTO_EVALUATION_AND_QC_REPORT.md) — Laporan Evaluasi Komprehensif CTO & Bukti QC Tiap Tahap
- [`docs/PATCH_UPDATE_v1.2.md`](./docs/PATCH_UPDATE_v1.2.md) — Dokumen Patch Update v1.1 → v1.2 & Panduan Migrasi
- [`docs/GO_LIVE_CHECKLIST.md`](./docs/GO_LIVE_CHECKLIST.md) — Daftar Periksa Pra-Rilis Publik (Infrastruktur, Keamanan, UU PDP)
- [`docs/ARCHITECTURE_AND_SECURITY_SPEC.md`](./docs/ARCHITECTURE_AND_SECURITY_SPEC.md) — Spesifikasi Teknis, ERD, State Machine & Threat Model STRIDE
