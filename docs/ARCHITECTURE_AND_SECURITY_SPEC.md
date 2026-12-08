# Spesifikasi Arsitektur & Keamanan — Jejak Bansos (v1.2)

Dokumen referensi teknis untuk tim engineering, auditor keamanan, dan penilai independen.

---

## 1. Arsitektur Lapisan Sistem

```mermaid
flowchart TB
    subgraph Client["Klien (Browser / Publik / Petugas)"]
        PUB["Publik & Warga"]
        STF["Petugas (Kecamatan / Kemensos / Komdigi)"]
    end

    subgraph Edge["Reverse Proxy / WAF + Next.js 16 Proxy"]
        WAF["TLS 1.3 + Security Headers (CSP/HSTS/XFO)"]
        PRX["src/proxy.ts (Session Cookie Gate)"]
    end

    subgraph App["Aplikasi Web Next.js 16 (Node 22, Non-Root)"]
        RSC["Server Components & Actions (requireRole + Zod)"]
        AUTH["src/lib/auth.ts + totp.ts (scrypt + RFC 6238)"]
        CR["src/lib/crypto.ts (AES-256-GCM + HMAC-SHA256)"]
        SVC["src/lib/services.ts (Parameterized SQL + withUser)"]
    end

    subgraph DB["PostgreSQL 18 (Koneksi jb_app Non-Owner)"]
        RLS["Row Level Security (Isolasi Peran & Wilayah)"]
        TRG["Trigger Guards (4-Eyes, SoD, Immutability)"]
        AUD["audit_log (Append-Only SHA-256 Hash-Chain)"]
        DEF["SECURITY DEFINER Auth & Public APIs"]
    end

    PUB --> WAF --> PRX --> RSC
    STF --> WAF --> PRX --> RSC
    RSC --> AUTH --> DEF
    RSC --> CR
    RSC --> SVC --> RLS --> TRG --> AUD
```

---

## 2. Entity Relationship Diagram (ERD Ringkas)

```mermaid
erDiagram
    kecamatan ||--o{ kelurahan : memiliki
    kelurahan ||--o{ warga : domisili
    app_user ||--o| warga : akun_warga
    app_user ||--o{ app_session : sesi
    warga ||--o{ pengajuan : mengajukan
    program_bansos ||--o{ pengajuan : program
    program_bansos ||--o{ program_exclusion : eksklusi
    batch_rekap ||--o{ pengajuan : memuat
    pengajuan ||--o| penyaluran : dicairkan_via_sp2d
    pengajuan ||--o{ reversal : dikoreksi_via
    pengajuan ||--o{ anomaly_alert : memicu
    system_config ||--o{ config_change_request : diubah_via_4eyes
    audit_log ||--o{ audit_checkpoint : diverifikasi_pada
```

---

## 3. State Machine Pengajuan & Reversal

### Pengajuan (`status_pengajuan`)
- `SUBMITTED` → `VERIFIED_KEC` (`KEC_OPERATOR`, wilayah sama) | `REJECTED` (`KEC_OPERATOR`/`KEC_KASI`)
- `VERIFIED_KEC` → `IN_BATCH` (`KEC_OPERATOR`, batch `DRAFT` wilayah sama) | `REJECTED`
- `IN_BATCH` → `BATCH_SUBMITTED` (`KEC_KASI` wilayah sama, `batch_rekap.status = 'SUBMITTED'`, `submitted_by <> created_by`)
- `BATCH_SUBMITTED` → `VERIFIED` (`KEMOS_VERIFIKATOR`, `0 < nilai_disetujui <= nilai_diajukan`, `verified_by <> created_by`) | `REJECTED`
- `VERIFIED` → `APPROVED` (`KEMOS_APPROVER`; bila `nilai_disetujui > fn_threshold()` wajib `co_approved_by <> approved_by`) | `REJECTED`
- `APPROVED` → `DISBURSED` (**hanya** via `INSERT INTO penyaluran` oleh `KEMOS_BENDAHARA` + SoD + GUC `app.via_penyaluran`)
- `DISBURSED` → `RECEIVED` (`KEC_OPERATOR`/`KEC_KASI` wilayah sama)
- `APPROVED`/`DISBURSED`/`RECEIVED` → `CANCELLED` atau ubah `nilai_disetujui` (**hanya** via `fn_apply_reversal()` setelah reversal `APPROVED` oleh 2 approver berbeda)

### Reversal (`status_reversal`)
- `PENDING` (`requested_by`: `KEMOS_APPROVER` / `KOMDIGI_ADMIN` / `KEC_KASI`)
- `PENDING` → `APPROVED_1` (`approved_by <> requested_by`, `KEMOS_APPROVER` / `KOMDIGI_ADMIN`) | `REJECTED`
- `APPROVED_1` → `APPROVED` (`co_approved_by <> approved_by <> requested_by`) | `REJECTED`
- `APPROVED` → `fn_apply_reversal(id)` → menandai `applied_at` & mengubah `pengajuan` secara atomik

---

## 4. Matriks RBAC & Pemisahan Tugas (SoD)

| Peran | Wilayah | Buat Pengajuan | Verif. Kec | Kirim Batch | Verif. Kemos | Approve | Salurkan SP2D | Reversal | Audit & Config |
|---|---|---|---|---|---|---|---|---|---|
| `MASYARAKAT` | Diri sendiri | ✅ (diri) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `KEC_OPERATOR` | 1 Kecamatan | ✅ | ✅ | ❌ (buat draft) | ❌ | ❌ | ❌ | ❌ | ❌ |
| `KEC_KASI` | 1 Kecamatan | ❌ | ❌ | ✅ (4-mata) | ❌ | ❌ | ❌ | Ajukan | ❌ |
| `KEMOS_VERIFIKATOR` | Nasional | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `KEMOS_APPROVER` | Nasional | ❌ | ❌ | ❌ | ❌ | ✅ (4-mata) | ❌ | Ajukan/Putus | ❌ |
| `KEMOS_BENDAHARA` | Nasional | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ (SoD) | ❌ | ❌ |
| `KOMDIGI_AUDITOR` | Nasional | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | Lihat | Verif/Anomali/CSV |
| `KOMDIGI_ADMIN` | Nasional | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | Ajukan/Putus | Config 4-mata |

---

## 5. Model Kriptografi & Ancaman (STRIDE Ringkas)

| Ancaman (STRIDE) | Kontrol Teknis di v1.2 |
|---|---|
| **Spoofing** | Password `scrypt` (OWASP), MFA TOTP RFC 6238 + 8 kode pemulihan, rotasi sesi pasca-MFA, lockout 5x gagal, dual rate-limit (IP + username). |
| **Tampering** | Trigger immutability (`fn_pengajuan_guard`, `fn_reversal_guard`, `fn_system_config_guard`), `audit_log` append-only berantai SHA-256 + deteksi manipulasi owner. |
| **Repudiation** | Seluruh mutasi data maupun event autentikasi (`LOGIN_*`, `LOGOUT`, `MFA_*`, `PASSWORD_CHANGED`) terikat identitas aktor di `audit_log` (`fn_require_audit_context`). |
| **Information Disclosure** | NIK dienkripsi AES-256-GCM (kunci di luar DB), blind index HMAC-SHA256, RLS per peran/wilayah, kolom `password_hash`/`mfa_secret_enc` dicabut dari `jb_app`, zero PII di portal publik. |
| **Denial of Service** | `statement_timeout = 15s`, `idle_in_transaction_session_timeout = 30s`, rate-limit berbasis DB tahan multi-instance + anti-spoofing `X-Forwarded-For`, verifikasi audit inkremental (`audit_checkpoint`). |
| **Elevation of Privilege** | Pemisahan role DB `jb_owner` vs `jb_app` (`NOSUPERUSER NOBYPASSRLS`), `requireRole()` di setiap halaman/aksi + RLS + trigger guard berlapis. |
