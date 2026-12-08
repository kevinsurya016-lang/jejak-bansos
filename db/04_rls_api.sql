-- =============================================================================
-- 04_rls_api.sql — RLS, fungsi API publik, dan hak akses jb_app
-- RLS TIDAK di-FORCE: owner (migrasi & fungsi SECURITY DEFINER) melewati RLS;
-- jb_app (non-owner) SELALU terkena RLS. Aplikasi tidak pernah konek sebagai owner.
-- =============================================================================

ALTER TABLE pengajuan   ENABLE ROW LEVEL SECURITY;
ALTER TABLE warga       ENABLE ROW LEVEL SECURITY;
ALTER TABLE batch_rekap ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log   ENABLE ROW LEVEL SECURITY;
ALTER TABLE reversal    ENABLE ROW LEVEL SECURITY;
ALTER TABLE penyaluran  ENABLE ROW LEVEL SECURITY;
ALTER TABLE anomaly_alert ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION fn_actor_warga_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM warga WHERE user_id = fn_actor_soft()
$$;

CREATE FUNCTION fn_kel_in_actor_kec(p_kel integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM kelurahan WHERE id = p_kel AND kecamatan_id = fn_actor_kec())
$$;

-- PENGAJUAN
CREATE POLICY pengajuan_select ON pengajuan FOR SELECT TO jb_app USING (
  CASE fn_actor_role()
    WHEN 'MASYARAKAT'  THEN warga_id IN (SELECT fn_actor_warga_ids())
    WHEN 'KEC_OPERATOR' THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEC_KASI'     THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEMOS_VERIFIKATOR' THEN status NOT IN ('SUBMITTED','VERIFIED_KEC','IN_BATCH')
    WHEN 'KEMOS_APPROVER'    THEN status NOT IN ('SUBMITTED','VERIFIED_KEC','IN_BATCH')
    WHEN 'KEMOS_BENDAHARA'   THEN status NOT IN ('SUBMITTED','VERIFIED_KEC','IN_BATCH')
    WHEN 'KOMDIGI_AUDITOR'   THEN true
    WHEN 'KOMDIGI_ADMIN'     THEN true
    ELSE false END);
CREATE POLICY pengajuan_insert ON pengajuan FOR INSERT TO jb_app WITH CHECK (true);
CREATE POLICY pengajuan_update ON pengajuan FOR UPDATE TO jb_app USING (
  CASE fn_actor_role()
    WHEN 'KEC_OPERATOR' THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEC_KASI'     THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEMOS_VERIFIKATOR' THEN true WHEN 'KEMOS_APPROVER' THEN true WHEN 'KEMOS_BENDAHARA' THEN true
    WHEN 'KOMDIGI_ADMIN' THEN true
    ELSE false END) WITH CHECK (true);

-- WARGA
CREATE POLICY warga_select ON warga FOR SELECT TO jb_app USING (
  CASE fn_actor_role()
    WHEN 'MASYARAKAT'  THEN user_id = fn_actor_soft()
    WHEN 'KEC_OPERATOR' THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEC_KASI'     THEN fn_kel_in_actor_kec(kelurahan_id)
    WHEN 'KEMOS_VERIFIKATOR' THEN true WHEN 'KEMOS_APPROVER' THEN true WHEN 'KEMOS_BENDAHARA' THEN true
    WHEN 'KOMDIGI_AUDITOR' THEN true WHEN 'KOMDIGI_ADMIN' THEN true
    ELSE false END);
CREATE POLICY warga_insert ON warga FOR INSERT TO jb_app WITH CHECK (true);

-- BATCH
CREATE POLICY batch_select ON batch_rekap FOR SELECT TO jb_app USING (
  CASE fn_actor_role()
    WHEN 'KEC_OPERATOR' THEN kecamatan_id = fn_actor_kec()
    WHEN 'KEC_KASI'     THEN kecamatan_id = fn_actor_kec()
    WHEN 'KEMOS_VERIFIKATOR' THEN status = 'SUBMITTED' WHEN 'KEMOS_APPROVER' THEN status = 'SUBMITTED'
    WHEN 'KOMDIGI_AUDITOR' THEN true WHEN 'KOMDIGI_ADMIN' THEN true
    ELSE false END);
CREATE POLICY batch_insert ON batch_rekap FOR INSERT TO jb_app WITH CHECK (true);
CREATE POLICY batch_update ON batch_rekap FOR UPDATE TO jb_app USING (kecamatan_id = fn_actor_kec()) WITH CHECK (true);

-- AUDIT, REVERSAL, PENYALURAN, ANOMALY
CREATE POLICY audit_select ON audit_log FOR SELECT TO jb_app USING (fn_actor_role() IN ('KOMDIGI_AUDITOR','KOMDIGI_ADMIN'));
CREATE POLICY reversal_select ON reversal FOR SELECT TO jb_app USING (fn_actor_role() IN ('KEMOS_APPROVER','KOMDIGI_ADMIN','KOMDIGI_AUDITOR','KEC_KASI'));
CREATE POLICY reversal_insert ON reversal FOR INSERT TO jb_app WITH CHECK (true);
CREATE POLICY reversal_update ON reversal FOR UPDATE TO jb_app USING (fn_actor_role() IN ('KEMOS_APPROVER','KOMDIGI_ADMIN')) WITH CHECK (true);
CREATE POLICY penyaluran_select ON penyaluran FOR SELECT TO jb_app USING (fn_actor_role() IN ('KEMOS_VERIFIKATOR','KEMOS_APPROVER','KEMOS_BENDAHARA','KOMDIGI_AUDITOR','KOMDIGI_ADMIN'));
CREATE POLICY penyaluran_insert ON penyaluran FOR INSERT TO jb_app WITH CHECK (true);
CREATE POLICY anomaly_select ON anomaly_alert FOR SELECT TO jb_app USING (fn_actor_role() IN ('KOMDIGI_AUDITOR','KOMDIGI_ADMIN'));
CREATE POLICY anomaly_update ON anomaly_alert FOR UPDATE TO jb_app USING (fn_actor_role() IN ('KOMDIGI_AUDITOR','KOMDIGI_ADMIN')) WITH CHECK (true);

-- ---------- API publik (tanpa sesi) ----------
CREATE FUNCTION api_rate_limit(p_bucket text, p_max int, p_window_s int) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE w timestamptz := to_timestamp(floor(extract(epoch FROM now()) / p_window_s) * p_window_s); h int;
BEGIN
  DELETE FROM rate_limit WHERE window_start < now() - interval '1 day';
  INSERT INTO rate_limit(bucket, window_start) VALUES (p_bucket, w)
  ON CONFLICT (bucket, window_start) DO UPDATE SET hits = rate_limit.hits + 1
  RETURNING hits INTO h;
  RETURN h <= p_max;
END $$;

CREATE FUNCTION api_lacak(p_no text, p_nik_hmac text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; tl jsonb;
BEGIN
  SELECT p.id, p.no_pengajuan, p.status, p.nilai_disetujui, p.created_at, pr.nama AS program, k.nama AS kelurahan, kc.nama AS kecamatan
    INTO r FROM pengajuan p
    JOIN warga w ON w.id = p.warga_id
    JOIN program_bansos pr ON pr.id = p.program_id
    JOIN kelurahan k ON k.id = p.kelurahan_id
    JOIN kecamatan kc ON kc.id = k.kecamatan_id
   WHERE p.no_pengajuan = upper(trim(p_no)) AND w.nik_hmac = p_nik_hmac;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('status', st, 'at', at) ORDER BY id), '[]'::jsonb) INTO tl FROM (
    SELECT id, at, data_baru->>'status' AS st FROM audit_log
     WHERE tabel = 'pengajuan' AND record_id = r.id::text
       AND (aksi = 'INSERT' OR data_lama->>'status' IS DISTINCT FROM data_baru->>'status')) s;
  RETURN jsonb_build_object('no_pengajuan', r.no_pengajuan, 'status', r.status, 'program', r.program,
    'kelurahan', r.kelurahan, 'kecamatan', r.kecamatan, 'diajukan_pada', r.created_at,
    'nilai_disetujui', CASE WHEN r.status IN ('APPROVED','DISBURSED','RECEIVED') THEN r.nilai_disetujui END,
    'riwayat', tl);
END $$;

-- Statistik transparansi publik: agregat murni, tanpa data pribadi, sel kecil disamarkan.
CREATE FUNCTION api_stats_public() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'total_pengajuan', (SELECT count(*) FROM pengajuan),
    'total_disalurkan', (SELECT coalesce(sum(nilai),0) FROM penyaluran),
    'jumlah_penyaluran', (SELECT count(*) FROM penyaluran),
    'per_status', (SELECT coalesce(jsonb_object_agg(status, c), '{}'::jsonb) FROM (SELECT status, count(*) c FROM pengajuan GROUP BY status) s),
    'per_program', (SELECT coalesce(jsonb_agg(jsonb_build_object('program', pr.nama, 'jumlah', x.c, 'nilai', x.n) ORDER BY pr.nama), '[]'::jsonb)
       FROM program_bansos pr LEFT JOIN LATERAL (
         SELECT count(*) c, coalesce(sum(CASE WHEN p.status IN ('DISBURSED','RECEIVED') THEN p.nilai_disetujui END),0) n
           FROM pengajuan p WHERE p.program_id = pr.id) x ON true),
    'per_kecamatan', (SELECT coalesce(jsonb_agg(jsonb_build_object('kecamatan', kc.nama, 'jumlah', x.c) ORDER BY kc.nama), '[]'::jsonb)
       FROM kecamatan kc LEFT JOIN LATERAL (
         SELECT count(*) c FROM pengajuan p JOIN kelurahan k ON k.id = p.kelurahan_id WHERE k.kecamatan_id = kc.id) x ON true),
    'audit_entries', (SELECT count(*) FROM audit_log),
    'dibuat', now())
$$;

-- ---------- Hak akses jb_app ----------
GRANT SELECT ON kecamatan, kelurahan, program_bansos, program_exclusion, system_config TO jb_app;
GRANT SELECT, INSERT ON warga, pengajuan, batch_rekap, penyaluran, reversal TO jb_app;
GRANT UPDATE ON pengajuan, batch_rekap, reversal TO jb_app;
GRANT SELECT, UPDATE ON anomaly_alert TO jb_app;
GRANT SELECT ON audit_log TO jb_app;
GRANT SELECT ON app_user TO jb_app;
GRANT UPDATE (failed_attempts, locked_until) ON app_user TO jb_app;
GRANT INSERT, DELETE, SELECT ON app_session TO jb_app;
GRANT USAGE ON SEQUENCE seq_no_pengajuan TO jb_app;
GRANT EXECUTE ON FUNCTION fn_apply_reversal(uuid), fn_verify_audit_chain(), api_rate_limit(text,int,int),
  api_lacak(text,text), api_stats_public() TO jb_app;
-- Fungsi helper/guard/trigger TIDAK di-grant ke jb_app (trigger tetap jalan sebagai pemanggil
-- hanya jika fungsi dapat dieksekusi; karena itu beri EXECUTE ke jb_app untuk fungsi yang dipakai trigger/RLS):
GRANT EXECUTE ON FUNCTION fn_actor(), fn_actor_soft(), fn_actor_role(), fn_actor_kec(), fn_role_of(uuid),
  fn_threshold(), fn_actor_warga_ids(), fn_kel_in_actor_kec(integer), fn_require_audit_context(),
  fn_audit_hash(text,timestamptz,uuid,text,text,text,jsonb,jsonb) TO jb_app;
