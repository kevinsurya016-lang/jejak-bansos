# Go-Live Checklist — Jejak Bansos (v1.2)

Daftar periksa wajib sebelum mempublikasikan **Jejak Bansos** ke internet publik untuk operasional nyata.

---

## 1. Keamanan & Manajemen Rahasia (WAJIB)
- [ ] Set `DEMO_MODE=false` dan hapus seluruh akun demo (`seed-demo.ts` JANGAN PERNAH dijalankan di produksi).
- [ ] Buat kunci kriptografi unik baru 32-byte base64 untuk `NIK_ENC_KEY`, `NIK_HMAC_KEY`, dan `MFA_ENC_KEY` (berbeda dari dev/staging) dan simpan di **KMS / Vault eksternal** (AWS Secrets Manager / GCP Secret Manager / HashiCorp Vault).
- [ ] Buat password acak minimal 24 karakter untuk `JB_OWNER_PASSWORD` dan `JB_APP_PASSWORD`.
- [ ] Pastikan aplikasi web **hanya** menggunakan koneksi `jb_app` (bukan `jb_owner` dan bukan `postgres` superuser).
- [ ] Set `COOKIE_SECURE=true` dan layani seluruh trafik di balik HTTPS (TLS 1.3).
- [ ] Atur `TRUST_PROXY_HOPS` sesuai jumlah reverse proxy/WAF tepercaya (mis. `1` untuk Nginx/ALB/Cloudflare).
- [ ] Aktifkan **MFA TOTP (`/keamanan`)** secara wajib untuk seluruh akun `KEMOS_APPROVER`, `KEMOS_BENDAHARA`, dan `KOMDIGI_ADMIN`.
- [ ] Terapkan IP allowlist (VPN / jaringan kantor) di lapisan WAF/Reverse Proxy untuk rute `/kemensos`, `/komdigi`, dan `/kecamatan`.
- [ ] Jalankan **Penetration Testing (Pentest)** eksternal independen & tutup seluruh temuan sebelum peluncuran.

## 2. Kepatuhan Hukum & Privasi (UU No. 27 Tahun 2022 tentang PDP)
- [ ] Isi variabel lingkungan `NEXT_PUBLIC_ORG_NAME`, `NEXT_PUBLIC_ORG_ADDRESS`, `NEXT_PUBLIC_DPO_EMAIL`, dan `NEXT_PUBLIC_SITE_URL`.
- [ ] Tinjau dan sahkan naskah `/privasi` dan `/syarat` bersama bagian hukum / Pejabat PDP (DPO).
- [ ] Tetapkan SOP pemenuhan hak subjek data (akses, perbaikan, keberatan) di tingkat kecamatan.
- [ ] Verifikasi dan petakan kode wilayah `kelurahan.kode` ke kode resmi **Kemendagri (Permendagri 72/2019)** sebelum integrasi sistem eksternal.

## 3. Infrastruktur, Backup & Disaster Recovery (DR)
- [ ] Jalankan PostgreSQL 18 dengan **Point-in-Time Recovery (PITR)** dan backup terenkripsi otomatis harian ke lokasi terpisah.
- [ ] Uji restore backup secara berkala (minimal kuartalan) dan pastikan `fn_verify_audit_chain()` lulus pasca-restore.
- [ ] Jadwalkan ekspor/arsip eksternal berkala `audit_checkpoint.last_row_hash` (WORM storage / bucket terkunci) sebagai jangkar anti-repudiation eksternal.
- [ ] Siapkan minimal 2 replika container aplikasi di balik Load Balancer dengan health check ke `GET /api/health`.

## 4. Observability, Monitoring & Respons Insiden
- [ ] Pasang alert otomatis jika `GET /api/health` mengembalikan `503` atau latensi DB > 500ms.
- [ ] Jadwalkan pemanggilan berkala `fn_run_anomaly_scan()` dan `fn_checkpoint_audit_chain()` (harian).
- [ ] Siapkan alert kritis jika `fn_verify_audit_chain_fast()` mendeteksi `ok = false` atau terjadi lonjakan `ACCOUNT_LOCKED` / `MFA_FAILED`.
- [ ] Dokumentasikan alur respons insiden dan kontak darurat (Tim Infra, Komdigi, DPO, Kemensos).

## 5. Verifikasi Teknis Sebelum Rilis
- [ ] `npm run lint` — 0 error, 0 warning
- [ ] `npm run typecheck` — 0 error
- [ ] `npm audit --omit=dev` — 0 kerentanan produksi
- [ ] `npm run test:unit` — 100% lulus
- [ ] `npm run test:abuse` — 60/60 lulus (di staging)
- [ ] `npm run build && npm run test:e2e` — 39/39 lulus (di staging)
