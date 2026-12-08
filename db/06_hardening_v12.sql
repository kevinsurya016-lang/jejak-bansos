-- =============================================================================
-- 06_hardening_v12.sql — Hardening CTO v1.2 (dijalankan sebagai jb_owner)
-- Menutup temuan keamanan, anti-korupsi, tata kelola konfigurasi 4-mata,
-- audit autentikasi + MFA, rekonsiliasi statistik, dan deteksi anomali.
-- TIDAK mengubah 00_..05_; seluruh perubahan kompatibel dengan 36 uji abuse v1.1.
-- =============================================================================

-- ---------- 1. Kolom keamanan akun, MFA, sesi, dan reversal ----------
ALTER TABLE app_user
  ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_secret_enc text,
  ADD COLUMN IF NOT EXISTS mfa_recovery_hashes text[],
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NOT NULL DEFAULT now();

-- Aktor non-login untuk mencatat kegagalan login username tak dikenal ke audit_log.
INSERT INTO app_user(id, username, password_hash, nama, role, aktif)
VALUES ('00000000-0000-0000-0000-000000000001', 'system_auth', 'DISABLED', 'Sistem Autentikasi', 'SYSTEM', false)
ON CONFLICT (username) DO NOTHING;

ALTER TABLE app_session
  ADD COLUMN IF NOT EXISTS purpose session_purpose NOT NULL DEFAULT 'FULL',
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS user_agent text;

ALTER TABLE reversal
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES app_user(id),
  ADD COLUMN IF NOT EXISTS catatan_keputusan text;

-- Maksimal 1 reversal aktif (PENDING / APPROVED_1) per pengajuan.
CREATE UNIQUE INDEX IF NOT EXISTS ux_reversal_active_pengajuan
  ON reversal(pengajuan_id)
  WHERE status IN ('PENDING', 'APPROVED_1');

-- ---------- 2. Indeks performa ----------
CREATE INDEX IF NOT EXISTS ix_pengajuan_created ON pengajuan(created_at DESC);
CREATE INDEX IF NOT EXISTS ix_pengajuan_batch ON pengajuan(batch_id) WHERE batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit_log(at DESC);
CREATE INDEX IF NOT EXISTS ix_session_expires ON app_session(expires_at);
CREATE INDEX IF NOT EXISTS ix_anomaly_open ON anomaly_alert(status, created_at DESC);

-- ---------- 3. Helper internal audit log (TIDAK di-grant ke jb_app) ----------
CREATE OR REPLACE FUNCTION fn_write_audit_internal(
  p_user_id uuid,
  p_tabel text,
  p_rec text,
  p_aksi text,
  p_old jsonb,
  p_new jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_prev text;
  v_at timestamptz := clock_timestamp();
  v_uid uuid := coalesce(p_user_id, '00000000-0000-0000-0000-000000000001'::uuid);
BEGIN
  PERFORM pg_advisory_xact_lock(7770001);
  SELECT row_hash INTO v_prev FROM audit_log ORDER BY id DESC LIMIT 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  INSERT INTO audit_log(at, user_id, tabel, record_id, aksi, data_lama, data_baru, prev_hash, row_hash)
  VALUES (
    v_at, v_uid, p_tabel, p_rec, p_aksi, p_old, p_new, v_prev,
    fn_audit_hash(v_prev, v_at, v_uid, p_tabel, p_rec, p_aksi, p_old, p_new)
  );
END $$;

-- ---------- 4. Tata kelola perubahan konfigurasi 4-mata (threshold_4eyes) ----------
CREATE TABLE IF NOT EXISTS config_change_request (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_key   text NOT NULL REFERENCES system_config(key),
  old_value    text NOT NULL,
  new_value    text NOT NULL,
  alasan       text NOT NULL CHECK (length(alasan) >= 15),
  status       config_change_status NOT NULL DEFAULT 'PENDING',
  requested_by uuid NOT NULL REFERENCES app_user(id),
  decided_by   uuid REFERENCES app_user(id),
  decided_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_cfg_4eyes CHECK (decided_by IS NULL OR decided_by <> requested_by),
  CONSTRAINT chk_cfg_decided CHECK ((status = 'PENDING') = (decided_by IS NULL))
);

CREATE OR REPLACE FUNCTION fn_config_change_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  r role_code := fn_actor_role();
  v_old text;
  v_num numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.requested_by <> a OR r <> 'KOMDIGI_ADMIN' THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: pengajuan ubah konfigurasi hanya oleh KOMDIGI_ADMIN' USING ERRCODE='P0001';
    END IF;
    IF NEW.status <> 'PENDING' OR NEW.decided_by IS NOT NULL OR NEW.decided_at IS NOT NULL THEN
      RAISE EXCEPTION 'CONFIG_INVALID: permintaan baru harus berstatus PENDING' USING ERRCODE='P0001';
    END IF;
    SELECT value INTO v_old FROM system_config WHERE key = NEW.config_key;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CONFIG_INVALID: kunci konfigurasi tidak ditemukan' USING ERRCODE='P0001';
    END IF;
    NEW.old_value := v_old;
    IF NEW.new_value = v_old THEN
      RAISE EXCEPTION 'CONFIG_INVALID: nilai baru sama dengan nilai saat ini' USING ERRCODE='P0001';
    END IF;
    IF NEW.config_key = 'threshold_4eyes' THEN
      BEGIN
        v_num := NEW.new_value::numeric;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'CONFIG_INVALID: ambang batas harus berupa angka valid' USING ERRCODE='P0001';
      END;
      IF v_num <= 0 OR v_num > 1000000000 THEN
        RAISE EXCEPTION 'CONFIG_INVALID: ambang batas harus antara Rp 1 dan Rp 1.000.000.000' USING ERRCODE='P0001';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.config_key <> OLD.config_key OR NEW.old_value <> OLD.old_value OR NEW.new_value <> OLD.new_value
     OR NEW.alasan <> OLD.alasan OR NEW.requested_by <> OLD.requested_by THEN
    RAISE EXCEPTION 'CONFIG_IMMUTABLE: isi permintaan konfigurasi tidak boleh diubah' USING ERRCODE='P0001';
  END IF;
  IF OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'CONFIG_IMMUTABLE: permintaan konfigurasi sudah final' USING ERRCODE='P0001';
  END IF;
  IF r <> 'KOMDIGI_ADMIN' OR a = OLD.requested_by THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: pemutus konfigurasi harus KOMDIGI_ADMIN lain (4-mata)' USING ERRCODE='P0001';
  END IF;
  IF NEW.status NOT IN ('APPLIED', 'REJECTED') THEN
    RAISE EXCEPTION 'CONFIG_INVALID: keputusan hanya APPLIED atau REJECTED' USING ERRCODE='P0001';
  END IF;
  IF NEW.decided_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: decided_by' USING ERRCODE='P0001';
  END IF;
  NEW.decided_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_config_change_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'APPLIED' AND OLD.status = 'PENDING' THEN
    PERFORM set_config('app.via_config_change', NEW.id::text, true);
    UPDATE system_config SET value = NEW.new_value, updated_at = now() WHERE key = NEW.config_key;
    PERFORM set_config('app.via_config_change', '', true);
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION fn_system_config_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE cid uuid; ok boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CONFIG_IMMUTABLE: system_config tidak boleh dihapus' USING ERRCODE='P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    BEGIN cid := nullif(current_setting('app.via_config_change', true), '')::uuid; EXCEPTION WHEN others THEN cid := NULL; END;
    IF cid IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM config_change_request
         WHERE id = cid AND config_key = NEW.key AND new_value = NEW.value AND status = 'APPLIED'
      ) INTO ok;
    END IF;
    IF NOT ok THEN
      RAISE EXCEPTION 'CONFIG_IMMUTABLE: system_config wajib melalui config_change_request 4-mata' USING ERRCODE='P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_config_change_request_00_ctx ON config_change_request;
CREATE TRIGGER trg_config_change_request_00_ctx BEFORE INSERT OR UPDATE ON config_change_request
  FOR EACH ROW EXECUTE FUNCTION fn_require_audit_context();

DROP TRIGGER IF EXISTS trg_config_change_request_10_guard ON config_change_request;
CREATE TRIGGER trg_config_change_request_10_guard BEFORE INSERT OR UPDATE ON config_change_request
  FOR EACH ROW EXECUTE FUNCTION fn_config_change_guard();

DROP TRIGGER IF EXISTS trg_config_change_request_20_after ON config_change_request;
CREATE TRIGGER trg_config_change_request_20_after AFTER UPDATE ON config_change_request
  FOR EACH ROW EXECUTE FUNCTION fn_config_change_after();

DROP TRIGGER IF EXISTS trg_config_change_request_zz_audit ON config_change_request;
CREATE TRIGGER trg_config_change_request_zz_audit AFTER INSERT OR UPDATE OR DELETE ON config_change_request
  FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

DROP TRIGGER IF EXISTS trg_system_config_00_ctx ON system_config;
CREATE TRIGGER trg_system_config_00_ctx BEFORE INSERT OR UPDATE ON system_config
  FOR EACH ROW EXECUTE FUNCTION fn_require_audit_context();

DROP TRIGGER IF EXISTS trg_system_config_10_guard ON system_config;
CREATE TRIGGER trg_system_config_10_guard BEFORE UPDATE OR DELETE ON system_config
  FOR EACH ROW EXECUTE FUNCTION fn_system_config_guard();

DROP TRIGGER IF EXISTS trg_system_config_zz_audit ON system_config;
CREATE TRIGGER trg_system_config_zz_audit AFTER INSERT OR UPDATE OR DELETE ON system_config
  FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

ALTER TABLE config_change_request ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cfg_select ON config_change_request;
CREATE POLICY cfg_select ON config_change_request FOR SELECT TO jb_app
  USING (fn_actor_role() IN ('KOMDIGI_AUDITOR', 'KOMDIGI_ADMIN'));
DROP POLICY IF EXISTS cfg_insert ON config_change_request;
CREATE POLICY cfg_insert ON config_change_request FOR INSERT TO jb_app WITH CHECK (true);
DROP POLICY IF EXISTS cfg_update ON config_change_request;
CREATE POLICY cfg_update ON config_change_request FOR UPDATE TO jb_app
  USING (fn_actor_role() = 'KOMDIGI_ADMIN') WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON config_change_request TO jb_app;
GRANT EXECUTE ON FUNCTION fn_config_change_guard(), fn_config_change_after(), fn_system_config_guard() TO jb_app;

-- ---------- 5. Audit Checkpoint & Verifikasi Cepat (Inkremental) ----------
CREATE TABLE IF NOT EXISTS audit_checkpoint (
  id             bigserial PRIMARY KEY,
  last_audit_id  bigint NOT NULL UNIQUE,
  last_row_hash  text NOT NULL,
  verified_count bigint NOT NULL,
  verified_by    uuid NOT NULL REFERENCES app_user(id),
  verified_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE audit_checkpoint ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cp_select ON audit_checkpoint;
CREATE POLICY cp_select ON audit_checkpoint FOR SELECT TO jb_app
  USING (fn_actor_role() IN ('KOMDIGI_AUDITOR', 'KOMDIGI_ADMIN'));
GRANT SELECT ON audit_checkpoint TO jb_app;

CREATE OR REPLACE FUNCTION fn_verify_audit_chain_fast()
RETURNS TABLE(ok boolean, checked bigint, total_entries bigint, broken_id bigint, head_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  cp audit_checkpoint;
  anchor audit_log;
  r audit_log;
  v_start bigint := 0;
  v_prev text := repeat('0', 64);
  v_checked bigint := 0;
  v_total bigint;
  v_head text;
BEGIN
  IF fn_actor_role() NOT IN ('KOMDIGI_AUDITOR', 'KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya auditor/admin Komdigi' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*)::bigint INTO v_total FROM audit_log;
  SELECT left(row_hash, 16) INTO v_head FROM audit_log ORDER BY id DESC LIMIT 1;

  SELECT * INTO cp FROM audit_checkpoint ORDER BY last_audit_id DESC LIMIT 1;
  IF FOUND THEN
    SELECT * INTO anchor FROM audit_log WHERE id = cp.last_audit_id;
    IF NOT FOUND OR anchor.row_hash <> cp.last_row_hash OR
       anchor.row_hash <> fn_audit_hash(anchor.prev_hash, anchor.at, anchor.user_id, anchor.tabel, anchor.record_id, anchor.aksi, anchor.data_lama, anchor.data_baru) THEN
      RETURN QUERY SELECT false, 1::bigint, v_total, cp.last_audit_id, v_head;
      RETURN;
    END IF;
    v_start := cp.last_audit_id;
    v_prev := cp.last_row_hash;
  END IF;

  FOR r IN SELECT * FROM audit_log WHERE id > v_start ORDER BY id LOOP
    v_checked := v_checked + 1;
    IF r.prev_hash <> v_prev OR r.row_hash <>
       fn_audit_hash(r.prev_hash, r.at, r.user_id, r.tabel, r.record_id, r.aksi, r.data_lama, r.data_baru) THEN
      RETURN QUERY SELECT false, v_checked, v_total, r.id, v_head;
      RETURN;
    END IF;
    v_prev := r.row_hash;
  END LOOP;

  RETURN QUERY SELECT true, v_checked, v_total, NULL::bigint, v_head;
END $$;

CREATE OR REPLACE FUNCTION fn_checkpoint_audit_chain()
RETURNS TABLE(ok boolean, checked bigint, total_entries bigint, broken_id bigint, head_hash text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  v_full record;
  v_last audit_log;
BEGIN
  IF fn_actor_role() NOT IN ('KOMDIGI_AUDITOR', 'KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya auditor/admin Komdigi' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_full FROM fn_verify_audit_chain();
  IF NOT v_full.ok THEN
    RETURN QUERY SELECT false, v_full.checked, v_full.checked, v_full.broken_id, NULL::text;
    RETURN;
  END IF;
  SELECT * INTO v_last FROM audit_log ORDER BY id DESC LIMIT 1;
  IF FOUND THEN
    INSERT INTO audit_checkpoint(last_audit_id, last_row_hash, verified_count, verified_by)
    VALUES (v_last.id, v_last.row_hash, v_full.checked, a)
    ON CONFLICT (last_audit_id) DO NOTHING;
  END IF;
  RETURN QUERY SELECT true, v_full.checked, v_full.checked, NULL::bigint, left(v_last.row_hash, 16);
END $$;

GRANT EXECUTE ON FUNCTION fn_verify_audit_chain_fast(), fn_checkpoint_audit_chain() TO jb_app;

-- ---------- 6. Hardening Trigger Penjagaan Penuh (Pengajuan, Penyaluran, Reversal) ----------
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

  IF OLD.status IN ('REJECTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: status terminal' USING ERRCODE='P0001';
  END IF;

  locked := OLD.status IN ('APPROVED', 'DISBURSED', 'RECEIVED');

  -- Ikatan identitas: kolom penanda aktor hanya boleh diubah oleh aktor sendiri.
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

  -- Immutability setelah APPROVED: hanya jalur reversal 2-approver yang sah.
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

  -- Data inti pengajuan SELALU immutable di setiap status (sekalipun belum APPROVED).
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
      IF r NOT IN ('KEC_OPERATOR', 'KEC_KASI') THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: konfirmasi penerimaan oleh petugas kecamatan' USING ERRCODE='P0001';
      END IF;
      IF NOT fn_kel_in_actor_kec(OLD.kelurahan_id) THEN
        RAISE EXCEPTION 'LINTAS_KECAMATAN: pengajuan berada di luar wilayah kecamatan Anda' USING ERRCODE='P0001';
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

  -- Proteksi kolom penanda & nilai setelah ditetapkan (ketika bukan reversal).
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

    -- Update tanpa perubahan status hanya sah untuk langkah 1 persetujuan 4-mata.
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

CREATE OR REPLACE FUNCTION fn_penyaluran_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); p pengajuan;
BEGIN
  IF TG_OP <> 'INSERT' THEN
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

CREATE OR REPLACE FUNCTION fn_penyaluran_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.via_penyaluran', NEW.pengajuan_id::text, true);
  UPDATE pengajuan SET status = 'DISBURSED' WHERE id = NEW.pengajuan_id;
  PERFORM set_config('app.via_penyaluran', '', true);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION fn_reversal_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); p pengajuan; rid text;
BEGIN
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

  -- UPDATE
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

CREATE OR REPLACE FUNCTION fn_apply_reversal(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE rv reversal; p pengajuan;
BEGIN
  PERFORM fn_actor();
  IF fn_actor_role() NOT IN ('KEMOS_APPROVER', 'KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: penerapan reversal' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO rv FROM reversal WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR rv.status <> 'APPROVED' OR rv.applied_at IS NOT NULL THEN
    RAISE EXCEPTION 'REVERSAL_INVALID: harus APPROVED (2 approver) dan belum diterapkan' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO p FROM pengajuan WHERE id = rv.pengajuan_id FOR UPDATE;
  IF NOT FOUND OR p.status NOT IN ('APPROVED', 'DISBURSED', 'RECEIVED') THEN
    RAISE EXCEPTION 'REVERSAL_INVALID: status pengajuan sudah berubah dan tidak dapat direversal' USING ERRCODE='P0001';
  END IF;
  PERFORM set_config('app.reversal_id', p_id::text, true);
  IF rv.jenis = 'KOREKSI_NILAI' THEN
    UPDATE pengajuan SET nilai_disetujui = rv.nilai_baru WHERE id = rv.pengajuan_id;
  ELSE
    UPDATE pengajuan SET status = 'CANCELLED' WHERE id = rv.pengajuan_id;
  END IF;
  UPDATE reversal SET applied_at = now() WHERE id = p_id;
  PERFORM set_config('app.reversal_id', '', true);
END $$;

-- ---------- 7. Proteksi kolom rahasia app_user & fungsi autentikasi teraudit ----------
REVOKE SELECT ON app_user FROM jb_app;
REVOKE UPDATE ON app_user FROM jb_app;
GRANT SELECT (id, username, nama, role, kecamatan_id, aktif, mfa_enabled, must_change_password, password_changed_at, created_at)
  ON app_user TO jb_app;

CREATE OR REPLACE FUNCTION api_auth_lookup(p_username text)
RETURNS TABLE(
  id uuid, username text, nama text, role role_code, kecamatan_id smallint,
  password_hash text, aktif boolean, failed_attempts int, locked_until timestamptz,
  mfa_enabled boolean, mfa_secret_enc text, mfa_recovery_hashes text[], must_change_password boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.username, u.nama, u.role, u.kecamatan_id,
         u.password_hash, u.aktif, u.failed_attempts, u.locked_until,
         u.mfa_enabled, u.mfa_secret_enc, u.mfa_recovery_hashes, u.must_change_password
    FROM app_user u
   WHERE u.username = lower(trim(p_username)) AND u.role <> 'SYSTEM'
$$;

CREATE OR REPLACE FUNCTION api_auth_lookup_by_id(p_user_id uuid)
RETURNS TABLE(
  id uuid, username text, nama text, role role_code, kecamatan_id smallint,
  password_hash text, aktif boolean, failed_attempts int, locked_until timestamptz,
  mfa_enabled boolean, mfa_secret_enc text, mfa_recovery_hashes text[], must_change_password boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.username, u.nama, u.role, u.kecamatan_id,
         u.password_hash, u.aktif, u.failed_attempts, u.locked_until,
         u.mfa_enabled, u.mfa_secret_enc, u.mfa_recovery_hashes, u.must_change_password
    FROM app_user u
   WHERE u.id = p_user_id AND u.role <> 'SYSTEM'
$$;

CREATE OR REPLACE FUNCTION api_auth_fail(
  p_user_id uuid, p_username text, p_max_failed int, p_lock_mins int, p_ip text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_failed int;
  v_locked timestamptz;
  v_aksi text := 'LOGIN_FAILED';
  v_rec text := coalesce(p_user_id::text, '00000000-0000-0000-0000-000000000001');
BEGIN
  IF p_user_id IS NOT NULL THEN
    UPDATE app_user
       SET failed_attempts = failed_attempts + 1,
           locked_until = CASE WHEN failed_attempts + 1 >= p_max_failed THEN now() + make_interval(mins => p_lock_mins) ELSE locked_until END
     WHERE id = p_user_id
    RETURNING failed_attempts, locked_until INTO v_failed, v_locked;
    IF v_failed >= p_max_failed THEN
      v_aksi := 'ACCOUNT_LOCKED';
    END IF;
  END IF;
  PERFORM fn_write_audit_internal(
    p_user_id,
    'app_session',
    v_rec,
    v_aksi,
    NULL,
    jsonb_build_object('username', left(lower(trim(coalesce(p_username, ''))), 80), 'ip', left(coalesce(p_ip, ''), 64), 'failed_attempts', v_failed)
  );
END $$;

CREATE OR REPLACE FUNCTION api_auth_success(
  p_user_id uuid, p_token_hash text, p_hours int, p_purpose session_purpose, p_ip text, p_ua text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_sid uuid; v_exp timestamptz;
BEGIN
  UPDATE app_user SET failed_attempts = 0, locked_until = NULL WHERE id = p_user_id;
  DELETE FROM app_session WHERE user_id = p_user_id AND expires_at <= now();
  v_exp := CASE WHEN p_purpose = 'MFA_PENDING' THEN now() + interval '10 minutes' ELSE now() + make_interval(hours => p_hours) END;
  INSERT INTO app_session(user_id, token_hash, expires_at, ip, purpose, user_agent)
  VALUES (p_user_id, p_token_hash, v_exp, left(coalesce(p_ip, ''), 64), p_purpose, left(coalesce(p_ua, ''), 200))
  RETURNING id INTO v_sid;
  PERFORM fn_write_audit_internal(
    p_user_id,
    'app_session',
    v_sid::text,
    CASE WHEN p_purpose = 'MFA_PENDING' THEN 'LOGIN_MFA_CHALLENGE' ELSE 'LOGIN_SUCCESS' END,
    NULL,
    jsonb_build_object('ip', left(coalesce(p_ip, ''), 64), 'purpose', p_purpose)
  );
END $$;

CREATE OR REPLACE FUNCTION api_auth_upgrade_session(
  p_old_token_hash text, p_new_token_hash text, p_hours int
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s app_session; v_new_id uuid;
BEGIN
  SELECT * INTO s FROM app_session
   WHERE token_hash = p_old_token_hash AND purpose = 'MFA_PENDING' AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  DELETE FROM app_session WHERE id = s.id;
  INSERT INTO app_session(user_id, token_hash, expires_at, ip, purpose, user_agent)
  VALUES (s.user_id, p_new_token_hash, now() + make_interval(hours => p_hours), s.ip, 'FULL', s.user_agent)
  RETURNING id INTO v_new_id;
  PERFORM fn_write_audit_internal(
    s.user_id,
    'app_session',
    v_new_id::text,
    'MFA_VERIFIED',
    NULL,
    jsonb_build_object('ip', s.ip)
  );
  RETURN s.user_id;
END $$;

CREATE OR REPLACE FUNCTION api_auth_logout(p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s app_session;
BEGIN
  DELETE FROM app_session WHERE token_hash = p_token_hash RETURNING * INTO s;
  IF FOUND THEN
    PERFORM fn_write_audit_internal(s.user_id, 'app_session', s.id::text, 'LOGOUT', NULL, jsonb_build_object('purpose', s.purpose));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION api_auth_revoke_other_sessions(p_keep_token_hash text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); n int;
BEGIN
  DELETE FROM app_session WHERE user_id = a AND token_hash <> p_keep_token_hash;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM fn_write_audit_internal(a, 'app_session', a::text, 'SESSIONS_REVOKED', NULL, jsonb_build_object('revoked_count', n));
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION api_auth_change_password(p_new_hash text, p_keep_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); n int;
BEGIN
  UPDATE app_user
     SET password_hash = p_new_hash,
         must_change_password = false,
         password_changed_at = now()
   WHERE id = a;
  DELETE FROM app_session WHERE user_id = a AND token_hash <> p_keep_token_hash;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM fn_write_audit_internal(a, 'app_user', a::text, 'PASSWORD_CHANGED', NULL, jsonb_build_object('other_sessions_revoked', n));
END $$;

CREATE OR REPLACE FUNCTION api_auth_set_mfa(p_enabled boolean, p_secret_enc text, p_recovery_hashes text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor();
BEGIN
  UPDATE app_user
     SET mfa_enabled = p_enabled,
         mfa_secret_enc = CASE WHEN p_enabled THEN p_secret_enc ELSE NULL END,
         mfa_recovery_hashes = CASE WHEN p_enabled THEN p_recovery_hashes ELSE NULL END
   WHERE id = a;
  PERFORM fn_write_audit_internal(
    a, 'app_user', a::text,
    CASE WHEN p_enabled THEN 'MFA_ENROLLED' ELSE 'MFA_DISABLED' END,
    NULL,
    jsonb_build_object('mfa_enabled', p_enabled)
  );
END $$;

CREATE OR REPLACE FUNCTION api_auth_consume_recovery(p_user_id uuid, p_remaining_hashes text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE app_user SET mfa_recovery_hashes = p_remaining_hashes WHERE id = p_user_id;
  PERFORM fn_write_audit_internal(
    p_user_id, 'app_user', p_user_id::text, 'MFA_RECOVERY_USED', NULL,
    jsonb_build_object('remaining', coalesce(array_length(p_remaining_hashes, 1), 0))
  );
END $$;

CREATE OR REPLACE FUNCTION api_auth_mfa_fail(p_user_id uuid, p_ip text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM fn_write_audit_internal(
    p_user_id, 'app_session', coalesce(p_user_id::text, '00000000-0000-0000-0000-000000000001'),
    'MFA_FAILED', NULL, jsonb_build_object('ip', left(coalesce(p_ip, ''), 64))
  );
END $$;

GRANT EXECUTE ON FUNCTION
  api_auth_lookup(text),
  api_auth_lookup_by_id(uuid),
  api_auth_fail(uuid, text, int, int, text),
  api_auth_success(uuid, text, int, session_purpose, text, text),
  api_auth_upgrade_session(text, text, int),
  api_auth_logout(text),
  api_auth_revoke_other_sessions(text),
  api_auth_change_password(text, text),
  api_auth_set_mfa(boolean, text, text[]),
  api_auth_consume_recovery(uuid, text[]),
  api_auth_mfa_fail(uuid, text)
  TO jb_app;

-- ---------- 8. Rekonsiliasi Statistik Publik & Timeline Pengajuan ----------
CREATE OR REPLACE FUNCTION api_stats_public() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'total_pengajuan', (SELECT count(*) FROM pengajuan),
    'total_disalurkan', (SELECT coalesce(sum(nilai), 0) FROM penyaluran),
    'total_disetujui_terkini', (SELECT coalesce(sum(CASE WHEN status IN ('DISBURSED', 'RECEIVED') THEN nilai_disetujui ELSE 0 END), 0) FROM pengajuan),
    'jumlah_penyaluran', (SELECT count(*) FROM penyaluran),
    'total_reversal_diterapkan', (SELECT count(*) FROM reversal WHERE applied_at IS NOT NULL),
    'threshold_4eyes', fn_threshold(),
    'per_status', (SELECT coalesce(jsonb_object_agg(status, c), '{}'::jsonb) FROM (SELECT status, count(*) c FROM pengajuan GROUP BY status) s),
    'per_program', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'program', pr.nama,
        'jumlah', x.c,
        'nilai', x.n_sp2d,
        'nilai_disalurkan', x.n_sp2d,
        'nilai_disetujui_terkini', x.n_terkini
      ) ORDER BY pr.nama), '[]'::jsonb)
      FROM program_bansos pr LEFT JOIN LATERAL (
        SELECT count(p.id) c,
               coalesce(sum(py.nilai), 0) n_sp2d,
               coalesce(sum(CASE WHEN p.status IN ('DISBURSED', 'RECEIVED') THEN p.nilai_disetujui ELSE 0 END), 0) n_terkini
          FROM pengajuan p
          LEFT JOIN penyaluran py ON py.pengajuan_id = p.id
         WHERE p.program_id = pr.id
      ) x ON true),
    'per_kecamatan', (SELECT coalesce(jsonb_agg(jsonb_build_object('kecamatan', kc.nama, 'jumlah', x.c) ORDER BY kc.nama), '[]'::jsonb)
      FROM kecamatan kc LEFT JOIN LATERAL (
        SELECT count(*) c FROM pengajuan p JOIN kelurahan k ON k.id = p.kelurahan_id WHERE k.kecamatan_id = kc.id
      ) x ON true),
    'audit_entries', (SELECT count(*) FROM audit_log),
    'audit_head_hash', (SELECT left(row_hash, 16) FROM audit_log ORDER BY id DESC LIMIT 1),
    'audit_last_at', (SELECT at FROM audit_log ORDER BY id DESC LIMIT 1),
    'dibuat', now()
  )
$$;

CREATE OR REPLACE FUNCTION api_pengajuan_timeline(p_pengajuan_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor_soft();
  r role_code := fn_actor_role();
  p pengajuan;
  allowed boolean := false;
  res jsonb;
BEGIN
  IF a IS NULL THEN
    RAISE EXCEPTION 'AUDIT_CONTEXT_MISSING: sesi diperlukan' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO p FROM pengajuan WHERE id = p_pengajuan_id;
  IF NOT FOUND THEN RETURN '[]'::jsonb; END IF;

  allowed := CASE r
    WHEN 'MASYARAKAT'        THEN p.warga_id IN (SELECT id FROM warga WHERE user_id = a)
    WHEN 'KEC_OPERATOR'      THEN fn_kel_in_actor_kec(p.kelurahan_id)
    WHEN 'KEC_KASI'          THEN fn_kel_in_actor_kec(p.kelurahan_id)
    WHEN 'KEMOS_VERIFIKATOR' THEN p.status NOT IN ('SUBMITTED', 'VERIFIED_KEC', 'IN_BATCH')
    WHEN 'KEMOS_APPROVER'    THEN p.status NOT IN ('SUBMITTED', 'VERIFIED_KEC', 'IN_BATCH')
    WHEN 'KEMOS_BENDAHARA'   THEN p.status NOT IN ('SUBMITTED', 'VERIFIED_KEC', 'IN_BATCH')
    WHEN 'KOMDIGI_AUDITOR'   THEN true
    WHEN 'KOMDIGI_ADMIN'     THEN true
    ELSE false
  END;

  IF NOT allowed THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda tidak berhak melihat riwayat pengajuan ini' USING ERRCODE='P0001';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', al.id,
    'at', al.at,
    'aksi', al.aksi,
    'status_lama', al.data_lama->>'status',
    'status_baru', al.data_baru->>'status',
    'nilai_lama', al.data_lama->>'nilai_disetujui',
    'nilai_baru', al.data_baru->>'nilai_disetujui',
    'pelaku_nama', u.nama,
    'pelaku_role', u.role,
    'hash_prefix', left(al.row_hash, 12)
  ) ORDER BY al.id), '[]'::jsonb)
  INTO res
  FROM audit_log al
  JOIN app_user u ON u.id = al.user_id
  WHERE al.tabel = 'pengajuan' AND al.record_id = p_pengajuan_id::text;

  RETURN res;
END $$;

GRANT EXECUTE ON FUNCTION api_pengajuan_timeline(uuid) TO jb_app;

-- ---------- 9. Deteksi Anomali Otomatis & Pemindai Terjadwal ----------
CREATE OR REPLACE FUNCTION fn_pengajuan_anomaly_after_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'VERIFIED' AND OLD.status <> 'VERIFIED'
     AND NEW.nilai_disetujui IS NOT NULL AND NEW.nilai_diajukan > 0
     AND NEW.nilai_disetujui < (NEW.nilai_diajukan * 0.5) THEN
    INSERT INTO anomaly_alert(tipe, severity, pengajuan_id, detail)
    VALUES (
      'LARGE_VALUE_CUT', 'MEDIUM', NEW.id,
      format('Nilai disetujui (%s) turun lebih dari 50%% dari nilai diajukan (%s).', NEW.nilai_disetujui, NEW.nilai_diajukan)
    );
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_pengajuan_20_upd_anomaly ON pengajuan;
CREATE TRIGGER trg_pengajuan_20_upd_anomaly AFTER UPDATE ON pengajuan
  FOR EACH ROW EXECUTE FUNCTION fn_pengajuan_anomaly_after_update();

CREATE OR REPLACE FUNCTION fn_run_anomaly_scan() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor();
  cnt int := 0;
  rec record;
BEGIN
  IF fn_actor_role() NOT IN ('KOMDIGI_AUDITOR', 'KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'FORBIDDEN: pemindaian anomali khusus Komdigi' USING ERRCODE='P0001';
  END IF;

  -- 1. Lonjakan input oleh satu operator (>= 20 pengajuan dalam 24 jam)
  FOR rec IN
    SELECT u.id, u.username, u.nama, count(*)::int AS n
      FROM pengajuan p
      JOIN app_user u ON u.id = p.created_by
     WHERE u.role = 'KEC_OPERATOR' AND p.created_at >= now() - interval '24 hours'
     GROUP BY u.id, u.username, u.nama
    HAVING count(*) >= 20
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM anomaly_alert
       WHERE tipe = 'OPERATOR_VOLUME_SPIKE' AND status IN ('OPEN', 'IN_REVIEW')
         AND detail LIKE '%' || rec.username || '%' AND created_at >= now() - interval '24 hours'
    ) THEN
      INSERT INTO anomaly_alert(tipe, severity, detail)
      VALUES ('OPERATOR_VOLUME_SPIKE', 'HIGH', format('Operator %s (%s) menginput %s pengajuan dalam 24 jam terakhir.', rec.nama, rec.username, rec.n));
      cnt := cnt + 1;
    END IF;
  END LOOP;

  -- 2. Pengajuan APPROVED tertahan > 14 hari belum disalurkan
  FOR rec IN
    SELECT p.id, p.no_pengajuan
      FROM pengajuan p
     WHERE p.status = 'APPROVED' AND p.updated_at < now() - interval '14 days'
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM anomaly_alert
       WHERE tipe = 'STALE_APPROVED_UNDISBURSED' AND pengajuan_id = rec.id AND status IN ('OPEN', 'IN_REVIEW')
    ) THEN
      INSERT INTO anomaly_alert(tipe, severity, pengajuan_id, detail)
      VALUES ('STALE_APPROVED_UNDISBURSED', 'MEDIUM', rec.id, format('Pengajuan %s berstatus APPROVED lebih dari 14 hari tanpa penyaluran SP2D.', rec.no_pengajuan));
      cnt := cnt + 1;
    END IF;
  END LOOP;

  -- 3. Pengajuan DISBURSED > 14 hari belum dikonfirmasi diterima
  FOR rec IN
    SELECT p.id, p.no_pengajuan
      FROM pengajuan p
     WHERE p.status = 'DISBURSED' AND p.updated_at < now() - interval '14 days'
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM anomaly_alert
       WHERE tipe = 'STALE_DISBURSED_UNCONFIRMED' AND pengajuan_id = rec.id AND status IN ('OPEN', 'IN_REVIEW')
    ) THEN
      INSERT INTO anomaly_alert(tipe, severity, pengajuan_id, detail)
      VALUES ('STALE_DISBURSED_UNCONFIRMED', 'LOW', rec.id, format('Pengajuan %s sudah disalurkan > 14 hari tetapi belum dikonfirmasi diterima.', rec.no_pengajuan));
      cnt := cnt + 1;
    END IF;
  END LOOP;

  PERFORM fn_write_audit_internal(a, 'anomaly_alert', a::text, 'ANOMALY_SCAN', NULL, jsonb_build_object('alerts_created', cnt));
  RETURN cnt;
END $$;

GRANT EXECUTE ON FUNCTION fn_run_anomaly_scan() TO jb_app;
