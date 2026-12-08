-- =============================================================================
-- 07_align_concept.sql — Penyelarasan Skema Konsep (Hybrid Additive)
-- Dijalankan sebagai jb_owner di atas skema v1.2 (01..06).
-- Mempertahankan seluruh kontrol keamanan v1.2 (RLS jb_app, HMAC+AES-256-GCM NIK,
-- hash-chain audit_log, MFA, Bendahara SoD, 5 kecamatan resmi Kota Malang / 57 kel)
-- sambil menambahkan elemen konsep yang belum ada di v1.2:
--   1. Hierarki wilayah: provinsi -> kota_kab -> kecamatan.kota_kab_id
--   2. Tabel pengajuan_dokumen (integritas file SHA-256)
--   3. Tabel verifikasi (riwayat terstruktur tahap KECAMATAN/KEMENSOS + sync trigger)
--   4. Nomor batch RKP-YYYY-NNNN, approved_by/at & tabel batch_rekap_item
--   5. Metadata audit_log (changed_columns, ip_address, session_id) menjaga hash-chain
--   6. Kolom penyaluran (tanggal_sp2d, received_at + guard & sync trigger)
--   7. Trigger real-time VERIFIKASI_CEPAT (< 5 menit pada SUBMITTED -> VERIFIED_KEC)
--   8. 3 SQL Views analitik dengan security_invoker = true (patuh RLS)
-- =============================================================================

-- ---------- 1. Hierarki Wilayah (Provinsi -> Kota/Kab -> Kecamatan) ----------
CREATE TABLE IF NOT EXISTS provinsi (
  id   smallserial PRIMARY KEY,
  kode text NOT NULL UNIQUE,
  nama text NOT NULL
);

CREATE TABLE IF NOT EXISTS kota_kab (
  id          smallserial PRIMARY KEY,
  provinsi_id smallint NOT NULL REFERENCES provinsi(id),
  kode        text NOT NULL UNIQUE,
  nama        text NOT NULL
);

INSERT INTO provinsi(kode, nama) VALUES ('35', 'Jawa Timur')
ON CONFLICT (kode) DO NOTHING;

INSERT INTO kota_kab(provinsi_id, kode, nama)
SELECT id, '3573', 'Kota Malang' FROM provinsi WHERE kode = '35'
ON CONFLICT (kode) DO NOTHING;

ALTER TABLE kecamatan ADD COLUMN IF NOT EXISTS kota_kab_id smallint REFERENCES kota_kab(id);
UPDATE kecamatan SET kota_kab_id = (SELECT id FROM kota_kab WHERE kode = '3573')
 WHERE kota_kab_id IS NULL;
ALTER TABLE kecamatan ALTER COLUMN kota_kab_id SET NOT NULL;

GRANT SELECT ON provinsi, kota_kab TO jb_app;

-- ---------- 2. Tabel pengajuan_dokumen (QC A3 — SHA-256 file_hash) ----------
CREATE TABLE IF NOT EXISTS pengajuan_dokumen (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengajuan_id  uuid NOT NULL REFERENCES pengajuan(id) ON DELETE CASCADE,
  jenis_dokumen text NOT NULL CHECK (jenis_dokumen IN ('KK','SLIP','SUKET','KTP','LAINNYA')),
  file_path     text NOT NULL CHECK (length(file_path) BETWEEN 3 AND 500),
  file_hash     text NOT NULL CHECK (file_hash ~ '^[0-9a-f]{64}$'),
  mime_type     text NOT NULL CHECK (length(mime_type) BETWEEN 3 AND 100),
  size_bytes    bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by   uuid NOT NULL REFERENCES app_user(id),
  uploaded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_dokumen_pengajuan ON pengajuan_dokumen(pengajuan_id);

CREATE OR REPLACE FUNCTION fn_dokumen_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); r role_code := fn_actor_role(); p pengajuan;
BEGIN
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

DROP TRIGGER IF EXISTS trg_dokumen_00_ctx ON pengajuan_dokumen;
CREATE TRIGGER trg_dokumen_00_ctx BEFORE INSERT OR UPDATE ON pengajuan_dokumen
  FOR EACH ROW EXECUTE FUNCTION fn_require_audit_context();

DROP TRIGGER IF EXISTS trg_dokumen_10_guard ON pengajuan_dokumen;
CREATE TRIGGER trg_dokumen_10_guard BEFORE INSERT OR UPDATE OR DELETE ON pengajuan_dokumen
  FOR EACH ROW EXECUTE FUNCTION fn_dokumen_guard();

DROP TRIGGER IF EXISTS trg_dokumen_zz_audit ON pengajuan_dokumen;
CREATE TRIGGER trg_dokumen_zz_audit AFTER INSERT OR UPDATE OR DELETE ON pengajuan_dokumen
  FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

ALTER TABLE pengajuan_dokumen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dokumen_select ON pengajuan_dokumen;
CREATE POLICY dokumen_select ON pengajuan_dokumen FOR SELECT TO jb_app
  USING (pengajuan_id IN (SELECT id FROM pengajuan));
DROP POLICY IF EXISTS dokumen_insert ON pengajuan_dokumen;
CREATE POLICY dokumen_insert ON pengajuan_dokumen FOR INSERT TO jb_app
  WITH CHECK (pengajuan_id IN (SELECT id FROM pengajuan));

GRANT SELECT, INSERT ON pengajuan_dokumen TO jb_app;

-- ---------- 3. Tabel verifikasi (Riwayat Verifikasi Terstruktur) ----------
CREATE TABLE IF NOT EXISTS verifikasi (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengajuan_id  uuid NOT NULL REFERENCES pengajuan(id) ON DELETE CASCADE,
  tahap         text NOT NULL CHECK (tahap IN ('KECAMATAN','KEMENSOS')),
  verified_by   uuid NOT NULL REFERENCES app_user(id),
  status        text NOT NULL CHECK (status IN ('VERIFIED','REJECTED')),
  catatan       text,
  verified_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_verifikasi_pengajuan ON verifikasi(pengajuan_id, verified_at DESC);

-- Backfill riwayat verifikasi untuk pengajuan yang sudah ada sebelum migrasi 07 (tanpa mutasi audit_log lama)
INSERT INTO verifikasi(pengajuan_id, tahap, verified_by, status, catatan, verified_at)
SELECT p.id, 'KECAMATAN', p.verified_kec_by, 'VERIFIED', 'Verifikasi lapangan kecamatan (backfill v1.2)', p.created_at
  FROM pengajuan p
 WHERE p.verified_kec_by IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM verifikasi v WHERE v.pengajuan_id = p.id AND v.tahap = 'KECAMATAN' AND v.status = 'VERIFIED');

INSERT INTO verifikasi(pengajuan_id, tahap, verified_by, status, catatan, verified_at)
SELECT p.id, 'KEMENSOS', p.verified_by, 'VERIFIED', 'Verifikasi Kemensos (backfill v1.2)', p.updated_at
  FROM pengajuan p
 WHERE p.verified_by IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM verifikasi v WHERE v.pengajuan_id = p.id AND v.tahap = 'KEMENSOS' AND v.status = 'VERIFIED');

INSERT INTO verifikasi(pengajuan_id, tahap, verified_by, status, catatan, verified_at)
SELECT p.id,
       CASE WHEN p.batch_id IS NOT NULL AND p.verified_by IS NULL THEN 'KEMENSOS'
            WHEN p.verified_kec_by IS NOT NULL THEN 'KEMENSOS'
            ELSE 'KECAMATAN' END,
       coalesce(
         p.verified_by,
         p.verified_kec_by,
         (SELECT id FROM app_user WHERE role = 'KEC_KASI' ORDER BY created_at LIMIT 1),
         p.created_by
       ),
       'REJECTED',
       p.catatan_tolak,
       p.updated_at
  FROM pengajuan p
 WHERE p.status = 'REJECTED'
   AND NOT EXISTS (SELECT 1 FROM verifikasi v WHERE v.pengajuan_id = p.id AND v.status = 'REJECTED');

CREATE OR REPLACE FUNCTION fn_verifikasi_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'VERIFIKASI_IMMUTABLE: catatan verifikasi tidak boleh diubah atau dihapus' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.verifikasi_sync', true) <> '1' AND NEW.verified_by <> fn_actor() THEN
    RAISE EXCEPTION 'ACTOR_MISMATCH: verified_by harus pengguna aktif' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_verifikasi_00_ctx ON verifikasi;
CREATE TRIGGER trg_verifikasi_00_ctx BEFORE INSERT OR UPDATE ON verifikasi
  FOR EACH ROW EXECUTE FUNCTION fn_require_audit_context();

DROP TRIGGER IF EXISTS trg_verifikasi_10_guard ON verifikasi;
CREATE TRIGGER trg_verifikasi_10_guard BEFORE INSERT OR UPDATE OR DELETE ON verifikasi
  FOR EACH ROW EXECUTE FUNCTION fn_verifikasi_guard();

DROP TRIGGER IF EXISTS trg_verifikasi_zz_audit ON verifikasi;
CREATE TRIGGER trg_verifikasi_zz_audit AFTER INSERT OR UPDATE OR DELETE ON verifikasi
  FOR EACH ROW EXECUTE FUNCTION fn_audit_row();

ALTER TABLE verifikasi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS verifikasi_select ON verifikasi;
CREATE POLICY verifikasi_select ON verifikasi FOR SELECT TO jb_app
  USING (pengajuan_id IN (SELECT id FROM pengajuan));
DROP POLICY IF EXISTS verifikasi_insert ON verifikasi;
CREATE POLICY verifikasi_insert ON verifikasi FOR INSERT TO jb_app
  WITH CHECK (pengajuan_id IN (SELECT id FROM pengajuan));

GRANT SELECT, INSERT ON verifikasi TO jb_app;

CREATE OR REPLACE FUNCTION fn_sync_verifikasi_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_tahap text; v_actor uuid; v_status text; v_catatan text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;

  IF NEW.status = 'VERIFIED_KEC' THEN
    v_tahap := 'KECAMATAN';
    v_actor := coalesce(NEW.verified_kec_by, fn_actor());
    v_status := 'VERIFIED';
    v_catatan := 'Lolos verifikasi lapangan kecamatan';
  ELSIF NEW.status = 'VERIFIED' THEN
    v_tahap := 'KEMENSOS';
    v_actor := coalesce(NEW.verified_by, fn_actor());
    v_status := 'VERIFIED';
    v_catatan := 'Lolos verifikasi Kemensos';
  ELSIF NEW.status = 'REJECTED' THEN
    v_tahap := CASE WHEN OLD.status IN ('SUBMITTED','VERIFIED_KEC') THEN 'KECAMATAN' ELSE 'KEMENSOS' END;
    v_actor := fn_actor();
    v_status := 'REJECTED';
    v_catatan := NEW.catatan_tolak;
  ELSE
    RETURN NULL;
  END IF;

  PERFORM set_config('app.verifikasi_sync', '1', true);
  INSERT INTO verifikasi(pengajuan_id, tahap, verified_by, status, catatan, verified_at)
  VALUES (NEW.id, v_tahap, v_actor, v_status, v_catatan, clock_timestamp());
  PERFORM set_config('app.verifikasi_sync', '', true);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_pengajuan_30_sync_verifikasi ON pengajuan;
CREATE TRIGGER trg_pengajuan_30_sync_verifikasi AFTER UPDATE OF status ON pengajuan
  FOR EACH ROW EXECUTE FUNCTION fn_sync_verifikasi_history();

-- ---------- 4. Batch Rekap: nomor RKP-YYYY-NNNN, approved_by/at & batch_rekap_item ----------
CREATE SEQUENCE IF NOT EXISTS seq_no_batch;
GRANT USAGE ON SEQUENCE seq_no_batch TO jb_app;

ALTER TABLE batch_rekap
  ADD COLUMN IF NOT EXISTS nomor text,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES app_user(id),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

ALTER TABLE batch_rekap DISABLE TRIGGER USER;
UPDATE batch_rekap
   SET nomor = 'RKP-' || to_char(created_at, 'YYYY') || '-' || lpad(nextval('seq_no_batch')::text, 4, '0')
 WHERE nomor IS NULL;
ALTER TABLE batch_rekap ENABLE TRIGGER USER;

ALTER TABLE batch_rekap
  ALTER COLUMN nomor SET DEFAULT ('RKP-' || to_char(now(),'YYYY') || '-' || lpad(nextval('seq_no_batch')::text, 4, '0')),
  ALTER COLUMN nomor SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batch_rekap_nomor_key') THEN
    ALTER TABLE batch_rekap ADD CONSTRAINT batch_rekap_nomor_key UNIQUE (nomor);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS batch_rekap_item (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id      uuid NOT NULL REFERENCES batch_rekap(id) ON DELETE CASCADE,
  pengajuan_id  uuid NOT NULL REFERENCES pengajuan(id) ON DELETE CASCADE,
  added_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, pengajuan_id)
);
CREATE INDEX IF NOT EXISTS ix_batch_item_pengajuan ON batch_rekap_item(pengajuan_id);

INSERT INTO batch_rekap_item(batch_id, pengajuan_id, added_at)
SELECT p.batch_id, p.id, p.updated_at
  FROM pengajuan p
 WHERE p.batch_id IS NOT NULL
ON CONFLICT (batch_id, pengajuan_id) DO NOTHING;

CREATE OR REPLACE FUNCTION fn_sync_batch_rekap_item() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.batch_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
    INSERT INTO batch_rekap_item(batch_id, pengajuan_id)
    VALUES (NEW.batch_id, NEW.id)
    ON CONFLICT (batch_id, pengajuan_id) DO NOTHING;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_pengajuan_35_sync_batch_item ON pengajuan;
CREATE TRIGGER trg_pengajuan_35_sync_batch_item AFTER INSERT OR UPDATE OF batch_id ON pengajuan
  FOR EACH ROW EXECUTE FUNCTION fn_sync_batch_rekap_item();

ALTER TABLE batch_rekap_item ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS batch_item_select ON batch_rekap_item;
CREATE POLICY batch_item_select ON batch_rekap_item FOR SELECT TO jb_app
  USING (batch_id IN (SELECT id FROM batch_rekap));
GRANT SELECT ON batch_rekap_item TO jb_app;

-- ---------- 5. Audit Log Metadata (changed_columns, ip_address, session_id) ----------
ALTER TABLE audit_log
  ADD COLUMN IF NOT EXISTS changed_columns text[],
  ADD COLUMN IF NOT EXISTS ip_address inet,
  ADD COLUMN IF NOT EXISTS session_id text;

CREATE OR REPLACE FUNCTION fn_audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_prev text;
  v_at timestamptz := clock_timestamp();
  v_old jsonb;
  v_new jsonb;
  v_rec text;
  v_uid uuid := fn_actor();
  v_cols text[];
  v_ip inet;
  v_sid text;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW); END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(key ORDER BY key) INTO v_cols
      FROM jsonb_each(v_old) o
     WHERE o.value IS DISTINCT FROM (v_new -> o.key);
  END IF;

  BEGIN
    v_ip := nullif(trim(current_setting('app.ip', true)), '')::inet;
  EXCEPTION WHEN others THEN
    v_ip := NULL;
  END;
  v_sid := nullif(trim(current_setting('app.session_id', true)), '');

  v_rec := coalesce(v_new->>'id', v_old->>'id', v_new->>'key', v_old->>'key');
  PERFORM pg_advisory_xact_lock(7770001);
  SELECT row_hash INTO v_prev FROM audit_log ORDER BY id DESC LIMIT 1;
  v_prev := coalesce(v_prev, repeat('0', 64));

  INSERT INTO audit_log(at, user_id, tabel, record_id, aksi, data_lama, data_baru, prev_hash, row_hash,
                        changed_columns, ip_address, session_id)
  VALUES (v_at, v_uid, TG_TABLE_NAME, v_rec, TG_OP, v_old, v_new, v_prev,
          fn_audit_hash(v_prev, v_at, v_uid, TG_TABLE_NAME, v_rec, TG_OP, v_old, v_new),
          v_cols, v_ip, v_sid);
  RETURN NULL;
END $$;

-- ---------- 6. Penyaluran (tanggal_sp2d, received_at + guard ketat + sync trigger) ----------
ALTER TABLE penyaluran
  ADD COLUMN IF NOT EXISTS tanggal_sp2d date,
  ADD COLUMN IF NOT EXISTS received_at timestamptz;

ALTER TABLE penyaluran DISABLE TRIGGER USER;
UPDATE penyaluran py
   SET tanggal_sp2d = coalesce(py.tanggal_sp2d, py.created_at::date),
       received_at = CASE
         WHEN py.received_at IS NOT NULL THEN py.received_at
         WHEN EXISTS (SELECT 1 FROM pengajuan p WHERE p.id = py.pengajuan_id AND p.status = 'RECEIVED')
           THEN (SELECT p.updated_at FROM pengajuan p WHERE p.id = py.pengajuan_id)
         ELSE NULL
       END;
ALTER TABLE penyaluran ENABLE TRIGGER USER;

ALTER TABLE penyaluran
  ALTER COLUMN tanggal_sp2d SET DEFAULT CURRENT_DATE,
  ALTER COLUMN tanggal_sp2d SET NOT NULL;

CREATE OR REPLACE FUNCTION fn_penyaluran_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a uuid := fn_actor(); p pengajuan;
BEGIN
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
  IF NEW.nilai <> p.nilai_disetujui THEN
    RAISE EXCEPTION 'NILAI_TIDAK_SESUAI: nilai harus = nilai_disetujui' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_sync_penyaluran_received() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.status = 'RECEIVED' AND OLD.status = 'DISBURSED' THEN
    PERFORM set_config('app.penyaluran_receive', NEW.id::text, true);
    UPDATE penyaluran SET received_at = clock_timestamp()
     WHERE pengajuan_id = NEW.id AND received_at IS NULL;
    PERFORM set_config('app.penyaluran_receive', '', true);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_pengajuan_40_sync_received ON pengajuan;
CREATE TRIGGER trg_pengajuan_40_sync_received AFTER UPDATE OF status ON pengajuan
  FOR EACH ROW EXECUTE FUNCTION fn_sync_penyaluran_received();

-- ---------- 7. Trigger Real-Time Anomali: Verifikasi Cepat (< 5 menit) ----------
CREATE OR REPLACE FUNCTION fn_auto_anomaly_cepat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_detik numeric;
BEGIN
  IF OLD.status = 'SUBMITTED' AND NEW.status = 'VERIFIED_KEC' THEN
    v_detik := EXTRACT(EPOCH FROM (clock_timestamp() - NEW.created_at));
    IF v_detik < 300 AND NOT EXISTS (
      SELECT 1 FROM anomaly_alert
       WHERE tipe = 'VERIFIKASI_CEPAT' AND pengajuan_id = NEW.id AND status IN ('OPEN','IN_REVIEW')
    ) THEN
      INSERT INTO anomaly_alert(tipe, severity, status, pengajuan_id, detail)
      VALUES (
        'VERIFIKASI_CEPAT',
        'MEDIUM',
        'OPEN',
        NEW.id,
        format('Verifikasi kecamatan diselesaikan dalam %s detik (< 5 menit) oleh user %s.', round(greatest(v_detik, 0)), coalesce(NEW.verified_kec_by, fn_actor()))
      );
    END IF;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_pengajuan_25_fast_anomaly ON pengajuan;
CREATE TRIGGER trg_pengajuan_25_fast_anomaly AFTER UPDATE OF status ON pengajuan
  FOR EACH ROW EXECUTE FUNCTION fn_auto_anomaly_cepat();

-- ---------- 8. 3 SQL Views Analitik (security_invoker = true -> patuh RLS) ----------
CREATE OR REPLACE VIEW v_pengajuan_summary
WITH (security_invoker = true) AS
SELECT
  kc.nama AS kecamatan,
  p.status,
  count(*)::int AS jumlah,
  coalesce(sum(coalesce(p.nilai_disetujui, p.nilai_diajukan)), 0) AS total_nilai
FROM pengajuan p
JOIN kelurahan k ON k.id = p.kelurahan_id
JOIN kecamatan kc ON kc.id = k.kecamatan_id
GROUP BY kc.nama, p.status;

CREATE OR REPLACE VIEW v_audit_recent
WITH (security_invoker = true) AS
SELECT
  a.id AS audit_id,
  a.tabel,
  a.record_id,
  a.aksi,
  a.changed_columns,
  a.at,
  a.ip_address,
  a.session_id,
  a.prev_hash,
  a.row_hash,
  u.username AS actor_username,
  u.role AS actor_role
FROM audit_log a
LEFT JOIN app_user u ON u.id = a.user_id
ORDER BY a.id DESC
LIMIT 100;

CREATE OR REPLACE VIEW v_anomaly_open
WITH (security_invoker = true) AS
SELECT
  al.id,
  al.tipe,
  al.severity,
  al.detail,
  al.created_at,
  p.no_pengajuan,
  p.status AS pengajuan_status,
  kc.nama AS kecamatan
FROM anomaly_alert al
LEFT JOIN pengajuan p ON p.id = al.pengajuan_id
LEFT JOIN kelurahan k ON k.id = p.kelurahan_id
LEFT JOIN kecamatan kc ON kc.id = k.kecamatan_id
WHERE al.status = 'OPEN';

GRANT SELECT ON v_pengajuan_summary, v_audit_recent, v_anomaly_open TO jb_app;
