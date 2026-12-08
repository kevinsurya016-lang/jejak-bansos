-- =============================================================================
-- 02_tables.sql — Tabel inti (dijalankan sebagai jb_owner)
-- NIK TIDAK pernah disimpan plain: nik_enc (AES-256-GCM di aplikasi, kunci di
-- luar DB) + nik_hmac (blind index HMAC-SHA256 untuk cek duplikat/pencarian).
-- =============================================================================

CREATE TABLE kecamatan (
  id    smallserial PRIMARY KEY,
  kode  text NOT NULL UNIQUE,
  nama  text NOT NULL
);

CREATE TABLE kelurahan (
  id           serial PRIMARY KEY,
  kecamatan_id smallint NOT NULL REFERENCES kecamatan(id),
  kode         text NOT NULL UNIQUE,
  nama         text NOT NULL
);

CREATE TABLE program_bansos (
  id            smallserial PRIMARY KEY,
  kode          text NOT NULL UNIQUE,
  nama          text NOT NULL,
  nilai_default numeric(14,2) NOT NULL CHECK (nilai_default > 0),
  aktif         boolean NOT NULL DEFAULT true
);

-- Matriks eksklusi program (keputusan Q2): pasangan yang DILARANG digabung.
CREATE TABLE program_exclusion (
  program_a smallint NOT NULL REFERENCES program_bansos(id),
  program_b smallint NOT NULL REFERENCES program_bansos(id),
  PRIMARY KEY (program_a, program_b),
  CHECK (program_a < program_b)
);

CREATE TABLE system_config (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_user (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username        text NOT NULL UNIQUE CHECK (username = lower(username)),
  password_hash   text NOT NULL,
  nama            text NOT NULL,
  role            role_code NOT NULL,
  kecamatan_id    smallint REFERENCES kecamatan(id),
  aktif           boolean NOT NULL DEFAULT true,
  failed_attempts int NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_kec_role CHECK (
    (role IN ('KEC_OPERATOR','KEC_KASI')) = (kecamatan_id IS NOT NULL)
  )
);

CREATE TABLE app_session (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES app_user(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  ip         text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_session_user ON app_session(user_id);

CREATE TABLE warga (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid UNIQUE REFERENCES app_user(id),
  nik_enc      text NOT NULL,
  nik_hmac     text NOT NULL UNIQUE,
  nik_last4    char(4) NOT NULL,
  nama         text NOT NULL,
  kelurahan_id integer NOT NULL REFERENCES kelurahan(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_warga_nama_trgm ON warga USING gin (nama gin_trgm_ops);

CREATE TABLE batch_rekap (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kecamatan_id smallint NOT NULL REFERENCES kecamatan(id),
  status       status_batch NOT NULL DEFAULT 'DRAFT',
  created_by   uuid NOT NULL REFERENCES app_user(id),
  submitted_by uuid REFERENCES app_user(id),
  submitted_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_batch_4eyes CHECK (submitted_by IS NULL OR submitted_by <> created_by),
  CONSTRAINT chk_batch_submit CHECK ((status = 'SUBMITTED') = (submitted_by IS NOT NULL))
);

CREATE SEQUENCE seq_no_pengajuan;

CREATE TABLE pengajuan (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no_pengajuan     text NOT NULL UNIQUE
                   DEFAULT ('BNS-' || to_char(now(),'YYYY') || '-' || lpad(nextval('seq_no_pengajuan')::text, 6, '0')),
  warga_id         uuid NOT NULL REFERENCES warga(id),
  program_id       smallint NOT NULL REFERENCES program_bansos(id),
  kelurahan_id     integer NOT NULL REFERENCES kelurahan(id),
  alasan           text NOT NULL CHECK (length(alasan) BETWEEN 10 AND 1000),
  nilai_diajukan   numeric(14,2) NOT NULL CHECK (nilai_diajukan > 0),
  nilai_disetujui  numeric(14,2) CHECK (nilai_disetujui > 0),
  status           status_pengajuan NOT NULL DEFAULT 'SUBMITTED',
  batch_id         uuid REFERENCES batch_rekap(id),
  created_by       uuid NOT NULL REFERENCES app_user(id),
  verified_kec_by  uuid REFERENCES app_user(id),
  verified_by      uuid REFERENCES app_user(id),
  approved_by      uuid REFERENCES app_user(id),
  co_approved_by   uuid REFERENCES app_user(id),
  catatan_tolak    text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- Pemisahan tugas (temuan H2): satu orang tidak boleh memegang dua peran.
  CONSTRAINT chk_sod_verifier CHECK (verified_by IS NULL OR verified_by <> created_by),
  CONSTRAINT chk_sod_approver CHECK (approved_by IS NULL OR (approved_by <> created_by AND approved_by IS DISTINCT FROM verified_by)),
  CONSTRAINT chk_sod_coapprover CHECK (co_approved_by IS NULL OR (co_approved_by <> created_by AND co_approved_by IS DISTINCT FROM approved_by AND co_approved_by IS DISTINCT FROM verified_by))
);
CREATE INDEX ix_pengajuan_status ON pengajuan(status);
CREATE INDEX ix_pengajuan_warga ON pengajuan(warga_id);
CREATE INDEX ix_pengajuan_kel ON pengajuan(kelurahan_id);

CREATE TABLE penyaluran (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengajuan_id    uuid NOT NULL UNIQUE REFERENCES pengajuan(id),
  idempotency_key text NOT NULL UNIQUE,
  nilai           numeric(14,2) NOT NULL CHECK (nilai > 0),
  metode          metode_penyaluran NOT NULL,
  no_sp2d         text NOT NULL UNIQUE,
  executed_by     uuid NOT NULL REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reversal (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengajuan_id    uuid NOT NULL REFERENCES pengajuan(id),
  jenis           jenis_reversal NOT NULL,
  nilai_baru      numeric(14,2) CHECK (nilai_baru > 0),
  alasan          text NOT NULL CHECK (length(alasan) >= 20),
  status          status_reversal NOT NULL DEFAULT 'PENDING',
  requested_by    uuid NOT NULL REFERENCES app_user(id),
  approved_by     uuid REFERENCES app_user(id),
  co_approved_by  uuid REFERENCES app_user(id),
  applied_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_reversal_nilai CHECK ((jenis = 'KOREKSI_NILAI') = (nilai_baru IS NOT NULL)),
  CONSTRAINT chk_reversal_approver CHECK (approved_by IS NULL OR approved_by <> requested_by),
  CONSTRAINT chk_reversal_coapprover CHECK (co_approved_by IS NULL OR (co_approved_by <> requested_by AND co_approved_by IS DISTINCT FROM approved_by)),
  CONSTRAINT chk_reversal_status CHECK (
    status <> 'APPROVED' OR (approved_by IS NOT NULL AND co_approved_by IS NOT NULL)
  )
);

CREATE TABLE anomaly_alert (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipe         text NOT NULL,
  severity     anomaly_severity NOT NULL,
  status       anomaly_status NOT NULL DEFAULT 'OPEN',
  pengajuan_id uuid REFERENCES pengajuan(id),
  detail       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_by    uuid REFERENCES app_user(id),
  closed_at    timestamptz
);

-- Audit log append-only dengan hash-chain (temuan C2).
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  user_id     uuid NOT NULL,
  tabel       text NOT NULL,
  record_id   text NOT NULL,
  aksi        text NOT NULL,
  data_lama   jsonb,
  data_baru   jsonb,
  prev_hash   text NOT NULL,
  row_hash    text NOT NULL
);
CREATE INDEX ix_audit_tabel ON audit_log(tabel, record_id);

-- Throttle endpoint publik (rate limit berbasis DB, aman multi-instance — H1).
CREATE TABLE rate_limit (
  bucket       text NOT NULL,
  window_start timestamptz NOT NULL,
  hits         int NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);
