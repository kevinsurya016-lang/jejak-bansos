-- =============================================================================
-- 00_roles.sql — Role database (dijalankan oleh SUPERUSER/admin cluster)
-- =============================================================================
-- Pemisahan hak akses (temuan CTO C2/C3):
--   jb_owner : pemilik seluruh objek skema. HANYA dipakai untuk migrasi/ops.
--              Tidak pernah dipakai oleh aplikasi web.
--   jb_app   : role koneksi aplikasi web. BUKAN pemilik tabel, tidak punya hak
--              DDL, tidak bisa DISABLE TRIGGER, tidak BYPASSRLS, dan TIDAK punya
--              hak INSERT/UPDATE/DELETE langsung ke tabel kritis. Semua mutasi
--              wajib lewat fungsi api_* (SECURITY DEFINER) yang memvalidasi
--              sesi, peran, MFA, dan alur status.
--
-- Placeholder __JB_OWNER_PASSWORD__ / __JB_APP_PASSWORD__ diganti oleh
-- scripts/db-setup.mjs (sudah di-escape sebagai literal SQL).
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jb_owner') THEN
    CREATE ROLE jb_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jb_app') THEN
    CREATE ROLE jb_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
  END IF;
END $$;

ALTER ROLE jb_owner PASSWORD __JB_OWNER_PASSWORD__;
ALTER ROLE jb_app   PASSWORD __JB_APP_PASSWORD__;

-- Batas waktu defensif untuk koneksi aplikasi.
ALTER ROLE jb_app SET statement_timeout = '15s';
ALTER ROLE jb_app SET idle_in_transaction_session_timeout = '30s';
-- Jangan pernah mencatat parameter query aplikasi (password/token) ke log server.
-- Di managed Postgres non-superuser (mis. Neon), parameter SUSET ini dilewati dengan NOTICE.
DO $$
BEGIN
  ALTER ROLE jb_app SET log_parameter_max_length_on_error = 0;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Lewati log_parameter_max_length_on_error (butuh superuser)';
END $$;
