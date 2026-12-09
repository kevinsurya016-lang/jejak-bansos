-- 09_audit_hash_builtin.sql
-- Pakai fungsi built-in core PostgreSQL pg_catalog.sha256(convert_to(..., 'UTF8'))
-- menggantikan digest(..., 'sha256') dari ekstensi pgcrypto.dll, sehingga rantai audit
-- menghasilkan byte SHA-256 yang identik 100% tanpa bergantung pada DLL ekstensi eksternal.

CREATE OR REPLACE FUNCTION fn_audit_hash(
  p_prev text, p_at timestamptz, p_user uuid, p_tabel text,
  p_rec text, p_aksi text, p_old jsonb, p_new jsonb
) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT encode(
    pg_catalog.sha256(
      convert_to(
        p_prev || '|' || to_char(p_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
        p_user::text || '|' || p_tabel || '|' || p_rec || '|' || p_aksi || '|' ||
        coalesce(p_old::text,'') || '|' || coalesce(p_new::text,''),
        'UTF8'
      )
    ),
    'hex'
  )
$$;

GRANT EXECUTE ON FUNCTION fn_audit_hash(text,timestamptz,uuid,text,text,text,jsonb,jsonb) TO jb_app;
