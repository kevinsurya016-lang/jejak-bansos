-- =============================================================================
-- 08_product_update.sql — Pembaruan Produk:
--   1. Hapus deteksi anomali otomatis & nonaktifkan akun auditor_komdigi
--   2. Tambah tabel catatan_pengawas (pelaporan manual human-in-the-loop) + RLS
--   3. Konfirmasi bansos oleh Masyarakat wajib melampirkan BUKTI_TERIMA valid
--   4. Pendaftaran akun warga mandiri (api_warga_register)
--   5. Admin God Mode RPCs (api_admin_*) khusus KOMDIGI_ADMIN (list/create/edit/
--      delete akun, manipulasi/hapus pengajuan, delete all data) — tetap teraudit
-- =============================================================================

-- ---------- 1. Matikan deteksi anomali otomatis & nonaktifkan auditor ----------
DROP TRIGGER IF EXISTS trg_pengajuan_20_anomaly ON pengajuan;
DROP TRIGGER IF EXISTS trg_pengajuan_20_upd_anomaly ON pengajuan;
DROP TRIGGER IF EXISTS trg_pengajuan_25_fast_anomaly ON pengajuan;

UPDATE app_user SET aktif = false WHERE username = 'auditor_komdigi';

-- ---------- 2. Catatan Pengawas Manual (Human-in-the-Loop) ----------
CREATE TABLE IF NOT EXISTS catatan_pengawas (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengajuan_id          uuid REFERENCES pengajuan(id) ON DELETE SET NULL,
  kategori              text NOT NULL CHECK (kategori IN ('DATA_TIDAK_SESUAI','NOMINAL_JANGGAL','DOKUMEN_DIRAGUKAN','DUPLIKASI_LAPANGAN','LAINNYA')),
  uraian                text NOT NULL CHECK (length(trim(uraian)) >= 10),
  status                text NOT NULL DEFAULT 'TERCATAT' CHECK (status IN ('TERCATAT','DITINDAKLANJUTI','SELESAI')),
  catatan_tindak_lanjut text,
  dicatat_oleh          uuid NOT NULL REFERENCES app_user(id),
  ditindak_oleh         uuid REFERENCES app_user(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_catatan_pengawas_status ON catatan_pengawas(status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_catatan_pengawas_pengajuan ON catatan_pengawas(pengajuan_id);

CREATE OR REPLACE FUNCTION fn_catatan_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role();
BEGIN
  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF r NOT IN ('KEC_KASI', 'KEMOS_VERIFIKATOR', 'KEMOS_APPROVER', 'KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: hanya pengawas berwenang yang dapat mencatat/menindaklanjuti laporan' USING ERRCODE='P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CATATAN_IMMUTABLE: catatan pengawas tidak dapat dihapus langsung' USING ERRCODE='P0001';
  ELSIF TG_OP = 'INSERT' THEN
    IF NEW.dicatat_oleh <> a THEN
      RAISE EXCEPTION 'ACTOR_MISMATCH: dicatat_oleh harus pengguna aktif' USING ERRCODE='P0001';
    END IF;
    NEW.status := 'TERCATAT';
    NEW.ditindak_oleh := NULL;
    NEW.updated_at := now();
  ELSE
    IF NEW.pengajuan_id IS DISTINCT FROM OLD.pengajuan_id
       OR NEW.kategori IS DISTINCT FROM OLD.kategori
       OR NEW.uraian IS DISTINCT FROM OLD.uraian
       OR NEW.dicatat_oleh IS DISTINCT FROM OLD.dicatat_oleh THEN
      RAISE EXCEPTION 'CATATAN_IMMUTABLE: isi laporan awal pengawas tidak dapat diubah' USING ERRCODE='P0001';
    END IF;
    NEW.ditindak_oleh := a;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_catatan_00_ctx ON catatan_pengawas;
CREATE TRIGGER trg_catatan_00_ctx BEFORE INSERT OR UPDATE ON catatan_pengawas
  FOR EACH ROW EXECUTE FUNCTION fn_require_audit_context();

DROP TRIGGER IF EXISTS trg_catatan_10_guard ON catatan_pengawas;
CREATE TRIGGER trg_catatan_10_guard BEFORE INSERT OR UPDATE OR DELETE ON catatan_pengawas
  FOR EACH ROW EXECUTE FUNCTION fn_catatan_guard();

DROP TRIGGER IF EXISTS trg_catatan_zz_audit ON catatan_pengawas;
CREATE TRIGGER trg_catatan_zz_audit AFTER INSERT OR UPDATE OR DELETE ON catatan_pengawas
  FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

ALTER TABLE catatan_pengawas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catatan_select ON catatan_pengawas;
CREATE POLICY catatan_select ON catatan_pengawas FOR SELECT TO jb_app USING (
  fn_actor_role() IN ('KEMOS_VERIFIKATOR','KEMOS_APPROVER','KOMDIGI_ADMIN')
  OR (fn_actor_role() = 'KEC_KASI' AND (pengajuan_id IS NULL OR pengajuan_id IN (SELECT id FROM pengajuan)))
);
DROP POLICY IF EXISTS catatan_insert ON catatan_pengawas;
CREATE POLICY catatan_insert ON catatan_pengawas FOR INSERT TO jb_app
  WITH CHECK (fn_actor_role() IN ('KEC_KASI','KEMOS_VERIFIKATOR','KEMOS_APPROVER','KOMDIGI_ADMIN'));
DROP POLICY IF EXISTS catatan_update ON catatan_pengawas;
CREATE POLICY catatan_update ON catatan_pengawas FOR UPDATE TO jb_app
  USING (fn_actor_role() IN ('KEC_KASI','KEMOS_VERIFIKATOR','KEMOS_APPROVER','KOMDIGI_ADMIN'))
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON catatan_pengawas TO jb_app;

-- ---------- 3. Perbarui Dokumen Bukti Penerimaan Warga (BUKTI_TERIMA) ----------
DO $$
DECLARE cname text;
BEGIN
  SELECT conname INTO cname
    FROM pg_constraint
   WHERE conrelid = 'pengajuan_dokumen'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%jenis_dokumen%';
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE pengajuan_dokumen DROP CONSTRAINT %I', cname);
  END IF;
END $$;

ALTER TABLE pengajuan_dokumen
  ADD COLUMN IF NOT EXISTS catatan text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'pengajuan_dokumen'::regclass AND conname = 'pengajuan_dokumen_jenis_dokumen_check'
  ) THEN
    ALTER TABLE pengajuan_dokumen
      ADD CONSTRAINT pengajuan_dokumen_jenis_dokumen_check
      CHECK (jenis_dokumen IN ('KK','SLIP','SUKET','KTP','BUKTI_TERIMA','LAINNYA'));
  END IF;
END $$;

-- ---------- 4. Guard Fleksibel untuk Admin God Mode & Konfirmasi Bukti Warga ----------
DROP POLICY IF EXISTS pengajuan_update ON pengajuan;
CREATE POLICY pengajuan_update ON pengajuan FOR UPDATE TO jb_app USING (
  CASE fn_actor_role()
    WHEN 'MASYARAKAT'        THEN warga_id IN (SELECT fn_actor_warga_ids())
    WHEN 'KEC_OPERATOR'      THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEC_KASI'          THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEMOS_VERIFIKATOR' THEN true
    WHEN 'KEMOS_APPROVER'    THEN true
    WHEN 'KEMOS_BENDAHARA'   THEN true
    WHEN 'KOMDIGI_ADMIN'     THEN true
    ELSE false END) WITH CHECK (true);

CREATE OR REPLACE FUNCTION fn_warga_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role();
BEGIN
  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF r = 'MASYARAKAT' THEN
      IF NEW.user_id IS DISTINCT FROM a THEN RAISE EXCEPTION 'ACTOR_MISMATCH: warga hanya boleh mendaftarkan dirinya' USING ERRCODE='P0001'; END IF;
    ELSIF r = 'KEC_OPERATOR' THEN
      PERFORM 1 FROM kelurahan WHERE id = NEW.kelurahan_id AND kecamatan_id = fn_actor_kec();
      IF NOT FOUND THEN RAISE EXCEPTION 'LINTAS_KECAMATAN: kelurahan di luar kecamatan operator' USING ERRCODE='P0001'; END IF;
    ELSE
      RAISE EXCEPTION 'ROLE_FORBIDDEN: % tidak boleh menambah warga', r USING ERRCODE='P0001';
    END IF;
  ELSE
    IF NEW.nik_hmac <> OLD.nik_hmac OR NEW.nik_enc <> OLD.nik_enc THEN
      RAISE EXCEPTION 'NIK_IMMUTABLE: NIK tidak boleh diubah' USING ERRCODE='P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_dokumen_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); p pengajuan;
BEGIN
  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'DOKUMEN_IMMUTABLE: dokumen pendukung bersifat append-only' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.uploaded_by <> a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: uploaded_by harus pengguna aktif' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO p FROM pengajuan WHERE id = NEW.pengajuan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PENGAJUAN_TIDAK_ADA' USING ERRCODE = 'P0001';
  END IF;
  IF r = 'MASYARAKAT' THEN
    IF NOT EXISTS (SELECT 1 FROM warga WHERE id = p.warga_id AND user_id = a) THEN
      RAISE EXCEPTION 'FORBIDDEN: warga hanya dapat mengunggah dokumen miliknya' USING ERRCODE = 'P0001';
    END IF;
  ELSIF r IN ('KEC_OPERATOR','KEC_KASI') THEN
    IF NOT fn_kel_in_actor_kec(p.kelurahan_id) THEN
      RAISE EXCEPTION 'LINTAS_KECAMATAN: dokumen di luar wilayah kecamatan petugas' USING ERRCODE = 'P0001';
    END IF;
  ELSIF r NOT IN ('KOMDIGI_ADMIN','KEMOS_VERIFIKATOR') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: peran tidak berwenang mengunggah dokumen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_verifikasi_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF fn_actor_role() = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'VERIFIKASI_IMMUTABLE: catatan verifikasi tidak boleh diubah atau dihapus' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.verifikasi_sync', true) <> '1' AND NEW.verified_by <> fn_actor() THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: verified_by harus pengguna aktif' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_batch_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role();
BEGIN
  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_by <> a OR r <> 'KEC_OPERATOR' OR NEW.kecamatan_id IS DISTINCT FROM fn_actor_kec() THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: batch dibuat KEC_OPERATOR untuk kecamatannya' USING ERRCODE='P0001'; END IF;
  ELSE
    IF OLD.status = 'SUBMITTED' THEN RAISE EXCEPTION 'BATCH_IMMUTABLE: batch sudah disubmit' USING ERRCODE='P0001'; END IF;
    IF NEW.status = 'SUBMITTED' THEN
      IF NEW.submitted_by IS DISTINCT FROM a OR r <> 'KEC_KASI' OR NEW.kecamatan_id IS DISTINCT FROM fn_actor_kec() THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: batch disubmit KEC_KASI kecamatan terkait' USING ERRCODE='P0001'; END IF;
      NEW.submitted_at := now();
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_penyaluran_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); p pengajuan;
BEGIN
  IF fn_actor_role() = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF current_setting('app.penyaluran_receive', true) = NEW.pengajuan_id::text
       AND OLD.received_at IS NULL AND NEW.received_at IS NOT NULL
       AND NEW.id = OLD.id AND NEW.pengajuan_id = OLD.pengajuan_id
       AND NEW.idempotency_key = OLD.idempotency_key AND NEW.nilai = OLD.nilai
       AND NEW.metode = OLD.metode AND NEW.no_sp2d = OLD.no_sp2d
       AND NEW.tanggal_sp2d = OLD.tanggal_sp2d AND NEW.executed_by = OLD.executed_by
       AND NEW.created_at = OLD.created_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'PENYALURAN_IMMUTABLE: catatan penyaluran tidak dapat diubah/dihapus' USING ERRCODE='P0001';
  ELSIF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'PENYALURAN_IMMUTABLE: catatan penyaluran tidak dapat diubah/dihapus' USING ERRCODE='P0001';
  END IF;
  IF fn_actor_role() <> 'KEMOS_BENDAHARA' OR NEW.executed_by <> a THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: penyaluran oleh KEMOS_BENDAHARA' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO p FROM pengajuan WHERE id = NEW.pengajuan_id FOR UPDATE;
  IF NOT FOUND OR p.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: pengajuan harus APPROVED untuk disalurkan' USING ERRCODE='P0001';
  END IF;
  IF a IN (p.created_by, p.verified_kec_by, p.verified_by, p.approved_by, p.co_approved_by) THEN
    RAISE EXCEPTION 'SOD_VIOLATION: bendahara tidak boleh menyalurkan pengajuan yang pernah diprosesnya' USING ERRCODE='P0001';
  END IF;
  IF NEW.nilai <> p.nilai_disetujui THEN
    RAISE EXCEPTION 'NILAI_TIDAK_SESUAI: nilai harus = nilai_disetujui' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_reversal_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); p pengajuan; rid text;
BEGIN
  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.requested_by <> a OR r NOT IN ('KEMOS_APPROVER', 'KOMDIGI_ADMIN', 'KEC_KASI') THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: pengaju reversal tidak sah' USING ERRCODE='P0001';
    END IF;
    IF NEW.status <> 'PENDING' OR NEW.approved_by IS NOT NULL OR NEW.co_approved_by IS NOT NULL OR NEW.applied_at IS NOT NULL THEN
      RAISE EXCEPTION 'REVERSAL_INVALID: reversal baru harus PENDING' USING ERRCODE='P0001';
    END IF;
    SELECT * INTO p FROM pengajuan WHERE id = NEW.pengajuan_id;
    IF NOT FOUND OR p.status NOT IN ('APPROVED', 'DISBURSED', 'RECEIVED') THEN
      RAISE EXCEPTION 'REVERSAL_INVALID: hanya untuk pengajuan APPROVED/DISBURSED/RECEIVED' USING ERRCODE='P0001';
    END IF;
    IF r = 'KEC_KASI' AND NOT fn_kel_in_actor_kec(p.kelurahan_id) THEN
      RAISE EXCEPTION 'LINTAS_KECAMATAN: Kasi hanya boleh mengajukan reversal di kecamatannya' USING ERRCODE='P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: reversal tidak boleh dihapus' USING ERRCODE='P0001';
  END IF;

  IF NEW.pengajuan_id <> OLD.pengajuan_id OR NEW.jenis <> OLD.jenis OR NEW.nilai_baru IS DISTINCT FROM OLD.nilai_baru
     OR NEW.alasan <> OLD.alasan OR NEW.requested_by <> OLD.requested_by THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: isi permintaan tidak boleh diubah' USING ERRCODE='P0001';
  END IF;
  IF OLD.approved_by IS NOT NULL AND NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: approver pertama tidak boleh diubah' USING ERRCODE='P0001';
  END IF;
  IF OLD.co_approved_by IS NOT NULL AND NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: co-approver tidak boleh diubah' USING ERRCODE='P0001';
  END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND NEW.approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: approved_by' USING ERRCODE='P0001';
  END IF;
  IF NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by AND NEW.co_approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: co_approved_by' USING ERRCODE='P0001';
  END IF;
  IF OLD.applied_at IS NOT NULL OR OLD.status = 'REJECTED' THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: reversal sudah final' USING ERRCODE='P0001';
  END IF;

  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (('PENDING', 'APPROVED_1'), ('APPROVED_1', 'APPROVED'), ('PENDING', 'REJECTED'), ('APPROVED_1', 'REJECTED')) THEN
      RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: reversal % -> %', OLD.status, NEW.status USING ERRCODE='P0001';
    END IF;
    IF r NOT IN ('KEMOS_APPROVER', 'KOMDIGI_ADMIN') OR a = OLD.requested_by THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: pemutus reversal harus KEMOS_APPROVER/KOMDIGI_ADMIN dan bukan pengaju' USING ERRCODE='P0001';
    END IF;
    IF NEW.status = 'APPROVED_1' AND NEW.approved_by IS NULL THEN
      RAISE EXCEPTION 'REVERSAL_INVALID: approved_by wajib diisi pada tahap APPROVED_1' USING ERRCODE='P0001';
    END IF;
    IF NEW.status = 'APPROVED' AND (OLD.approved_by IS NULL OR NEW.co_approved_by IS NULL) THEN
      RAISE EXCEPTION 'REVERSAL_INVALID: co_approved_by wajib diisi pada tahap APPROVED' USING ERRCODE='P0001';
    END IF;
    IF NEW.status = 'REJECTED' THEN
      NEW.rejected_by := a;
    END IF;
  END IF;

  IF NEW.applied_at IS DISTINCT FROM OLD.applied_at THEN
    rid := current_setting('app.reversal_id', true);
    IF NEW.status <> 'APPROVED' OR rid IS DISTINCT FROM NEW.id::text THEN
      RAISE EXCEPTION 'REVERSAL_APPLY_FORBIDDEN: hanya lewat fn_apply_reversal' USING ERRCODE='P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_pengajuan_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); w record; ex record;
BEGIN
  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN NEW;
  END IF;
  IF NEW.status <> 'SUBMITTED' THEN RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: pengajuan baru harus SUBMITTED' USING ERRCODE='P0001'; END IF;
  IF NEW.created_by <> a THEN RAISE EXCEPTION 'ACTOR_MISMATCH: created_by harus pengguna aktif' USING ERRCODE='P0001'; END IF;
  IF r NOT IN ('MASYARAKAT','KEC_OPERATOR') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: % tidak boleh membuat pengajuan', r USING ERRCODE='P0001';
  END IF;
  SELECT * INTO w FROM warga WHERE id = NEW.warga_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'WARGA_TIDAK_ADA' USING ERRCODE='P0001'; END IF;
  IF r = 'MASYARAKAT' AND w.user_id IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: warga hanya boleh mengajukan untuk dirinya' USING ERRCODE='P0001';
  END IF;
  IF NEW.kelurahan_id <> w.kelurahan_id THEN
    RAISE EXCEPTION 'KELURAHAN_MISMATCH: kelurahan harus sama dengan domisili warga' USING ERRCODE='P0001';
  END IF;
  PERFORM 1 FROM pengajuan WHERE warga_id = NEW.warga_id AND program_id = NEW.program_id
     AND status NOT IN ('REJECTED','CANCELLED');
  IF FOUND THEN RAISE EXCEPTION 'DUPLIKAT_NIK: warga sudah punya pengajuan aktif pada program yang sama' USING ERRCODE='P0001'; END IF;
  FOR ex IN SELECT p.id FROM pengajuan p
      JOIN program_exclusion e ON (e.program_a = LEAST(p.program_id, NEW.program_id) AND e.program_b = GREATEST(p.program_id, NEW.program_id))
      WHERE p.warga_id = NEW.warga_id AND p.status NOT IN ('REJECTED','CANCELLED') AND p.program_id <> NEW.program_id LOOP
    RAISE EXCEPTION 'PROGRAM_EKSKLUSIF: kombinasi program ini dilarang oleh matriks eksklusi' USING ERRCODE='P0001';
  END LOOP;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_pengajuan_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  r role_code := fn_actor_role();
  thr numeric := fn_threshold();
  locked boolean;
  via_rev boolean := false;
  ok_trans boolean := false;
  b batch_rekap;
BEGIN
  NEW.updated_at := now();

  IF r = 'KOMDIGI_ADMIN' AND current_setting('app.admin_god_mode', true) = '1' THEN
    RETURN NEW;
  END IF;

  IF OLD.status IN ('REJECTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: status terminal' USING ERRCODE='P0001';
  END IF;

  locked := OLD.status IN ('APPROVED', 'DISBURSED', 'RECEIVED');

  IF NEW.verified_kec_by IS DISTINCT FROM OLD.verified_kec_by AND NEW.verified_kec_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: verified_kec_by' USING ERRCODE='P0001';
  END IF;
  IF NEW.verified_by IS DISTINCT FROM OLD.verified_by AND NEW.verified_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: verified_by' USING ERRCODE='P0001';
  END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND NEW.approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: approved_by' USING ERRCODE='P0001';
  END IF;
  IF NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by AND NEW.co_approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: co_approved_by' USING ERRCODE='P0001';
  END IF;

  IF locked AND (
       NEW.nilai_disetujui IS DISTINCT FROM OLD.nilai_disetujui OR NEW.nilai_diajukan <> OLD.nilai_diajukan
    OR NEW.alasan <> OLD.alasan OR NEW.warga_id <> OLD.warga_id OR NEW.program_id <> OLD.program_id
    OR NEW.kelurahan_id <> OLD.kelurahan_id OR NEW.no_pengajuan <> OLD.no_pengajuan OR NEW.created_by <> OLD.created_by
    OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
    OR NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
    OR NEW.verified_kec_by IS DISTINCT FROM OLD.verified_kec_by OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
    OR NEW.status = 'CANCELLED') THEN
    IF NOT fn_reversal_ok(OLD, NEW) THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: pengajuan % tidak dapat diubah; gunakan reversal 2-approver', OLD.status USING ERRCODE='P0001';
    END IF;
    via_rev := true;
  END IF;

  IF NOT via_rev AND (
       NEW.no_pengajuan <> OLD.no_pengajuan
    OR NEW.warga_id <> OLD.warga_id
    OR NEW.program_id <> OLD.program_id
    OR NEW.kelurahan_id <> OLD.kelurahan_id
    OR NEW.nilai_diajukan <> OLD.nilai_diajukan
    OR NEW.alasan <> OLD.alasan
    OR NEW.created_by <> OLD.created_by) THEN
    RAISE EXCEPTION 'PENGAJUAN_CORE_IMMUTABLE: data inti pengajuan tidak dapat diubah' USING ERRCODE='P0001';
  END IF;

  IF NEW.status <> OLD.status AND NOT via_rev THEN
    ok_trans := (OLD.status, NEW.status) IN (
      ('SUBMITTED', 'VERIFIED_KEC'), ('SUBMITTED', 'REJECTED'),
      ('VERIFIED_KEC', 'IN_BATCH'), ('VERIFIED_KEC', 'REJECTED'),
      ('IN_BATCH', 'BATCH_SUBMITTED'),
      ('BATCH_SUBMITTED', 'VERIFIED'), ('BATCH_SUBMITTED', 'REJECTED'),
      ('VERIFIED', 'APPROVED'), ('VERIFIED', 'REJECTED'),
      ('APPROVED', 'DISBURSED'), ('DISBURSED', 'RECEIVED')
    );
    IF NOT ok_trans THEN
      RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: % -> % tidak diizinkan', OLD.status, NEW.status USING ERRCODE='P0001';
    END IF;

    IF NEW.status = 'VERIFIED_KEC' THEN
      IF r <> 'KEC_OPERATOR' OR NEW.verified_kec_by IS NULL OR fn_role_of(NEW.verified_kec_by) <> 'KEC_OPERATOR' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: verifikasi kecamatan oleh KEC_OPERATOR' USING ERRCODE='P0001';
      END IF;
      IF NOT fn_kel_in_actor_kec(OLD.kelurahan_id) THEN
        RAISE EXCEPTION 'LINTAS_KECAMATAN: pengajuan bukan dari kecamatan operator' USING ERRCODE='P0001';
      END IF;
      IF NEW.nilai_disetujui IS NOT NULL THEN
        RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: nilai_disetujui belum boleh diisi di tahap kecamatan' USING ERRCODE='P0001';
      END IF;

    ELSIF NEW.status = 'IN_BATCH' THEN
      IF r <> 'KEC_OPERATOR' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: penyusunan rekap oleh KEC_OPERATOR' USING ERRCODE='P0001';
      END IF;
      IF OLD.batch_id IS NOT NULL OR NEW.batch_id IS NULL THEN
        RAISE EXCEPTION 'BATCH_INVALID: batch_id wajib valid' USING ERRCODE='P0001';
      END IF;
      SELECT * INTO b FROM batch_rekap WHERE id = NEW.batch_id;
      IF NOT FOUND OR b.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'BATCH_INVALID: batch harus DRAFT' USING ERRCODE='P0001';
      END IF;
      PERFORM 1 FROM kelurahan WHERE id = NEW.kelurahan_id AND kecamatan_id = b.kecamatan_id;
      IF NOT FOUND OR NOT fn_kel_in_actor_kec(OLD.kelurahan_id) THEN
        RAISE EXCEPTION 'LINTAS_KECAMATAN: pengajuan bukan dari kecamatan batch' USING ERRCODE='P0001';
      END IF;

    ELSIF NEW.status = 'BATCH_SUBMITTED' THEN
      IF r <> 'KEC_KASI' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: pengiriman batch ke Kemensos hanya oleh KEC_KASI' USING ERRCODE='P0001';
      END IF;
      IF NOT fn_kel_in_actor_kec(OLD.kelurahan_id) THEN
        RAISE EXCEPTION 'LINTAS_KECAMATAN: batch di luar kecamatan Kasi' USING ERRCODE='P0001';
      END IF;
      IF OLD.batch_id IS NULL OR NEW.batch_id IS DISTINCT FROM OLD.batch_id THEN
        RAISE EXCEPTION 'BATCH_INVALID: pengajuan belum masuk rekap valid' USING ERRCODE='P0001';
      END IF;
      SELECT * INTO b FROM batch_rekap WHERE id = OLD.batch_id;
      IF NOT FOUND OR b.status <> 'SUBMITTED' OR b.submitted_by IS DISTINCT FROM a THEN
        RAISE EXCEPTION 'BATCH_INVALID: batch harus dikirim Kasi lewat submitBatch' USING ERRCODE='P0001';
      END IF;

    ELSIF NEW.status = 'VERIFIED' THEN
      IF r <> 'KEMOS_VERIFIKATOR' OR NEW.verified_by IS NULL OR fn_role_of(NEW.verified_by) <> 'KEMOS_VERIFIKATOR' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: verifikasi Kemensos oleh KEMOS_VERIFIKATOR' USING ERRCODE='P0001';
      END IF;
      IF NEW.nilai_disetujui IS NULL THEN
        RAISE EXCEPTION 'NILAI_WAJIB: nilai_disetujui harus ditetapkan' USING ERRCODE='P0001';
      END IF;
      IF NEW.nilai_disetujui > NEW.nilai_diajukan THEN
        RAISE EXCEPTION 'NILAI_MELEBIHI_PENGAJUAN' USING ERRCODE='P0001';
      END IF;

    ELSIF NEW.status = 'APPROVED' THEN
      IF r <> 'KEMOS_APPROVER' OR NEW.approved_by IS NULL OR fn_role_of(NEW.approved_by) <> 'KEMOS_APPROVER' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: approval oleh KEMOS_APPROVER' USING ERRCODE='P0001';
      END IF;
      IF OLD.approved_by IS NOT NULL AND NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
        RAISE EXCEPTION 'APPROVED_BY_IMMUTABLE: approver pertama tidak boleh diubah' USING ERRCODE='P0001';
      END IF;
      IF NEW.nilai_disetujui > thr THEN
        IF NEW.co_approved_by IS NULL THEN
          RAISE EXCEPTION '4EYES_REQUIRED: nilai di atas % wajib co-approver', thr USING ERRCODE='P0001';
        END IF;
        IF NEW.co_approved_by = NEW.approved_by THEN
          RAISE EXCEPTION '4EYES_VIOLATION: co-approver harus orang berbeda' USING ERRCODE='P0001';
        END IF;
        IF fn_role_of(NEW.co_approved_by) <> 'KEMOS_APPROVER' THEN
          RAISE EXCEPTION 'ROLE_FORBIDDEN: co-approver harus KEMOS_APPROVER' USING ERRCODE='P0001';
        END IF;
      END IF;

    ELSIF NEW.status = 'DISBURSED' THEN
      IF nullif(current_setting('app.via_penyaluran', true), '') IS DISTINCT FROM NEW.id::text
         OR NOT EXISTS (SELECT 1 FROM penyaluran WHERE pengajuan_id = NEW.id) THEN
        RAISE EXCEPTION 'PENYALURAN_WAJIB: status DISBURSED hanya boleh melalui pencatatan penyaluran SP2D' USING ERRCODE='P0001';
      END IF;

    ELSIF NEW.status = 'RECEIVED' THEN
      IF r = 'MASYARAKAT' THEN
        IF NOT EXISTS (SELECT 1 FROM warga WHERE id = OLD.warga_id AND user_id = a) THEN
          RAISE EXCEPTION 'FORBIDDEN: warga hanya dapat mengonfirmasi pengajuan miliknya' USING ERRCODE='P0001';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pengajuan_dokumen WHERE pengajuan_id = OLD.id AND jenis_dokumen = 'BUKTI_TERIMA') THEN
          RAISE EXCEPTION 'BUKTI_TERIMA_WAJIB: unggah bukti penerimaan yang valid terlebih dahulu sebelum konfirmasi terima' USING ERRCODE='P0001';
        END IF;
      ELSIF r IN ('KEC_OPERATOR', 'KEC_KASI') THEN
        IF NOT fn_kel_in_actor_kec(OLD.kelurahan_id) THEN
          RAISE EXCEPTION 'LINTAS_KECAMATAN: pengajuan berada di luar wilayah kecamatan Anda' USING ERRCODE='P0001';
        END IF;
      ELSE
        RAISE EXCEPTION 'ROLE_FORBIDDEN: konfirmasi penerimaan oleh warga penerima atau petugas kecamatan' USING ERRCODE='P0001';
      END IF;

    ELSIF NEW.status = 'REJECTED' THEN
      IF coalesce(length(NEW.catatan_tolak), 0) < 5 THEN
        RAISE EXCEPTION 'ALASAN_TOLAK_WAJIB' USING ERRCODE='P0001';
      END IF;
      IF OLD.status IN ('SUBMITTED', 'VERIFIED_KEC') THEN
        IF r NOT IN ('KEC_OPERATOR', 'KEC_KASI') THEN
          RAISE EXCEPTION 'ROLE_FORBIDDEN: penolakan tahap kecamatan oleh petugas kecamatan' USING ERRCODE='P0001';
        END IF;
        IF NOT fn_kel_in_actor_kec(OLD.kelurahan_id) THEN
          RAISE EXCEPTION 'LINTAS_KECAMATAN: pengajuan di luar wilayah kecamatan Anda' USING ERRCODE='P0001';
        END IF;
      END IF;
      IF OLD.status IN ('BATCH_SUBMITTED', 'VERIFIED') AND r NOT IN ('KEMOS_VERIFIKATOR', 'KEMOS_APPROVER') THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: penolakan tahap Kemensos oleh verifikator/approver' USING ERRCODE='P0001';
      END IF;
    END IF;
  END IF;

  IF NOT via_rev THEN
    IF OLD.verified_kec_by IS NOT NULL AND NEW.verified_kec_by IS DISTINCT FROM OLD.verified_kec_by THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: verified_kec_by tidak boleh diubah' USING ERRCODE='P0001';
    END IF;
    IF OLD.verified_by IS NOT NULL AND NEW.verified_by IS DISTINCT FROM OLD.verified_by THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: verified_by tidak boleh diubah' USING ERRCODE='P0001';
    END IF;
    IF OLD.batch_id IS NOT NULL AND NEW.batch_id IS DISTINCT FROM OLD.batch_id THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: batch_id tidak boleh diubah' USING ERRCODE='P0001';
    END IF;
    IF OLD.approved_by IS NOT NULL AND NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
      RAISE EXCEPTION 'APPROVED_BY_IMMUTABLE: approver pertama tidak boleh diubah' USING ERRCODE='P0001';
    END IF;
    IF OLD.co_approved_by IS NOT NULL AND NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: co_approved_by tidak boleh diubah' USING ERRCODE='P0001';
    END IF;
    IF OLD.status NOT IN ('SUBMITTED', 'VERIFIED_KEC', 'IN_BATCH', 'BATCH_SUBMITTED')
       AND NEW.nilai_disetujui IS DISTINCT FROM OLD.nilai_disetujui THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: nilai_disetujui tidak dapat diubah setelah verifikasi' USING ERRCODE='P0001';
    END IF;

    IF NEW.status = OLD.status THEN
      IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND r <> 'KEMOS_APPROVER' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: approval oleh KEMOS_APPROVER' USING ERRCODE='P0001';
      END IF;
      IF NOT (
        OLD.status = 'VERIFIED' AND OLD.approved_by IS NULL AND NEW.approved_by = a
        AND r = 'KEMOS_APPROVER' AND NEW.co_approved_by IS NULL
        AND OLD.nilai_disetujui > thr
        AND NEW.catatan_tolak IS NOT DISTINCT FROM OLD.catatan_tolak
      ) THEN
        RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: perubahan tanpa transisi status tidak diizinkan' USING ERRCODE='P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- ---------- 5. Pendaftaran Akun Warga Mandiri (Sign Up Masyarakat) ----------
CREATE OR REPLACE FUNCTION api_warga_register(
  p_username text,
  p_password_hash text,
  p_nama text,
  p_nik_enc text,
  p_nik_hmac text,
  p_nik_last4 char(4),
  p_kelurahan_id integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid; v_user text := lower(trim(p_username));
BEGIN
  IF v_user !~ '^[a-z0-9_]{4,32}$' THEN
    RAISE EXCEPTION 'USERNAME_INVALID: username wajib 4-32 karakter huruf kecil, angka, atau garis bawah' USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM app_user WHERE username = v_user) THEN
    RAISE EXCEPTION 'USERNAME_TAKEN: username sudah terdaftar, pilih username lain' USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM warga WHERE nik_hmac = p_nik_hmac) THEN
    RAISE EXCEPTION 'DUPLIKAT_NIK: NIK sudah terdaftar dalam sistem, silakan masuk menggunakan akun Anda' USING ERRCODE='P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM kelurahan WHERE id = p_kelurahan_id) THEN
    RAISE EXCEPTION 'KELURAHAN_INVALID: kelurahan tidak ditemukan' USING ERRCODE='P0001';
  END IF;

  INSERT INTO app_user(username, password_hash, nama, role, kecamatan_id, aktif)
  VALUES (v_user, p_password_hash, trim(p_nama), 'MASYARAKAT', NULL, true)
  RETURNING id INTO v_uid;

  PERFORM set_config('app.user_id', v_uid::text, true);
  INSERT INTO warga(user_id, nik_enc, nik_hmac, nik_last4, nama, kelurahan_id)
  VALUES (v_uid, p_nik_enc, p_nik_hmac, p_nik_last4, trim(p_nama), p_kelurahan_id);
  PERFORM set_config('app.user_id', '', true);

  PERFORM fn_write_audit_internal(
    v_uid,
    'app_user',
    v_uid::text,
    'WARGA_REGISTER',
    NULL,
    jsonb_build_object('username', v_user, 'kelurahan_id', p_kelurahan_id)
  );
  RETURN v_uid;
END $$;

-- ---------- 6. Admin God Mode RPCs (Khusus KOMDIGI_ADMIN) ----------
CREATE OR REPLACE FUNCTION api_admin_list_users()
RETURNS TABLE(
  id uuid, username text, nama text, role role_code, kecamatan_id smallint,
  kecamatan_nama text, aktif boolean, created_at timestamptz,
  warga_id uuid, nik_enc text, nik_last4 char(4), kelurahan_id integer, kelurahan_nama text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM fn_actor();
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat mengakses God Mode' USING ERRCODE='P0001';
  END IF;
  RETURN QUERY
  SELECT u.id, u.username, u.nama, u.role, u.kecamatan_id, kc.nama AS kecamatan_nama,
         u.aktif, u.created_at, w.id AS warga_id, w.nik_enc, w.nik_last4,
         w.kelurahan_id, k.nama AS kelurahan_nama
    FROM app_user u
    LEFT JOIN kecamatan kc ON kc.id = u.kecamatan_id
    LEFT JOIN warga w ON w.user_id = u.id
    LEFT JOIN kelurahan k ON k.id = w.kelurahan_id
   WHERE u.role <> 'SYSTEM'
   ORDER BY u.created_at DESC;
END $$;

CREATE OR REPLACE FUNCTION api_admin_create_user(
  p_username text,
  p_password_hash text,
  p_nama text,
  p_role role_code,
  p_kecamatan_id smallint,
  p_nik_enc text,
  p_nik_hmac text,
  p_nik_last4 char(4),
  p_kelurahan_id integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  v_uid uuid;
  v_user text := lower(trim(p_username));
  v_kec smallint := p_kecamatan_id;
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat membuat akun via God Mode' USING ERRCODE='P0001';
  END IF;
  IF p_role = 'SYSTEM' THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: tidak dapat membuat akun SYSTEM' USING ERRCODE='P0001';
  END IF;
  IF v_user !~ '^[a-z0-9_]{3,40}$' THEN
    RAISE EXCEPTION 'USERNAME_INVALID: username wajib 3-40 karakter huruf kecil/angka/underscore' USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM app_user WHERE username = v_user) THEN
    RAISE EXCEPTION 'USERNAME_TAKEN: username sudah terdaftar' USING ERRCODE='P0001';
  END IF;

  IF p_role NOT IN ('KEC_OPERATOR', 'KEC_KASI') THEN
    v_kec := NULL;
  ELSIF v_kec IS NULL THEN
    RAISE EXCEPTION 'KECAMATAN_WAJIB: operator/kasi wajib memiliki kecamatan' USING ERRCODE='P0001';
  END IF;

  INSERT INTO app_user(username, password_hash, nama, role, kecamatan_id, aktif)
  VALUES (v_user, p_password_hash, trim(p_nama), p_role, v_kec, true)
  RETURNING id INTO v_uid;

  IF p_role = 'MASYARAKAT' AND p_nik_hmac IS NOT NULL AND p_kelurahan_id IS NOT NULL THEN
    PERFORM set_config('app.admin_god_mode', '1', true);
    INSERT INTO warga(user_id, nik_enc, nik_hmac, nik_last4, nama, kelurahan_id)
    VALUES (v_uid, p_nik_enc, p_nik_hmac, p_nik_last4, trim(p_nama), p_kelurahan_id);
    PERFORM set_config('app.admin_god_mode', '', true);
  END IF;

  PERFORM fn_write_audit_internal(
    a,
    'app_user',
    v_uid::text,
    'ADMIN_CREATE_USER',
    NULL,
    jsonb_build_object('username', v_user, 'role', p_role, 'kecamatan_id', v_kec)
  );
  RETURN v_uid;
END $$;

CREATE OR REPLACE FUNCTION api_admin_update_user(
  p_user_id uuid,
  p_nama text,
  p_role role_code,
  p_kecamatan_id smallint,
  p_aktif boolean,
  p_new_password_hash text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  old_u app_user;
  v_kec smallint := p_kecamatan_id;
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat mengubah akun' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO old_u FROM app_user WHERE id = p_user_id AND role <> 'SYSTEM' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'USER_TIDAK_DITEMUKAN' USING ERRCODE='P0001';
  END IF;
  IF p_user_id = a AND (NOT p_aktif OR p_role <> 'KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'ADMIN_SELF_LOCKOUT: tidak dapat menonaktifkan/menurunkan peran akun admin sendiri' USING ERRCODE='P0001';
  END IF;
  IF p_role = 'SYSTEM' THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: peran SYSTEM tidak valid' USING ERRCODE='P0001';
  END IF;
  IF p_role NOT IN ('KEC_OPERATOR', 'KEC_KASI') THEN
    v_kec := NULL;
  ELSIF v_kec IS NULL THEN
    RAISE EXCEPTION 'KECAMATAN_WAJIB: operator/kasi wajib memiliki kecamatan' USING ERRCODE='P0001';
  END IF;

  UPDATE app_user
     SET nama = coalesce(nullif(trim(p_nama), ''), old_u.nama),
         role = p_role,
         kecamatan_id = v_kec,
         aktif = p_aktif,
         password_hash = coalesce(p_new_password_hash, old_u.password_hash)
   WHERE id = p_user_id;

  IF NOT p_aktif THEN
    DELETE FROM app_session WHERE user_id = p_user_id;
  END IF;

  PERFORM fn_write_audit_internal(
    a,
    'app_user',
    p_user_id::text,
    'ADMIN_UPDATE_USER',
    jsonb_build_object('role', old_u.role, 'aktif', old_u.aktif, 'kecamatan_id', old_u.kecamatan_id),
    jsonb_build_object('role', p_role, 'aktif', p_aktif, 'kecamatan_id', v_kec, 'pw_reset', p_new_password_hash IS NOT NULL)
  );
END $$;

CREATE OR REPLACE FUNCTION api_admin_create_pengajuan(
  p_warga_id uuid,
  p_program_id smallint,
  p_kelurahan_id integer,
  p_alasan text,
  p_nilai_diajukan numeric,
  p_status status_pengajuan,
  p_nilai_disetujui numeric,
  p_created_by uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; a uuid := fn_actor(); v_nilai numeric;
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat merancang pengajuan via God Mode' USING ERRCODE='P0001';
  END IF;
  PERFORM set_config('app.admin_god_mode', '1', true);
  INSERT INTO pengajuan(warga_id, program_id, kelurahan_id, alasan, nilai_diajukan, nilai_disetujui, status, created_by)
  VALUES (p_warga_id, p_program_id, p_kelurahan_id, p_alasan, p_nilai_diajukan, p_nilai_disetujui, p_status, coalesce(p_created_by, a))
  RETURNING id INTO v_id;

  IF p_status IN ('DISBURSED', 'RECEIVED') THEN
    v_nilai := coalesce(p_nilai_disetujui, p_nilai_diajukan);
    INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by, received_at)
    VALUES (
      v_id,
      'adm-' || v_id::text,
      v_nilai,
      'TRANSFER_BANK',
      'SP2D-ADM-' || upper(substr(replace(v_id::text, '-', ''), 1, 8)),
      coalesce(p_created_by, a),
      CASE WHEN p_status = 'RECEIVED' THEN clock_timestamp() ELSE NULL END
    )
    ON CONFLICT (pengajuan_id) DO NOTHING;
  END IF;
  PERFORM set_config('app.admin_god_mode', '', true);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION api_admin_manipulate_pengajuan(
  p_id uuid,
  p_status status_pengajuan,
  p_nilai_diajukan numeric,
  p_nilai_disetujui numeric,
  p_alasan text,
  p_catatan_tolak text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); v_nilai numeric;
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat memanipulasi pengajuan via God Mode' USING ERRCODE='P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pengajuan WHERE id = p_id) THEN
    RAISE EXCEPTION 'PENGAJUAN_TIDAK_DITEMUKAN' USING ERRCODE='P0001';
  END IF;

  PERFORM set_config('app.admin_god_mode', '1', true);
  UPDATE pengajuan
     SET status = p_status,
         nilai_diajukan = p_nilai_diajukan,
         nilai_disetujui = p_nilai_disetujui,
         alasan = p_alasan,
         catatan_tolak = nullif(trim(coalesce(p_catatan_tolak, '')), '')
   WHERE id = p_id;

  IF p_status IN ('DISBURSED', 'RECEIVED') THEN
    v_nilai := coalesce(p_nilai_disetujui, p_nilai_diajukan);
    IF NOT EXISTS (SELECT 1 FROM penyaluran WHERE pengajuan_id = p_id) THEN
      INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by, received_at)
      VALUES (
        p_id,
        'adm-' || p_id::text,
        v_nilai,
        'TRANSFER_BANK',
        'SP2D-ADM-' || upper(substr(replace(p_id::text, '-', ''), 1, 8)),
        a,
        CASE WHEN p_status = 'RECEIVED' THEN clock_timestamp() ELSE NULL END
      );
    ELSE
      UPDATE penyaluran
         SET nilai = v_nilai,
             received_at = CASE WHEN p_status = 'RECEIVED' THEN coalesce(received_at, clock_timestamp()) ELSE NULL END
       WHERE pengajuan_id = p_id;
    END IF;
  ELSIF p_status NOT IN ('CANCELLED') THEN
    DELETE FROM penyaluran WHERE pengajuan_id = p_id;
  END IF;
  PERFORM set_config('app.admin_god_mode', '', true);
END $$;

CREATE OR REPLACE FUNCTION api_admin_delete_pengajuan(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor();
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat menghapus pengajuan' USING ERRCODE='P0001';
  END IF;
  PERFORM set_config('app.admin_god_mode', '1', true);
  DELETE FROM catatan_pengawas WHERE pengajuan_id = p_id;
  DELETE FROM penyaluran WHERE pengajuan_id = p_id;
  DELETE FROM reversal WHERE pengajuan_id = p_id;
  DELETE FROM pengajuan_dokumen WHERE pengajuan_id = p_id;
  DELETE FROM verifikasi WHERE pengajuan_id = p_id;
  DELETE FROM batch_rekap_item WHERE pengajuan_id = p_id;
  DELETE FROM anomaly_alert WHERE pengajuan_id = p_id;
  DELETE FROM pengajuan WHERE id = p_id;
  PERFORM set_config('app.admin_god_mode', '', true);
  PERFORM fn_write_audit_internal(a, 'pengajuan', p_id::text, 'ADMIN_DELETE_PENGAJUAN', NULL, jsonb_build_object('deleted', true));
END $$;

CREATE OR REPLACE FUNCTION api_admin_delete_user(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); v_pid uuid;
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat menghapus akun' USING ERRCODE='P0001';
  END IF;
  IF p_user_id = a THEN
    RAISE EXCEPTION 'ADMIN_SELF_DELETE: tidak dapat menghapus akun admin yang sedang login' USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM app_user WHERE id = p_user_id AND role = 'SYSTEM') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: akun SYSTEM tidak dapat dihapus' USING ERRCODE='P0001';
  END IF;

  PERFORM set_config('app.admin_god_mode', '1', true);
  DELETE FROM app_session WHERE user_id = p_user_id;

  -- Bersihkan pengajuan yang terkait ke warga/pengguna ini agar penghapusan tuntas
  FOR v_pid IN
    SELECT DISTINCT p.id FROM pengajuan p
    LEFT JOIN warga w ON w.id = p.warga_id
     WHERE w.user_id = p_user_id OR p.created_by = p_user_id
  LOOP
    PERFORM api_admin_delete_pengajuan(v_pid);
  END LOOP;

  -- Lepaskan jejak aktor staff pada baris yang tersisa jika masih ada referensi
  UPDATE pengajuan SET verified_kec_by = NULL WHERE verified_kec_by = p_user_id;
  UPDATE pengajuan SET verified_by = NULL WHERE verified_by = p_user_id;
  UPDATE pengajuan SET approved_by = NULL WHERE approved_by = p_user_id;
  UPDATE pengajuan SET co_approved_by = NULL WHERE co_approved_by = p_user_id;
  UPDATE penyaluran SET executed_by = a WHERE executed_by = p_user_id;
  UPDATE verifikasi SET verified_by = a WHERE verified_by = p_user_id;
  UPDATE pengajuan_dokumen SET uploaded_by = a WHERE uploaded_by = p_user_id;
  UPDATE catatan_pengawas SET dicatat_oleh = a WHERE dicatat_oleh = p_user_id;
  UPDATE catatan_pengawas SET ditindak_oleh = NULL WHERE ditindak_oleh = p_user_id;
  UPDATE anomaly_alert SET closed_by = NULL WHERE closed_by = p_user_id;
  UPDATE reversal SET requested_by = a WHERE requested_by = p_user_id;
  UPDATE reversal SET approved_by = NULL WHERE approved_by = p_user_id;
  UPDATE reversal SET co_approved_by = NULL WHERE co_approved_by = p_user_id;
  UPDATE reversal SET rejected_by = NULL WHERE rejected_by = p_user_id;
  UPDATE config_change_request SET requested_by = a WHERE requested_by = p_user_id;
  UPDATE config_change_request SET decided_by = NULL WHERE decided_by = p_user_id;
  UPDATE batch_rekap SET submitted_by = NULL WHERE submitted_by = p_user_id;
  UPDATE batch_rekap SET approved_by = NULL WHERE approved_by = p_user_id;
  DELETE FROM batch_rekap WHERE created_by = p_user_id;
  DELETE FROM warga WHERE user_id = p_user_id;
  DELETE FROM app_user WHERE id = p_user_id;
  PERFORM set_config('app.admin_god_mode', '', true);

  PERFORM fn_write_audit_internal(a, 'app_user', p_user_id::text, 'ADMIN_DELETE_USER', NULL, jsonb_build_object('deleted', true));
END $$;

CREATE OR REPLACE FUNCTION api_admin_delete_all_data() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  n_pg int;
  n_wg int;
  n_usr int;
BEGIN
  IF fn_actor_role() <> 'KOMDIGI_ADMIN' THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya Admin yang dapat menjalankan Delete All Data' USING ERRCODE='P0001';
  END IF;
  PERFORM set_config('app.admin_god_mode', '1', true);

  SELECT count(*)::int INTO n_pg FROM pengajuan;
  SELECT count(*)::int INTO n_wg FROM warga;
  SELECT count(*)::int INTO n_usr FROM app_user WHERE role NOT IN ('KOMDIGI_ADMIN', 'SYSTEM');

  DELETE FROM catatan_pengawas;
  DELETE FROM pengajuan_dokumen;
  DELETE FROM verifikasi;
  DELETE FROM batch_rekap_item;
  DELETE FROM penyaluran;
  DELETE FROM reversal;
  DELETE FROM anomaly_alert;
  DELETE FROM pengajuan;
  DELETE FROM batch_rekap;
  DELETE FROM warga;
  DELETE FROM app_session WHERE user_id IN (SELECT id FROM app_user WHERE role NOT IN ('KOMDIGI_ADMIN', 'SYSTEM'));
  UPDATE config_change_request SET requested_by = a WHERE requested_by IN (SELECT id FROM app_user WHERE role NOT IN ('KOMDIGI_ADMIN', 'SYSTEM'));
  UPDATE config_change_request SET decided_by = NULL WHERE decided_by IN (SELECT id FROM app_user WHERE role NOT IN ('KOMDIGI_ADMIN', 'SYSTEM'));
  DELETE FROM app_user WHERE role NOT IN ('KOMDIGI_ADMIN', 'SYSTEM');

  PERFORM set_config('app.admin_god_mode', '', true);
  PERFORM fn_write_audit_internal(
    a,
    'pengajuan',
    a::text,
    'ADMIN_DELETE_ALL_DATA',
    NULL,
    jsonb_build_object('deleted_pengajuan', n_pg, 'deleted_warga', n_wg, 'deleted_users', n_usr)
  );
  RETURN jsonb_build_object('pengajuan', n_pg, 'warga', n_wg, 'users', n_usr);
END $$;

GRANT EXECUTE ON FUNCTION
  api_warga_register(text,text,text,text,text,char,integer),
  api_admin_list_users(),
  api_admin_create_user(text,text,text,role_code,smallint,text,text,char,integer),
  api_admin_update_user(uuid,text,role_code,smallint,boolean,text),
  api_admin_create_pengajuan(uuid,smallint,integer,text,numeric,status_pengajuan,numeric,uuid),
  api_admin_manipulate_pengajuan(uuid,status_pengajuan,numeric,numeric,text,text),
  api_admin_delete_pengajuan(uuid),
  api_admin_delete_user(uuid),
  api_admin_delete_all_data()
TO jb_app;
