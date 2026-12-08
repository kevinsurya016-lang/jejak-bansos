# Buku Panduan Eksekutif CEO — Jejak Bansos (v1.2)

> **Untuk:** CEO / Pimpinan Eksekutif
> **Tujuan:** Memahami nilai strategis, cara kerja anti-korupsi tanpa jargon teknis berlebih, naskah demonstrasi live untuk pemangku kepentingan (Pemkot, Kemensos, Komdigi, BPK, DPRD), keputusan bisnis yang perlu ditetapkan, serta estimasi biaya operasional.

---

## 1. Apa Itu Jejak Bansos & Mengapa Ini Berbeda?

Sebagian besar aplikasi pemerintahan hanya menyimpan log aktivitas di lapisan aplikasi — artinya seorang admin atau pengembang nakal masih bisa masuk ke database, mengubah angka bantuan, atau menghapus riwayatnya.

**Jejak Bansos membalik paradigma tersebut:** seluruh aturan anti-korupsi ditanam **langsung di jantung basis data (PostgreSQL)**. Bahkan jika kode website memiliki bug atau ada oknum internal yang mencoba memanipulasi data langsung di database, **database sendiri yang menolak transaksi tersebut secara otomatis** dan mencatat setiap jejaknya dalam rantai kriptografi (*hash-chain* SHA-256) yang tidak dapat dihapus.

### 5 Nilai Jual Utama di Hadapan Pemerintah & Auditor
1. **Setiap Rupiah Terlacak & Terekoniliasi:** Angka SP2D di halaman transparansi publik selalu cocok 100% sampai ke rupiah terakhir dengan rincian per program.
2. **4-Mata Wajib (Anti-Kolusi Tunggal):** Bantuan bernilai besar (di atas Rp 10 juta), pengiriman rekap kecamatan, pembatalan/koreksi (*reversal*), hingga pengubahan ambang batas sistem **wajib melibatkan minimal 2 pejabat berbeda**.
3. **Pemisahan Tugas Mutlak (*Segregation of Duties*):** Orang yang menginput ≠ yang memverifikasi ≠ yang menyetujui ≠ yang mencairkan dana (Bendahara).
4. **Siap Audit BPK & Inspektorat dalam 1 Klik:** Auditor Komdigi dapat memverifikasi keutuhan seluruh rantai audit dan mengunduh laporan CSV resmi kapan saja.
5. **Melindungi Privasi Warga (Selaras UU PDP):** NIK warga dienkripsi AES-256-GCM dengan kunci terpisah di luar database; publik hanya melihat statistik agregat dan melacak dengan kombinasi nomor pengajuan + NIK.

---

## 2. Alur Distribusi & Pengawasan (Visual)

```mermaid
flowchart LR
    A["Warga / Operator Kec.\n(SUBMITTED)"] --> B["Operator Kec.\nVerifikasi Lapangan\n(VERIFIED_KEC)"]
    B --> C["Operator Kec.\nSusun Rekap\n(IN_BATCH)"]
    C --> D["Kasi Kec. (4-Mata)\nKirim Rekap\n(BATCH_SUBMITTED)"]
    D --> E["Verifikator Kemensos\nTetapkan Nilai\n(VERIFIED)"]
    E --> F{"Nilai > Rp 10 Jt?"}
    F -- "Ya (4-Mata)" --> G["Approver 1 + Approver 2\n(APPROVED)"]
    F -- "Tidak" --> H["Approver 1\n(APPROVED)"]
    G --> I["Bendahara Kemensos\nTerbitkan SP2D\n(DISBURSED)"]
    H --> I
    I --> J["Petugas Kec.\nKonfirmasi Terima\n(RECEIVED)"]
    J -. "Koreksi/Batal?" .-> K["Reversal 2-Approver\n(Tercatat Permanen)"]
```

---

## 3. Naskah Demo Live untuk Stakeholder (10 Menit)

Gunakan alur berikut saat mempresentasikan produk kepada **Pemkot / Dinsos / Kemensos / Komdigi / BPK**:

1. **Menit 1–2 — Halaman Transparansi Publik (`http://localhost:3000`)**
   - Tunjukkan **KPI utama**, **4 Portal Aktor**, grafik distribusi, tabel **Rekonsiliasi Dana per Program**, serta kartu **Bukti Integritas Jejak Audit Publik** (Head Hash + Open Data JSON/CSV).
   - Pesan kunci: *"Publik bisa memantau anggaran real-time tanpa satu pun data pribadi warga bocor."*
2. **Menit 3–4 — Pelacakan Mandiri Warga (`/lacak`)**
   - Masuk sebentar ke `/login` → klik **"Isi"** pada `warga_demo` → lihat nomor pengajuan di `/masyarakat`, klik nomornya untuk melihat **Bukti Pengajuan & Timeline Audit** (`/pengajuan/[id]`).
   - Buka `/lacak`, masukkan nomor pengajuan + NIK demo `0000030000000001` → tampil tahapan lengkap. Coba ubah 1 digit NIK → ditolak seragam (404).
3. **Menit 5–6 — Isolasi Wilayah & 4-Mata Kecamatan (`/kecamatan`)**
   - Login sebagai `operator_klojen` (lihat hanya data Klojen, tidak bisa melihat Lowokwaru) → buat rekap draft.
   - Login sebagai `kasi_klojen` → kirim rekap (4-mata) dan lihat panel pengajuan reversal.
4. **Menit 7–8 — Persetujuan 4-Mata > Rp 10 Juta & SP2D (`/kemensos`)**
   - Login sebagai `approver_kemensos` → lihat pengajuan ATENSI Rp 12 juta berstatus *"Menunggu co-approver lain"* (sistem menolak menyetujui 2 kali oleh orang yang sama).
   - Login sebagai `approver_kemensos_2` → klik **"Setujui (Co-Approver)"** → status berubah menjadi `APPROVED`.
   - Login sebagai `bendahara_kemensos` → salurkan dana SP2D & tunjukkan tabel **Riwayat Penyaluran (SP2D)**.
5. **Menit 9–10 — Pengawasan Independen Komdigi & MFA (`/komdigi` & `/keamanan`)**
   - Login sebagai `auditor_komdigi` → tunjukkan status **"✅ Utuh"** pada rantai hash audit, klik **"Pindai Anomali"**, klik **"Unduh CSV Audit"**, dan tunjukkan aktivitas login barusan langsung muncul di jejak audit.
   - Login sebagai `admin_komdigi` → ajukan perubahan `threshold_4eyes` → login `admin_komdigi_2` untuk menyetujui (4-mata).
   - Buka `/keamanan` → tunjukkan pengaturan **MFA TOTP (QR lokal)** & manajemen sesi perangkat.

---

## 4. Keputusan Bisnis yang Perlu Ditetapkan CEO Sebelum Produksi

| # | Keputusan Bisnis | Kondisi Saat Ini (v1.2) | Dampak Jika Diubah |
|---|---|---|---|
| **1** | **Kebijakan Multi-Program:** Apakah 1 NIK boleh menerima >1 program non-eksklusif (mis. PKH + BPNT)? | Diizinkan dengan *soft-flag* `anomaly_alert` (`MULTI_PROGRAM`); pasangan `PKH + BLT-KEL` ditolak keras via `program_exclusion`. | Dapat diubah menjadi tolak keras cukup dengan menambah baris di `program_exclusion` atau 1 trigger. |
| **2** | **Ambang Batas 4-Mata (`threshold_4eyes`)** | Rp 10.000.000 (dapat diubah dinamis lewat 2 Admin Komdigi). | Menentukan seberapa banyak pengajuan yang membutuhkan 2 approver. |
| **3** | **Integrasi Eksternal Tahap Lanjut** | Standalone + data referensi 57 kelurahan Kota Malang. | Integrasi API Dukcapil, DTSEN Kemensos, dan SP2D Bank Himbara/Pos perlu PKS antar-instansi. |
| **4** | **Penunjukan DPO & Tinjauan Hukum UU PDP** | Template Kebijakan Privasi & Syarat Layanan siap pakai. | Wajib diisi nama instansi resmi & email DPO sebelum operasional data warga asli. |

---

## 5. Estimasi Infrastruktur & Biaya Operasional (Skala 1 Kota / Kabupaten)

| Komponen | Spesifikasi Rekomendasi | Estimasi Biaya / Bulan |
|---|---|---|
| **App Server (2x Container HA)** | 2 vCPU, 4 GB RAM (di balik Load Balancer + WAF) | Rp 1,5 – 3 juta |
| **Managed PostgreSQL 18 (HA + PITR)** | 4 vCPU, 8 GB RAM, SSD 100 GB, backup harian otomatis | Rp 2,5 – 5 juta |
| **KMS / Secret Manager** | AWS KMS / GCP KMS / HashiCorp Vault | Rp 300 ribu – 1 juta |
| **Monitoring, Log & Alerting** | Prometheus/Grafana atau Datadog/Sentry | Rp 500 ribu – 1,5 juta |
| **Total Estimasi Operasional** | **Skala Kota Malang (~50–200 ribu pengajuan/tahun)** | **± Rp 5 – 10,5 juta / bulan** |

---

## 6. Register Risiko Eksekutif

| Risiko | Tingkat | Mitigasi Teknis & Organisatoris |
|---|---|---|
| Oknum admin mengubah angka bantuan diam-diam | Rendah (terkontrol) | DB trigger mengunci data + hash-chain SHA-256 mendeteksi manipulasi bahkan oleh pemilik DB. |
| Pencairan dana ganda akibat koneksi lambat | Rendah (terkontrol) | `idempotency_key` unik + constraint `UNIQUE(pengajuan_id)` di tabel `penyaluran`. |
| Pengambilalihan akun pejabat (phishing/password bocor) | Sedang → Rendah | Wajib aktifkan MFA TOTP (`/keamanan`), lockout 5x gagal, rotasi sesi, dan IP allowlist di WAF. |
| Kebocoran NIK warga | Rendah (terkontrol) | AES-256-GCM dengan kunci di KMS luar DB + RLS wilayah + zero PII di portal publik. |
