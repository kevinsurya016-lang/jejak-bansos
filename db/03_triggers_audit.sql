-- =============================================================================
-- 03_triggers_audit.sql — JANTUNG proyek: guard anti-korupsi di level DB
-- Semua fungsi SECURITY DEFINER memakai search_path terkunci.
-- =============================================================================

-- ---------- Helper identitas aktor ----------
CREATE FUNCTION fn_actor_soft() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v text := nullif(current_setting('app.user_id', true), ''); u uuid;
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;
  BEGIN u := v::uuid; EXCEPTION WHEN others THEN RETURN NULL; END;
  PERFORM 1 FROM app_user WHERE id = u AND aktif;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN u;
END $$;

CREATE FUNCTION fn_actor() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE u uuid := fn_actor_soft();
BEGIN
  IF u IS NULL THEN
    RAISE EXCEPTION 'AUDIT_CONTEXT_MISSING: app.user_id belum di-set atau bukan pengguna aktif' USING ERRCODE = 'P0001';
  END IF;
  RETURN u;
END $$;

CREATE FUNCTION fn_actor_role() RETURNS role_code
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT role FROM app_user WHERE id = fn_actor_soft()
$$;

CREATE FUNCTION fn_actor_kec() RETURNS smallint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT kecamatan_id FROM app_user WHERE id = fn_actor_soft()
$$;

CREATE FUNCTION fn_role_of(p uuid) RETURNS role_code
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT role FROM app_user WHERE id = p
$$;

CREATE FUNCTION fn_threshold() RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce((SELECT value::numeric FROM system_config WHERE key = 'threshold_4eyes'), 10000000)
$$;

-- ---------- Guard 1: audit context wajib ----------
CREATE FUNCTION fn_require_audit_context() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fn_actor();
  RETURN NEW;
END $$;

-- ---------- Audit log: hash-chain, append-only ----------
CREATE FUNCTION fn_audit_hash(p_prev text, p_at timestamptz, p_user uuid, p_tabel text,
  p_rec text, p_aksi text, p_old jsonb, p_new jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT encode(digest(
    p_prev || '|' || to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    p_user::text || '|' || p_tabel || '|' || p_rec || '|' || p_aksi || '|' ||
    coalesce(p_old::text,'') || '|' || coalesce(p_new::text,''), 'sha256'), 'hex')
$$;

CREATE FUNCTION fn_audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_prev text; v_at timestamptz := clock_timestamp(); v_old jsonb; v_new jsonb; v_rec text; v_uid uuid := fn_actor();
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW); END IF;
  v_rec := coalesce(v_new->>'id', v_old->>'id', v_new->>'key', v_old->>'key');
  PERFORM pg_advisory_xact_lock(7770001);
  SELECT row_hash INTO v_prev FROM audit_log ORDER BY id DESC LIMIT 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  INSERT INTO audit_log(at, user_id, tabel, record_id, aksi, data_lama, data_baru, prev_hash, row_hash)
  VALUES (v_at, v_uid, TG_TABLE_NAME, v_rec, TG_OP, v_old, v_new, v_prev,
          fn_audit_hash(v_prev, v_at, v_uid, TG_TABLE_NAME, v_rec, TG_OP, v_old, v_new));
  RETURN NULL;
END $$;

CREATE FUNCTION fn_audit_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: audit_log bersifat append-only' USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER trg_audit_log_no_mod BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION fn_audit_log_immutable();
CREATE TRIGGER trg_audit_log_no_trunc BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION fn_audit_log_immutable();

-- Verifikasi integritas rantai (hanya Komdigi).
CREATE FUNCTION fn_verify_audit_chain() RETURNS TABLE(ok boolean, checked bigint, broken_id bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; v_prev text := repeat('0', 64); n bigint := 0;
BEGIN
  IF fn_actor_role() NOT IN ('KOMDIGI_AUDITOR','KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'FORBIDDEN: hanya auditor Komdigi' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM audit_log ORDER BY id LOOP
    n := n + 1;
    IF r.prev_hash <> v_prev OR r.row_hash <>
       fn_audit_hash(r.prev_hash, r.at, r.user_id, r.tabel, r.record_id, r.aksi, r.data_lama, r.data_baru) THEN
      RETURN QUERY SELECT false, n, r.id; RETURN;
    END IF;
    v_prev := r.row_hash;
  END LOOP;
  RETURN QUERY SELECT true, n, NULL::bigint;
END $$;

-- ---------- Guard: WARGA ----------
CREATE FUNCTION fn_warga_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role();
BEGIN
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

-- ---------- Guard: PENGAJUAN ----------
CREATE FUNCTION fn_pengajuan_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); w record; ex record;
BEGIN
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
  -- Program SAMA aktif -> tolak keras
  PERFORM 1 FROM pengajuan WHERE warga_id = NEW.warga_id AND program_id = NEW.program_id
     AND status NOT IN ('REJECTED','CANCELLED');
  IF FOUND THEN RAISE EXCEPTION 'DUPLIKAT_NIK: warga sudah punya pengajuan aktif pada program yang sama' USING ERRCODE='P0001'; END IF;
  -- Pasangan program terlarang (matriks eksklusi) -> tolak keras
  FOR ex IN SELECT p.id FROM pengajuan p
      JOIN program_exclusion e ON (e.program_a = LEAST(p.program_id, NEW.program_id) AND e.program_b = GREATEST(p.program_id, NEW.program_id))
      WHERE p.warga_id = NEW.warga_id AND p.status NOT IN ('REJECTED','CANCELLED') AND p.program_id <> NEW.program_id LOOP
    RAISE EXCEPTION 'PROGRAM_EKSKLUSIF: kombinasi program ini dilarang oleh matriks eksklusi' USING ERRCODE='P0001';
  END LOOP;
  RETURN NEW;
END $$;

CREATE FUNCTION fn_pengajuan_anomaly_after_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pengajuan WHERE warga_id = NEW.warga_id AND id <> NEW.id
    AND status NOT IN ('REJECTED','CANCELLED');
  IF n > 0 THEN
    INSERT INTO anomaly_alert(tipe, severity, pengajuan_id, detail)
    VALUES ('MULTI_PROGRAM', 'MEDIUM', NEW.id,
            'Warga memiliki ' || (n+1) || ' pengajuan aktif lintas program (kebijakan: soft-flag).');
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION fn_reversal_ok(o pengajuan, n pengajuan) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE rid uuid; rv reversal; same_core boolean;
BEGIN
  BEGIN rid := nullif(current_setting('app.reversal_id', true), '')::uuid;
  EXCEPTION WHEN others THEN RETURN false; END;
  IF rid IS NULL THEN RETURN false; END IF;
  SELECT * INTO rv FROM reversal WHERE id = rid AND status = 'APPROVED' AND applied_at IS NULL AND pengajuan_id = o.id;
  IF NOT FOUND THEN RETURN false; END IF;
  same_core := n.alasan = o.alasan AND n.warga_id = o.warga_id AND n.program_id = o.program_id
    AND n.kelurahan_id = o.kelurahan_id AND n.nilai_diajukan = o.nilai_diajukan
    AND n.approved_by IS NOT DISTINCT FROM o.approved_by
    AND n.co_approved_by IS NOT DISTINCT FROM o.co_approved_by
    AND n.verified_by IS NOT DISTINCT FROM o.verified_by;
  IF NOT same_core THEN RETURN false; END IF;
  IF rv.jenis = 'KOREKSI_NILAI' THEN
    RETURN n.status = o.status AND n.nilai_disetujui = rv.nilai_baru;
  ELSE
    RETURN n.status = 'CANCELLED' AND n.nilai_disetujui IS NOT DISTINCT FROM o.nilai_disetujui;
  END IF;
END $$;

CREATE FUNCTION fn_pengajuan_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a uuid := fn_actor(); thr numeric := fn_threshold(); locked boolean;
  via_rev boolean := false; ok_trans boolean := false; b record;
BEGIN
  NEW.updated_at := now();
  locked := OLD.status IN ('APPROVED','DISBURSED','RECEIVED');

  -- Ikatan identitas: kolom penanda aktor hanya boleh diisi oleh aktor sendiri.
  IF NEW.verified_kec_by IS DISTINCT FROM OLD.verified_kec_by AND NEW.verified_kec_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: verified_kec_by' USING ERRCODE='P0001'; END IF;
  IF NEW.verified_by IS DISTINCT FROM OLD.verified_by AND NEW.verified_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: verified_by' USING ERRCODE='P0001'; END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND NEW.approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: approved_by' USING ERRCODE='P0001'; END IF;
  IF NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by AND NEW.co_approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: co_approved_by' USING ERRCODE='P0001'; END IF;

  -- Immutability setelah APPROVED: hanya jalur reversal 2-approver yang sah.
  IF locked AND (
       NEW.nilai_disetujui IS DISTINCT FROM OLD.nilai_disetujui OR NEW.nilai_diajukan <> OLD.nilai_diajukan
    OR NEW.alasan <> OLD.alasan OR NEW.warga_id <> OLD.warga_id OR NEW.program_id <> OLD.program_id
    OR NEW.kelurahan_id <> OLD.kelurahan_id OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
    OR NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
    OR NEW.status = 'CANCELLED') THEN
    IF NOT fn_reversal_ok(OLD, NEW) THEN
      RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: pengajuan % tidak dapat diubah; gunakan reversal 2-approver', OLD.status USING ERRCODE='P0001';
    END IF;
    via_rev := true;
  END IF;

  IF NEW.status <> OLD.status AND NOT via_rev THEN
    ok_trans := (OLD.status, NEW.status) IN (
      ('SUBMITTED','VERIFIED_KEC'), ('SUBMITTED','REJECTED'),
      ('VERIFIED_KEC','IN_BATCH'), ('VERIFIED_KEC','REJECTED'),
      ('IN_BATCH','BATCH_SUBMITTED'),
      ('BATCH_SUBMITTED','VERIFIED'), ('BATCH_SUBMITTED','REJECTED'),
      ('VERIFIED','APPROVED'), ('VERIFIED','REJECTED'),
      ('APPROVED','DISBURSED'), ('DISBURSED','RECEIVED'));
    IF NOT ok_trans THEN
      RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: % -> % tidak diizinkan', OLD.status, NEW.status USING ERRCODE='P0001';
    END IF;
  END IF;

  IF NEW.status <> OLD.status AND NOT via_rev THEN
    IF NEW.status = 'VERIFIED_KEC' THEN
      IF NEW.verified_kec_by IS NULL OR fn_role_of(NEW.verified_kec_by) <> 'KEC_OPERATOR' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: verifikasi kecamatan oleh KEC_OPERATOR' USING ERRCODE='P0001'; END IF;
    ELSIF NEW.status = 'IN_BATCH' THEN
      SELECT * INTO b FROM batch_rekap WHERE id = NEW.batch_id;
      IF NOT FOUND OR b.status <> 'DRAFT' THEN RAISE EXCEPTION 'BATCH_INVALID: batch harus DRAFT' USING ERRCODE='P0001'; END IF;
      PERFORM 1 FROM kelurahan WHERE id = NEW.kelurahan_id AND kecamatan_id = b.kecamatan_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'LINTAS_KECAMATAN: pengajuan bukan dari kecamatan batch' USING ERRCODE='P0001'; END IF;
    ELSIF NEW.status = 'VERIFIED' THEN
      IF NEW.verified_by IS NULL OR fn_role_of(NEW.verified_by) <> 'KEMOS_VERIFIKATOR' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: verifikasi Kemensos oleh KEMOS_VERIFIKATOR' USING ERRCODE='P0001'; END IF;
      IF NEW.nilai_disetujui IS NULL THEN RAISE EXCEPTION 'NILAI_WAJIB: nilai_disetujui harus ditetapkan' USING ERRCODE='P0001'; END IF;
      IF NEW.nilai_disetujui > NEW.nilai_diajukan THEN
        RAISE EXCEPTION 'NILAI_MELEBIHI_PENGAJUAN' USING ERRCODE='P0001'; END IF;
    ELSIF NEW.status = 'APPROVED' THEN
      IF NEW.approved_by IS NULL OR fn_role_of(NEW.approved_by) <> 'KEMOS_APPROVER' THEN
        RAISE EXCEPTION 'ROLE_FORBIDDEN: approval oleh KEMOS_APPROVER' USING ERRCODE='P0001'; END IF;
      IF NEW.nilai_disetujui > thr THEN
        IF NEW.co_approved_by IS NULL THEN
          RAISE EXCEPTION '4EYES_REQUIRED: nilai di atas % wajib co-approver', thr USING ERRCODE='P0001'; END IF;
        IF NEW.co_approved_by = NEW.approved_by THEN
          RAISE EXCEPTION '4EYES_VIOLATION: co-approver harus orang berbeda' USING ERRCODE='P0001'; END IF;
        IF fn_role_of(NEW.co_approved_by) <> 'KEMOS_APPROVER' THEN
          RAISE EXCEPTION 'ROLE_FORBIDDEN: co-approver harus KEMOS_APPROVER' USING ERRCODE='P0001'; END IF;
      END IF;
    END IF;
  END IF;

  IF NEW.status = 'RECEIVED' AND OLD.status <> 'RECEIVED' AND fn_actor_role() NOT IN ('KEC_OPERATOR','KEC_KASI') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: konfirmasi penerimaan oleh petugas kecamatan' USING ERRCODE='P0001';
  END IF;
  IF NEW.status = 'REJECTED' AND OLD.status <> 'REJECTED' THEN
    IF coalesce(length(NEW.catatan_tolak),0) < 5 THEN
      RAISE EXCEPTION 'ALASAN_TOLAK_WAJIB' USING ERRCODE='P0001';
    END IF;
    IF OLD.status IN ('SUBMITTED','VERIFIED_KEC') AND fn_actor_role() NOT IN ('KEC_OPERATOR','KEC_KASI') THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: penolakan tahap kecamatan oleh petugas kecamatan' USING ERRCODE='P0001';
    END IF;
    IF OLD.status IN ('BATCH_SUBMITTED','VERIFIED') AND fn_actor_role() NOT IN ('KEMOS_VERIFIKATOR','KEMOS_APPROVER') THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: penolakan tahap Kemensos oleh verifikator/approver' USING ERRCODE='P0001';
    END IF;
  END IF;
  IF OLD.status IN ('REJECTED','CANCELLED') THEN
    RAISE EXCEPTION 'PENGAJUAN_IMMUTABLE: status terminal' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $$;

-- ---------- Guard: BATCH ----------
CREATE FUNCTION fn_batch_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role();
BEGIN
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

-- ---------- Guard: PENYALURAN ----------
CREATE FUNCTION fn_penyaluran_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); p pengajuan;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'PENYALURAN_IMMUTABLE: catatan penyaluran tidak dapat diubah/dihapus' USING ERRCODE='P0001'; END IF;
  IF fn_actor_role() <> 'KEMOS_BENDAHARA' OR NEW.executed_by <> a THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: penyaluran oleh KEMOS_BENDAHARA' USING ERRCODE='P0001'; END IF;
  SELECT * INTO p FROM pengajuan WHERE id = NEW.pengajuan_id FOR UPDATE;
  IF NOT FOUND OR p.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: pengajuan harus APPROVED untuk disalurkan' USING ERRCODE='P0001'; END IF;
  IF NEW.nilai <> p.nilai_disetujui THEN
    RAISE EXCEPTION 'NILAI_TIDAK_SESUAI: nilai harus = nilai_disetujui' USING ERRCODE='P0001'; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION fn_penyaluran_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE pengajuan SET status = 'DISBURSED' WHERE id = NEW.pengajuan_id;
  RETURN NULL;
END $$;

-- ---------- Guard: REVERSAL ----------
CREATE FUNCTION fn_reversal_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); p pengajuan; rid text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.requested_by <> a OR r NOT IN ('KEMOS_APPROVER','KOMDIGI_ADMIN','KEC_KASI') THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: pengaju reversal tidak sah' USING ERRCODE='P0001'; END IF;
    IF NEW.status <> 'PENDING' OR NEW.approved_by IS NOT NULL OR NEW.co_approved_by IS NOT NULL OR NEW.applied_at IS NOT NULL THEN
      RAISE EXCEPTION 'REVERSAL_INVALID: reversal baru harus PENDING' USING ERRCODE='P0001'; END IF;
    SELECT * INTO p FROM pengajuan WHERE id = NEW.pengajuan_id;
    IF NOT FOUND OR p.status NOT IN ('APPROVED','DISBURSED','RECEIVED') THEN
      RAISE EXCEPTION 'REVERSAL_INVALID: hanya untuk pengajuan APPROVED/DISBURSED/RECEIVED' USING ERRCODE='P0001'; END IF;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.pengajuan_id <> OLD.pengajuan_id OR NEW.jenis <> OLD.jenis OR NEW.nilai_baru IS DISTINCT FROM OLD.nilai_baru
     OR NEW.alasan <> OLD.alasan OR NEW.requested_by <> OLD.requested_by THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: isi permintaan tidak boleh diubah' USING ERRCODE='P0001'; END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND NEW.approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: approved_by' USING ERRCODE='P0001'; END IF;
  IF NEW.co_approved_by IS DISTINCT FROM OLD.co_approved_by AND NEW.co_approved_by IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: co_approved_by' USING ERRCODE='P0001'; END IF;
  IF OLD.applied_at IS NOT NULL OR OLD.status = 'REJECTED' THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: reversal sudah final' USING ERRCODE='P0001'; END IF;
  IF NEW.status <> OLD.status THEN
    IF (OLD.status, NEW.status) NOT IN (('PENDING','APPROVED_1'),('APPROVED_1','APPROVED'),('PENDING','REJECTED'),('APPROVED_1','REJECTED')) THEN
      RAISE EXCEPTION 'TRANSISI_STATUS_INVALID: reversal % -> %', OLD.status, NEW.status USING ERRCODE='P0001'; END IF;
    IF r NOT IN ('KEMOS_APPROVER','KOMDIGI_ADMIN') OR a = OLD.requested_by THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: pemutus reversal harus KEMOS_APPROVER/KOMDIGI_ADMIN dan bukan pengaju' USING ERRCODE='P0001'; END IF;
  END IF;
  IF NEW.applied_at IS DISTINCT FROM OLD.applied_at THEN
    rid := current_setting('app.reversal_id', true);
    IF NEW.status <> 'APPROVED' OR rid IS DISTINCT FROM NEW.id::text THEN
      RAISE EXCEPTION 'REVERSAL_APPLY_FORBIDDEN: hanya lewat fn_apply_reversal' USING ERRCODE='P0001'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- Satu-satunya jalur sah mengubah pengajuan terkunci.
CREATE FUNCTION fn_apply_reversal(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE rv reversal;
BEGIN
  PERFORM fn_actor();
  IF fn_actor_role() NOT IN ('KEMOS_APPROVER','KOMDIGI_ADMIN') THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: penerapan reversal' USING ERRCODE='P0001'; END IF;
  SELECT * INTO rv FROM reversal WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR rv.status <> 'APPROVED' OR rv.applied_at IS NOT NULL THEN
    RAISE EXCEPTION 'REVERSAL_INVALID: harus APPROVED (2 approver) dan belum diterapkan' USING ERRCODE='P0001'; END IF;
  PERFORM set_config('app.reversal_id', p_id::text, true);
  IF rv.jenis = 'KOREKSI_NILAI' THEN
    UPDATE pengajuan SET nilai_disetujui = rv.nilai_baru WHERE id = rv.pengajuan_id;
  ELSE
    UPDATE pengajuan SET status = 'CANCELLED' WHERE id = rv.pengajuan_id;
  END IF;
  UPDATE reversal SET applied_at = now() WHERE id = p_id;
  PERFORM set_config('app.reversal_id', '', true);
END $$;

-- ---------- Guard: ANOMALY & CONFIG ----------
CREATE FUNCTION fn_anomaly_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor();
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF fn_actor_role() NOT IN ('KOMDIGI_AUDITOR','KOMDIGI_ADMIN') THEN
      RAISE EXCEPTION 'ROLE_FORBIDDEN: tinjauan anomali oleh Komdigi' USING ERRCODE='P0001'; END IF;
    IF NEW.status IN ('CLOSED_FALSE_POSITIVE','CLOSED_CONFIRMED') THEN NEW.closed_by := a; NEW.closed_at := now(); END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------- Pasang trigger ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['warga','pengajuan','batch_rekap','penyaluran','reversal','anomaly_alert'] LOOP
    EXECUTE format('CREATE TRIGGER trg_%1$s_00_ctx BEFORE INSERT OR UPDATE ON %1$I FOR EACH ROW EXECUTE FUNCTION fn_require_audit_context()', t);
    EXECUTE format('CREATE TRIGGER trg_%1$s_zz_audit AFTER INSERT OR UPDATE OR DELETE ON %1$I FOR EACH ROW EXECUTE FUNCTION fn_audit_row()', t);
  END LOOP;
END $$;

CREATE TRIGGER trg_warga_10_guard BEFORE INSERT OR UPDATE ON warga FOR EACH ROW EXECUTE FUNCTION fn_warga_guard();
CREATE TRIGGER trg_pengajuan_10_ins BEFORE INSERT ON pengajuan FOR EACH ROW EXECUTE FUNCTION fn_pengajuan_insert_guard();
CREATE TRIGGER trg_pengajuan_10_upd BEFORE UPDATE ON pengajuan FOR EACH ROW EXECUTE FUNCTION fn_pengajuan_guard();
CREATE TRIGGER trg_pengajuan_20_anomaly AFTER INSERT ON pengajuan FOR EACH ROW EXECUTE FUNCTION fn_pengajuan_anomaly_after_insert();
CREATE TRIGGER trg_batch_10_guard BEFORE INSERT OR UPDATE ON batch_rekap FOR EACH ROW EXECUTE FUNCTION fn_batch_guard();
CREATE TRIGGER trg_penyaluran_10_guard BEFORE INSERT OR UPDATE OR DELETE ON penyaluran FOR EACH ROW EXECUTE FUNCTION fn_penyaluran_guard();
CREATE TRIGGER trg_penyaluran_20_after AFTER INSERT ON penyaluran FOR EACH ROW EXECUTE FUNCTION fn_penyaluran_after();
CREATE TRIGGER trg_reversal_10_guard BEFORE INSERT OR UPDATE ON reversal FOR EACH ROW EXECUTE FUNCTION fn_reversal_guard();
CREATE TRIGGER trg_anomaly_10_guard BEFORE UPDATE ON anomaly_alert FOR EACH ROW EXECUTE FUNCTION fn_anomaly_guard();
