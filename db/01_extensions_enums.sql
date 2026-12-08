-- =============================================================================
-- 01_extensions_enums.sql — Ekstensi, privilege default, dan tipe enum
-- Dijalankan sebagai jb_owner di database jejak_bansos.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN
    CREATE EXTENSION pgcrypto;   -- digest/hmac/crypt/gen_random_bytes
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE EXTENSION pg_trgm;    -- pencarian nama fuzzy
  END IF;
END $$;

-- Hardening skema: tidak ada yang boleh membuat objek di public selain owner,
-- dan fungsi baru TIDAK otomatis bisa dieksekusi PUBLIC (default PostgreSQL).
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO jb_app;
ALTER DEFAULT PRIVILEGES FOR ROLE jb_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE jb_owner REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE jb_owner REVOKE ALL ON SEQUENCES FROM PUBLIC;

CREATE TYPE role_code AS ENUM (
  'MASYARAKAT',
  'KEC_OPERATOR',
  'KEC_KASI',
  'KEMOS_VERIFIKATOR',
  'KEMOS_APPROVER',
  'KEMOS_BENDAHARA',     -- BARU v1.1: pemisahan tugas eksekusi pembayaran (SoD)
  'KOMDIGI_AUDITOR',
  'KOMDIGI_ADMIN',
  'SYSTEM'               -- BARU v1.1: aktor proses otomatis (registrasi publik, job)
);

CREATE TYPE status_pengajuan AS ENUM (
  'SUBMITTED',        -- diajukan warga / diinput operator
  'VERIFIED_KEC',     -- lolos verifikasi lapangan kecamatan
  'IN_BATCH',         -- masuk draft batch rekap kecamatan
  'BATCH_SUBMITTED',  -- batch dikirim Kasi ke Kemensos
  'VERIFIED',         -- lolos verifikasi Kemensos (nilai_disetujui ditetapkan)
  'APPROVED',         -- disetujui (4-eyes bila > ambang)
  'DISBURSED',        -- dana disalurkan (SP2D)
  'RECEIVED',         -- penerima mengonfirmasi terima
  'REJECTED',         -- ditolak (terminal)
  'CANCELLED'         -- dibatalkan lewat reversal 2-approver (terminal)
);

CREATE TYPE status_batch     AS ENUM ('DRAFT', 'SUBMITTED', 'CANCELLED');
CREATE TYPE status_warga     AS ENUM ('PENDING_VERIFIKASI', 'TERVERIFIKASI', 'DITOLAK');
CREATE TYPE jenis_reversal   AS ENUM ('KOREKSI_NILAI', 'PEMBATALAN');
CREATE TYPE status_reversal  AS ENUM ('PENDING', 'APPROVED_1', 'APPROVED', 'REJECTED');
CREATE TYPE metode_penyaluran AS ENUM ('TRANSFER_BANK', 'KANTOR_POS', 'E_WALLET');
CREATE TYPE anomaly_severity AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE anomaly_status   AS ENUM ('OPEN', 'IN_REVIEW', 'CLOSED_FALSE_POSITIVE', 'CLOSED_CONFIRMED');
CREATE TYPE session_purpose  AS ENUM ('FULL', 'MFA_PENDING', 'MFA_SETUP', 'PASSWORD_CHANGE');
CREATE TYPE config_change_status AS ENUM ('PENDING', 'APPLIED', 'REJECTED');
