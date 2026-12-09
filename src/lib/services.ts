import { createHash, randomBytes } from "node:crypto";
import { q, withUser } from "./db";
import { hashPassword, maskNik, nikDecrypt, nikEncrypt, nikHmac, validNik } from "./crypto";

// Semua mutasi lewat withUser() -> trigger audit/guard/RLS di DB aktif.
// Seluruh query memakai parameter terikat (zero string interpolation pada klausa SQL).

export type Pengajuan = {
  id: string; no_pengajuan: string; status: string; program: string; program_id: number;
  kelurahan: string; kecamatan: string; kota_kab: string; provinsi: string; nama: string; nik_enc: string; alasan: string;
  nilai_diajukan: string; nilai_disetujui: string | null; batch_id: string | null;
  approved_by: string | null; co_approved_by: string | null;
  approver_nama: string | null; co_approver_nama: string | null; verifikator_nama: string | null;
  created_at: Date; updated_at: Date; catatan_tolak: string | null;
};

export type PengajuanFilter = {
  statusIn?: string[];
  status?: string;
  search?: string;
  programId?: number;
  limit?: number;
  offset?: number;
};

const SELECT_PENGAJUAN = `
  SELECT p.id, p.no_pengajuan, p.status, pr.nama AS program, p.program_id,
         k.nama AS kelurahan, kc.nama AS kecamatan, kk.nama AS kota_kab, pv.nama AS provinsi,
         w.nama, w.nik_enc, p.alasan, p.nilai_diajukan, p.nilai_disetujui, p.batch_id,
         p.approved_by, p.co_approved_by,
         ua.nama AS approver_nama, uca.nama AS co_approver_nama, uv.nama AS verifikator_nama,
         p.created_at, p.updated_at, p.catatan_tolak
    FROM pengajuan p
    JOIN warga w ON w.id = p.warga_id
    JOIN program_bansos pr ON pr.id = p.program_id
    JOIN kelurahan k ON k.id = p.kelurahan_id
    JOIN kecamatan kc ON kc.id = k.kecamatan_id
    JOIN kota_kab kk ON kk.id = kc.kota_kab_id
    JOIN provinsi pv ON pv.id = kk.provinsi_id
    LEFT JOIN app_user ua ON ua.id = p.approved_by
    LEFT JOIN app_user uca ON uca.id = p.co_approved_by
    LEFT JOIN app_user uv ON uv.id = p.verified_by`;

export function viewNik(row: { nik_enc: string }, reveal = true) {
  const nik = nikDecrypt(row.nik_enc);
  return reveal ? nik : maskNik(nik);
}

export async function getThreshold(): Promise<number> {
  const r = await q<{ t: string }>("SELECT fn_threshold() AS t");
  return Number(r.rows[0].t);
}

export function listPengajuan(uid: string, filter: PengajuanFilter = {}) {
  const limit = Math.min(200, Math.max(1, filter.limit ?? 100));
  const offset = Math.max(0, filter.offset ?? 0);
  const conds: string[] = [];
  const params: unknown[] = [];

  if (filter.status) {
    params.push(filter.status);
    conds.push(`p.status = $${params.length}::status_pengajuan`);
  }
  if (filter.statusIn?.length) {
    params.push(filter.statusIn);
    conds.push(`p.status = ANY($${params.length}::status_pengajuan[])`);
  }
  if (filter.programId) {
    params.push(filter.programId);
    conds.push(`p.program_id = $${params.length}`);
  }
  if (filter.search?.trim()) {
    params.push(`%${filter.search.trim()}%`);
    conds.push(`(p.no_pengajuan ILIKE $${params.length} OR w.nama ILIKE $${params.length} OR k.nama ILIKE $${params.length})`);
  }

  params.push(limit, offset);
  const whereClause = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
  return withUser(
    uid,
    async (c) =>
      (await c.query<Pengajuan>(
        `${SELECT_PENGAJUAN} ${whereClause} ORDER BY p.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      )).rows,
  );
}

export const getPengajuan = (uid: string, id: string) =>
  withUser(uid, async (c) => (await c.query<Pengajuan>(`${SELECT_PENGAJUAN} WHERE p.id = $1`, [id])).rows[0] ?? null);

export type TimelineEvent = {
  id: number; at: string; aksi: string; status_lama: string | null; status_baru: string | null;
  nilai_lama: string | null; nilai_baru: string | null; pelaku_nama: string; pelaku_role: string; hash_prefix: string;
};

export type PenyaluranRow = {
  id: string; pengajuan_id: string; no_pengajuan: string; nama_warga: string; program: string;
  nilai: string; metode: string; no_sp2d: string; pelaksana: string; created_at: Date;
};

export type DokumenRow = {
  id: string; jenis_dokumen: string; file_path: string; file_hash: string;
  mime_type: string; size_bytes: string; catatan: string | null; uploader_nama: string; uploaded_at: Date;
};

export type VerifikasiRow = {
  id: string; tahap: string; status: string; catatan: string | null;
  verified_at: Date; verifikator_nama: string;
};

export async function getPengajuanDetail(uid: string, id: string) {
  return withUser(uid, async (c) => {
    const row = (await c.query<Pengajuan>(`${SELECT_PENGAJUAN} WHERE p.id = $1`, [id])).rows[0] ?? null;
    if (!row) return null;
    const timeline = (await c.query<{ t: TimelineEvent[] }>("SELECT api_pengajuan_timeline($1) AS t", [id])).rows[0].t;
    const penyaluran = (await c.query<{
      id: string; nilai: string; metode: string; no_sp2d: string; pelaksana: string;
      tanggal_sp2d: Date; received_at: Date | null; created_at: Date;
    }>(
      `SELECT py.id, py.nilai, py.metode, py.no_sp2d, u.nama AS pelaksana,
              py.tanggal_sp2d, py.received_at, py.created_at
         FROM penyaluran py JOIN app_user u ON u.id = py.executed_by
        WHERE py.pengajuan_id = $1`,
      [id],
    )).rows[0] ?? null;
    const reversals = (await c.query<ReversalRow>(
      `SELECT r.id, r.pengajuan_id, p.no_pengajuan, r.jenis, r.nilai_baru, r.alasan, r.status, r.requested_by, u.nama AS peminta,
              r.approved_by, r.co_approved_by, r.applied_at, r.created_at
         FROM reversal r JOIN pengajuan p ON p.id = r.pengajuan_id JOIN app_user u ON u.id = r.requested_by
        WHERE r.pengajuan_id = $1 ORDER BY r.created_at DESC`,
      [id],
    )).rows;
    const dokumen = (await c.query<DokumenRow>(
      `SELECT d.id, d.jenis_dokumen, d.file_path, d.file_hash, d.mime_type, d.size_bytes, d.catatan,
              u.nama AS uploader_nama, d.uploaded_at
         FROM pengajuan_dokumen d JOIN app_user u ON u.id = d.uploaded_by
        WHERE d.pengajuan_id = $1 ORDER BY d.uploaded_at ASC`,
      [id],
    )).rows;
    const verifikasi = (await c.query<VerifikasiRow>(
      `SELECT v.id, v.tahap, v.status, v.catatan, v.verified_at, u.nama AS verifikator_nama
         FROM verifikasi v JOIN app_user u ON u.id = v.verified_by
        WHERE v.pengajuan_id = $1 ORDER BY v.verified_at ASC`,
      [id],
    )).rows;
    return { pengajuan: row, timeline, penyaluran, reversals, dokumen, verifikasi };
  });
}

export const listKelurahanPublic = async () =>
  (await q<{ id: number; nama: string; kecamatan: string; kecamatan_id: number }>(
    `SELECT k.id, k.nama, kc.nama AS kecamatan, kc.id AS kecamatan_id
       FROM kelurahan k JOIN kecamatan kc ON kc.id = k.kecamatan_id
      ORDER BY kc.nama, k.nama`,
  )).rows;

export const listKecamatanPublic = async () =>
  (await q<{ id: number; kode: string; nama: string }>("SELECT id, kode, nama FROM kecamatan ORDER BY id")).rows;

export const listProgramPublic = async () =>
  (await q<{ id: number; kode: string; nama: string; nilai_default: string }>(
    "SELECT id, kode, nama, nilai_default FROM program_bansos WHERE aktif ORDER BY id",
  )).rows;

export async function registerWarga(input: {
  username: string; password: string; nama: string; nik: string; kelurahanId: number;
}): Promise<string> {
  if (!validNik(input.nik)) throw new Error("NIK_INVALID: NIK harus 16 digit angka");
  if (!/^[a-z0-9_]{4,32}$/.test(input.username.trim().toLowerCase())) {
    throw new Error("USERNAME_INVALID: Username wajib 4-32 karakter huruf kecil, angka, atau _");
  }
  if (input.password.length < 8) {
    throw new Error("Password minimal 8 karakter.");
  }
  const r = await q<{ id: string }>(
    "SELECT api_warga_register($1,$2,$3,$4,$5,$6,$7) AS id",
    [
      input.username.trim().toLowerCase(),
      hashPassword(input.password),
      input.nama.trim(),
      nikEncrypt(input.nik),
      nikHmac(input.nik),
      input.nik.slice(-4),
      input.kelurahanId,
    ],
  );
  return r.rows[0].id;
}

export const listProgram = (uid: string) =>
  withUser(uid, async (c) => (await c.query<{ id: number; kode: string; nama: string; nilai_default: string }>("SELECT id, kode, nama, nilai_default FROM program_bansos WHERE aktif ORDER BY id")).rows);

export const listKelurahan = (uid: string, kecamatanId: number | null) =>
  withUser(uid, async (c) => (await c.query<{ id: number; nama: string; kecamatan: string }>(
    `SELECT k.id, k.nama, kc.nama AS kecamatan FROM kelurahan k JOIN kecamatan kc ON kc.id = k.kecamatan_id
      WHERE ($1::int IS NULL OR k.kecamatan_id = $1) ORDER BY kc.nama, k.nama`, [kecamatanId])).rows);

// ---- Masyarakat ----
export async function myWarga(uid: string) {
  return withUser(uid, async (c) => (await c.query<{ id: string; nama: string; nik_enc: string; kelurahan: string; kecamatan: string; kelurahan_id: number }>(
    `SELECT w.id, w.nama, w.nik_enc, k.nama AS kelurahan, kc.nama AS kecamatan, w.kelurahan_id
       FROM warga w JOIN kelurahan k ON k.id = w.kelurahan_id JOIN kecamatan kc ON kc.id = k.kecamatan_id
      WHERE w.user_id = $1`,
    [uid],
  )).rows[0] ?? null);
}

export async function ajukanSendiri(uid: string, input: { programId: number; alasan: string; nilai: number }) {
  return withUser(uid, async (c) => {
    const w = (await c.query<{ id: string; kelurahan_id: number }>("SELECT id, kelurahan_id FROM warga WHERE user_id = $1", [uid])).rows[0];
    if (!w) throw new Error("FORBIDDEN: profil warga tidak ditemukan");
    const r = await c.query<{ id: string; no_pengajuan: string }>(
      `INSERT INTO pengajuan(warga_id, program_id, kelurahan_id, alasan, nilai_diajukan, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, no_pengajuan`,
      [w.id, input.programId, w.kelurahan_id, input.alasan, input.nilai, uid]);
    return r.rows[0];
  });
}

// ---- Operator kecamatan ----
export async function inputPengajuanOperator(uid: string, input: { nik: string; nama: string; kelurahanId: number; programId: number; alasan: string; nilai: number }) {
  if (!validNik(input.nik)) throw new Error("NIK_INVALID: NIK harus 16 digit angka");
  return withUser(uid, async (c) => {
    const h = nikHmac(input.nik);
    let w = (await c.query<{ id: string; kelurahan_id: number }>("SELECT id, kelurahan_id FROM warga WHERE nik_hmac = $1", [h])).rows[0];
    if (!w) {
      try {
        w = (await c.query<{ id: string; kelurahan_id: number }>(
          "INSERT INTO warga(nik_enc, nik_hmac, nik_last4, nama, kelurahan_id) VALUES ($1,$2,$3,$4,$5) RETURNING id, kelurahan_id",
          [nikEncrypt(input.nik), h, input.nik.slice(-4), input.nama, input.kelurahanId])).rows[0];
      } catch (e) {
        const pgErr = e as { code?: string; constraint?: string };
        if (pgErr?.code === "23505" && pgErr.constraint?.includes("nik_hmac")) {
          throw new Error("NIK_WILAYAH_LAIN: NIK sudah terdaftar di kecamatan lain");
        }
        throw e;
      }
    }
    const r = await c.query<{ id: string; no_pengajuan: string }>(
      `INSERT INTO pengajuan(warga_id, program_id, kelurahan_id, alasan, nilai_diajukan, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, no_pengajuan`,
      [w.id, input.programId, w.kelurahan_id, input.alasan, input.nilai, uid]);
    return r.rows[0];
  });
}

export const verifikasiKecamatan = (uid: string, id: string) =>
  withUser(uid, (c) => c.query("UPDATE pengajuan SET status='VERIFIED_KEC', verified_kec_by=$2 WHERE id=$1 AND status='SUBMITTED'", [id, uid]).then(requireRow));

export const listBatch = (uid: string) =>
  withUser(uid, async (c) => (await c.query<{ id: string; status: string; created_at: Date; submitted_at: Date | null; jumlah: string; total: string; pembuat: string; pengirim: string | null }>(
    `SELECT b.id, b.status, b.created_at, b.submitted_at, count(p.id) AS jumlah,
            coalesce(sum(p.nilai_diajukan),0) AS total, uc.nama AS pembuat, us.nama AS pengirim
       FROM batch_rekap b LEFT JOIN pengajuan p ON p.batch_id = b.id
       JOIN app_user uc ON uc.id = b.created_by LEFT JOIN app_user us ON us.id = b.submitted_by
      GROUP BY b.id, uc.nama, us.nama ORDER BY b.created_at DESC LIMIT 30`)).rows);

export const buatBatch = (uid: string, kecamatanId: number) =>
  withUser(uid, (c) => c.query("INSERT INTO batch_rekap(kecamatan_id, created_by) VALUES ($1,$2)", [kecamatanId, uid]));

export const masukkanKeBatch = (uid: string, id: string, batchId: string) =>
  withUser(uid, (c) => c.query("UPDATE pengajuan SET status='IN_BATCH', batch_id=$2 WHERE id=$1 AND status='VERIFIED_KEC'", [id, batchId]).then(requireRow));

export const submitBatch = (uid: string, batchId: string) =>
  withUser(uid, async (c) => {
    const n = await c.query("SELECT 1 FROM pengajuan WHERE batch_id = $1 AND status='IN_BATCH'", [batchId]);
    if (n.rowCount === 0) throw new Error("BATCH_INVALID: rekap kosong");
    await c.query("UPDATE batch_rekap SET status='SUBMITTED', submitted_by=$2 WHERE id=$1", [batchId, uid]);
    await c.query("UPDATE pengajuan SET status='BATCH_SUBMITTED' WHERE batch_id=$1 AND status='IN_BATCH'", [batchId]);
  });

export const konfirmasiDiterima = (uid: string, id: string) =>
  withUser(uid, (c) => c.query("UPDATE pengajuan SET status='RECEIVED' WHERE id=$1 AND status='DISBURSED'", [id]).then(requireRow));

const ALLOWED_BUKTI_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export async function wargaKonfirmasiTerimaDenganBukti(
  uid: string,
  pengajuanId: string,
  file: { name: string; mime: string; bytes: Buffer; catatan?: string },
) {
  if (!file.bytes.length || file.bytes.length > 5 * 1024 * 1024) {
    throw new Error("Ukuran file bukti penerimaan harus antara 1 byte hingga 5 MB.");
  }
  if (!ALLOWED_BUKTI_MIME.has(file.mime)) {
    throw new Error("Format bukti harus JPG, PNG, WebP, atau PDF.");
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "bukti-terima.bin";
  const hash = createHash("sha256").update(file.bytes).digest("hex");
  const vPath = `/uploads/bukti-terima/${pengajuanId.slice(0, 8)}-${safeName}`;

  return withUser(uid, async (c) => {
    await c.query(
      `INSERT INTO pengajuan_dokumen(pengajuan_id, jenis_dokumen, file_path, file_hash, mime_type, size_bytes, uploaded_by, catatan)
       VALUES ($1, 'BUKTI_TERIMA', $2, $3, $4, $5, $6, $7)`,
      [pengajuanId, vPath, hash, file.mime, file.bytes.length, uid, file.catatan?.trim() || "Bukti penerimaan bantuan diunggah oleh warga."],
    );
    await c.query("UPDATE pengajuan SET status='RECEIVED' WHERE id=$1 AND status='DISBURSED'", [pengajuanId]).then(requireRow);
  });
}

// ---- Kemensos ----
export const verifikasiKemensos = (uid: string, id: string, nilai: number) =>
  withUser(uid, (c) => c.query("UPDATE pengajuan SET status='VERIFIED', verified_by=$2, nilai_disetujui=$3 WHERE id=$1 AND status='BATCH_SUBMITTED'", [id, uid, nilai]).then(requireRow));

export const approve = (uid: string, id: string) =>
  withUser(uid, async (c) => {
    const p = (await c.query<{ status: string; nilai_disetujui: string; approved_by: string | null }>(
      "SELECT status, nilai_disetujui, approved_by FROM pengajuan WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!p || p.status !== "VERIFIED") throw new Error("TRANSISI_STATUS_INVALID: pengajuan tidak dalam status VERIFIED");
    const thr = Number((await c.query<{ t: string }>("SELECT fn_threshold() AS t")).rows[0].t);
    if (Number(p.nilai_disetujui) > thr) {
      if (!p.approved_by) {
        await c.query("UPDATE pengajuan SET approved_by=$2 WHERE id=$1", [id, uid]);
        return "FIRST" as const;
      }
      await c.query("UPDATE pengajuan SET co_approved_by=$2, status='APPROVED' WHERE id=$1", [id, uid]);
      return "FINAL" as const;
    }
    await c.query("UPDATE pengajuan SET approved_by=$2, status='APPROVED' WHERE id=$1", [id, uid]);
    return "FINAL" as const;
  });

export const tolak = (uid: string, id: string, catatan: string) =>
  withUser(uid, (c) => c.query("UPDATE pengajuan SET status='REJECTED', catatan_tolak=$2 WHERE id=$1", [id, catatan]).then(requireRow));

export const salurkan = (uid: string, id: string, metode: string, idempotencyKey: string) =>
  withUser(uid, async (c) => {
    const exist = await c.query("SELECT 1 FROM penyaluran WHERE idempotency_key = $1", [idempotencyKey]);
    if (exist.rowCount) return "DUPLICATE" as const;
    const p = (await c.query<{ nilai_disetujui: string }>("SELECT nilai_disetujui FROM pengajuan WHERE id=$1", [id])).rows[0];
    if (!p) throw new Error("TRANSISI_STATUS_INVALID: pengajuan tidak ditemukan");
    const sp2d = `SP2D-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
    await c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, idempotencyKey, p.nilai_disetujui, metode, sp2d, uid]);
    return "OK" as const;
  });

export const listPenyaluran = (uid: string, limit = 50) =>
  withUser(uid, async (c) => (await c.query<PenyaluranRow>(
    `SELECT py.id, py.pengajuan_id, p.no_pengajuan, w.nama AS nama_warga, pr.nama AS program,
            py.nilai, py.metode, py.no_sp2d, u.nama AS pelaksana, py.created_at
       FROM penyaluran py
       JOIN pengajuan p ON p.id = py.pengajuan_id
       JOIN warga w ON w.id = p.warga_id
       JOIN program_bansos pr ON pr.id = p.program_id
       JOIN app_user u ON u.id = py.executed_by
      ORDER BY py.created_at DESC LIMIT $1`,
    [Math.min(200, Math.max(1, limit))],
  )).rows);

// ---- Reversal ----
export type ReversalRow = {
  id: string; pengajuan_id: string; no_pengajuan: string; jenis: string; nilai_baru: string | null;
  alasan: string; status: string; requested_by: string; peminta: string;
  approved_by: string | null; co_approved_by: string | null; applied_at: Date | null; created_at: Date;
};

export const listReversal = (uid: string) =>
  withUser(uid, async (c) => (await c.query<ReversalRow>(
    `SELECT r.id, r.pengajuan_id, p.no_pengajuan, r.jenis, r.nilai_baru, r.alasan, r.status, r.requested_by, u.nama AS peminta,
            r.approved_by, r.co_approved_by, r.applied_at, r.created_at
       FROM reversal r JOIN pengajuan p ON p.id = r.pengajuan_id JOIN app_user u ON u.id = r.requested_by
      ORDER BY r.created_at DESC LIMIT 50`)).rows);

export const requestReversal = (uid: string, input: { pengajuanId: string; jenis: "KOREKSI_NILAI" | "PEMBATALAN"; nilaiBaru: number | null; alasan: string }) =>
  withUser(uid, (c) => c.query("INSERT INTO reversal(pengajuan_id, jenis, nilai_baru, alasan, requested_by) VALUES ($1,$2,$3,$4,$5)",
    [input.pengajuanId, input.jenis, input.nilaiBaru, input.alasan, uid]));

export const decideReversal = (uid: string, id: string, setuju: boolean) =>
  withUser(uid, async (c) => {
    const r = (await c.query<{ status: string }>("SELECT status FROM reversal WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (!r) throw new Error("REVERSAL_INVALID: tidak ditemukan");
    if (!setuju) { await c.query("UPDATE reversal SET status='REJECTED' WHERE id=$1", [id]); return; }
    if (r.status === "PENDING") await c.query("UPDATE reversal SET status='APPROVED_1', approved_by=$2 WHERE id=$1", [id, uid]);
    else if (r.status === "APPROVED_1") await c.query("UPDATE reversal SET status='APPROVED', co_approved_by=$2 WHERE id=$1", [id, uid]);
    else throw new Error("REVERSAL_INVALID: status tidak dapat diputuskan");
  });

export const applyReversal = (uid: string, id: string) =>
  withUser(uid, (c) => c.query("SELECT fn_apply_reversal($1)", [id]));

// ---- Catatan Pengawas (Human-in-the-Loop) & Komdigi Governance ----
export type CatatanPengawasRow = {
  id: string; pengajuan_id: string | null; no_pengajuan: string | null; nama_warga: string | null;
  kecamatan: string | null; kategori: string; uraian: string; status: string;
  catatan_tindak_lanjut: string | null; dicatat_oleh: string; pelapor_nama: string; pelapor_role: string;
  penindak_nama: string | null; created_at: Date; updated_at: Date;
};

export const listCatatanPengawas = (uid: string) =>
  withUser(uid, async (c) => (await c.query<CatatanPengawasRow>(
    `SELECT cp.id, cp.pengajuan_id, p.no_pengajuan, w.nama AS nama_warga, kc.nama AS kecamatan,
            cp.kategori, cp.uraian, cp.status, cp.catatan_tindak_lanjut, cp.dicatat_oleh,
            up.nama AS pelapor_nama, up.role::text AS pelapor_role, ut.nama AS penindak_nama,
            cp.created_at, cp.updated_at
       FROM catatan_pengawas cp
       JOIN app_user up ON up.id = cp.dicatat_oleh
       LEFT JOIN app_user ut ON ut.id = cp.ditindak_oleh
       LEFT JOIN pengajuan p ON p.id = cp.pengajuan_id
       LEFT JOIN warga w ON w.id = p.warga_id
       LEFT JOIN kelurahan k ON k.id = p.kelurahan_id
       LEFT JOIN kecamatan kc ON kc.id = k.kecamatan_id
      ORDER BY (cp.status = 'TERCATAT') DESC, cp.created_at DESC LIMIT 80`,
  )).rows);

export const buatCatatanPengawas = (uid: string, input: { pengajuanId: string | null; kategori: string; uraian: string }) =>
  withUser(uid, (c) => c.query(
    "INSERT INTO catatan_pengawas(pengajuan_id, kategori, uraian, dicatat_oleh) VALUES ($1,$2,$3,$4)",
    [input.pengajuanId || null, input.kategori, input.uraian.trim(), uid],
  ));

export const updateCatatanPengawas = (uid: string, id: string, status: "DITINDAKLANJUTI" | "SELESAI", tindakLanjut: string) =>
  withUser(uid, (c) => c.query(
    "UPDATE catatan_pengawas SET status = $2, catatan_tindak_lanjut = $3 WHERE id = $1",
    [id, status, tindakLanjut.trim()],
  ).then(requireRow));

export type AuditRow = {
  id: string; at: Date; nama: string; role: string; tabel: string; aksi: string;
  record_id: string; row_hash: string; prev_hash: string; ringkas: string | null;
};

export const listAudit = (uid: string, opts: { tabel?: string; limit?: number; offset?: number } = {}) => {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const params: unknown[] = [];
  let where = "";
  if (opts.tabel?.trim()) {
    params.push(opts.tabel.trim());
    where = `WHERE a.tabel = $${params.length}`;
  }
  params.push(limit, offset);
  return withUser(uid, async (c) => (await c.query<AuditRow>(
    `SELECT a.id, a.at, u.nama, u.role, a.tabel, a.aksi, a.record_id,
            left(a.row_hash, 12) AS row_hash, left(a.prev_hash, 12) AS prev_hash,
            CASE
              WHEN a.tabel='pengajuan' THEN coalesce(a.data_lama->>'status','—') || ' → ' || coalesce(a.data_baru->>'status','—')
              WHEN a.tabel='app_session' THEN coalesce(a.data_baru->>'username', a.data_baru->>'purpose', '') || ' (' || coalesce(a.data_baru->>'ip','') || ')'
              WHEN a.tabel='system_config' THEN coalesce(a.data_lama->>'value','—') || ' → ' || coalesce(a.data_baru->>'value','—')
            END AS ringkas
       FROM audit_log a JOIN app_user u ON u.id = a.user_id
       ${where}
      ORDER BY a.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  )).rows);
};

export const listAuditForExport = (uid: string, limit = 5000) =>
  withUser(uid, async (c) => (await c.query<{
    id: string; at: Date; username: string; nama: string; role: string;
    tabel: string; record_id: string; aksi: string; prev_hash: string; row_hash: string;
  }>(
    `SELECT a.id, a.at, u.username, u.nama, u.role, a.tabel, a.record_id, a.aksi, a.prev_hash, a.row_hash
       FROM audit_log a JOIN app_user u ON u.id = a.user_id
      ORDER BY a.id DESC LIMIT $1`,
    [Math.min(10000, Math.max(1, limit))],
  )).rows);

export const verifyChain = (uid: string) =>
  withUser(uid, async (c) => (await c.query<{ ok: boolean; checked: string; broken_id: string | null }>("SELECT * FROM fn_verify_audit_chain()")).rows[0]);

export const verifyChainFast = (uid: string) =>
  withUser(uid, async (c) => (await c.query<{ ok: boolean; checked: string; total_entries: string; broken_id: string | null; head_hash: string | null }>("SELECT * FROM fn_verify_audit_chain_fast()")).rows[0]);

export const checkpointAuditChain = (uid: string) =>
  withUser(uid, async (c) => (await c.query<{ ok: boolean; checked: string; total_entries: string; broken_id: string | null; head_hash: string | null }>("SELECT * FROM fn_checkpoint_audit_chain()")).rows[0]);

export type ConfigChangeRow = {
  id: string; config_key: string; old_value: string; new_value: string; alasan: string;
  status: string; requested_by: string; peminta: string; decided_by: string | null;
  pemutus: string | null; decided_at: Date | null; created_at: Date;
};

export const listConfigChanges = (uid: string) =>
  withUser(uid, async (c) => (await c.query<ConfigChangeRow>(
    `SELECT cc.id, cc.config_key, cc.old_value, cc.new_value, cc.alasan, cc.status,
            cc.requested_by, ur.nama AS peminta, cc.decided_by, ud.nama AS pemutus, cc.decided_at, cc.created_at
       FROM config_change_request cc
       JOIN app_user ur ON ur.id = cc.requested_by
       LEFT JOIN app_user ud ON ud.id = cc.decided_by
      ORDER BY cc.created_at DESC LIMIT 20`,
  )).rows);

export const requestConfigChange = (uid: string, key: string, newValue: string, alasan: string) =>
  withUser(uid, (c) => c.query(
    "INSERT INTO config_change_request(config_key, old_value, new_value, alasan, requested_by) VALUES ($1,'', $2, $3, $4)",
    [key, newValue, alasan, uid],
  ));

export const decideConfigChange = (uid: string, id: string, setuju: boolean) =>
  withUser(uid, (c) => c.query(
    "UPDATE config_change_request SET status = $2::config_change_status, decided_by = $3 WHERE id = $1 AND status = 'PENDING'",
    [id, setuju ? "APPLIED" : "REJECTED", uid],
  ).then(requireRow));

export const komdigiStats = (uid: string) =>
  withUser(uid, async (c) => {
    const funnel = (await c.query<{ status: string; n: string }>("SELECT status, count(*) AS n FROM pengajuan GROUP BY status")).rows;
    const tren = (await c.query<{ hari: string; n: string }>("SELECT to_char(date_trunc('day', created_at),'DD Mon') AS hari, count(*) AS n FROM pengajuan GROUP BY date_trunc('day', created_at) ORDER BY date_trunc('day', created_at) LIMIT 30")).rows;
    const catatanAktif = (await c.query<{ n: string }>("SELECT count(*) AS n FROM catatan_pengawas WHERE status <> 'SELESAI'")).rows[0].n;
    return { funnel, tren, catatanAktif: Number(catatanAktif) };
  });

// ---- Admin God Mode Services (Khusus KOMDIGI_ADMIN) ----
export type AdminUserRow = {
  id: string; username: string; nama: string; role: string; kecamatan_id: number | null;
  kecamatan_nama: string | null; aktif: boolean; created_at: Date;
  warga_id: string | null; nik_enc: string | null; nik_last4: string | null;
  kelurahan_id: number | null; kelurahan_nama: string | null;
};

export const adminListUsers = (uid: string) =>
  withUser(uid, async (c) => (await c.query<AdminUserRow>("SELECT * FROM api_admin_list_users()")).rows);

export async function adminCreateUser(
  uid: string,
  input: {
    username: string; password: string; nama: string; role: string;
    kecamatanId?: number | null; nik?: string | null; kelurahanId?: number | null;
  },
) {
  if (input.password.length < 6) throw new Error("Password minimal 6 karakter.");
  let nikEnc: string | null = null;
  let nikH: string | null = null;
  let nikLast4: string | null = null;
  if (input.role === "MASYARAKAT") {
    const nik = (input.nik ?? "").trim();
    if (!validNik(nik)) throw new Error("NIK_INVALID: Akun warga wajib NIK 16 digit");
    if (!input.kelurahanId) throw new Error("KELURAHAN_WAJIB: Akun warga wajib pilih kelurahan");
    nikEnc = nikEncrypt(nik);
    nikH = nikHmac(nik);
    nikLast4 = nik.slice(-4);
  }
  return withUser(uid, async (c) => (await c.query<{ id: string }>(
    "SELECT api_admin_create_user($1,$2,$3,$4::role_code,$5,$6,$7,$8,$9) AS id",
    [
      input.username.trim().toLowerCase(),
      hashPassword(input.password),
      input.nama.trim(),
      input.role,
      input.kecamatanId ?? null,
      nikEnc,
      nikH,
      nikLast4,
      input.kelurahanId ?? null,
    ],
  )).rows[0].id);
}

export const adminUpdateUser = (
  uid: string,
  userId: string,
  input: { nama: string; role: string; kecamatanId?: number | null; aktif: boolean; newPassword?: string | null },
) =>
  withUser(uid, (c) => c.query(
    "SELECT api_admin_update_user($1,$2,$3::role_code,$4,$5,$6)",
    [
      userId,
      input.nama.trim(),
      input.role,
      input.kecamatanId ?? null,
      input.aktif,
      input.newPassword?.trim() ? hashPassword(input.newPassword.trim()) : null,
    ],
  ));

export const adminDeleteUser = (uid: string, userId: string) =>
  withUser(uid, (c) => c.query("SELECT api_admin_delete_user($1)", [userId]));

export const adminManipulatePengajuan = (
  uid: string,
  id: string,
  input: { status: string; nilaiDiajukan: number; nilaiDisetujui: number | null; alasan: string; catatanTolak?: string | null },
) =>
  withUser(uid, (c) => c.query(
    "SELECT api_admin_manipulate_pengajuan($1,$2::status_pengajuan,$3,$4,$5,$6)",
    [id, input.status, input.nilaiDiajukan, input.nilaiDisetujui, input.alasan.trim(), input.catatanTolak ?? null],
  ));

export const adminDeletePengajuan = (uid: string, id: string) =>
  withUser(uid, (c) => c.query("SELECT api_admin_delete_pengajuan($1)", [id]));

export const adminDeleteAllData = (uid: string) =>
  withUser(uid, async (c) => (await c.query<{ res: { pengajuan: number; warga: number; users: number } }>(
    "SELECT api_admin_delete_all_data() AS res",
  )).rows[0].res);

export async function adminAutoGenerateDemo(uid: string, count: number) {
  const demoPw = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";
  const pwHash = hashPassword(demoPw);
  const [kecs, kels, progs] = await Promise.all([listKecamatanPublic(), listKelurahanPublic(), listProgramPublic()]);
  const kecMap = Object.fromEntries(kecs.map((k) => [k.nama, k.id]));
  const kelKlojen = kels.find((k) => k.nama === "Klojen")?.id ?? kels[0]?.id;

  const staffSpecs: [string, string, string, number | null][] = [
    ["operator_klojen", "Budi Santoso (Operator Klojen)", "KEC_OPERATOR", kecMap.Klojen],
    ["kasi_klojen", "Ratna Wulandari (Kasi Klojen)", "KEC_KASI", kecMap.Klojen],
    ["operator_lowokwaru", "Agus Prasetyo (Operator Lowokwaru)", "KEC_OPERATOR", kecMap.Lowokwaru],
    ["kasi_lowokwaru", "Dewi Lestari (Kasi Lowokwaru)", "KEC_KASI", kecMap.Lowokwaru],
    ["verifikator_kemensos", "Hendra Wijaya (Verifikator)", "KEMOS_VERIFIKATOR", null],
    ["approver_kemensos", "Maya Anggraini (Approver 1)", "KEMOS_APPROVER", null],
    ["approver_kemensos_2", "Rizky Pratama (Approver 2)", "KEMOS_APPROVER", null],
    ["bendahara_kemensos", "Laras Setiawati (Bendahara)", "KEMOS_BENDAHARA", null],
  ];

  const wargaNames = [
    "Siti Rahayu", "Budi Utomo", "Dewi Kartika", "Ahmad Hidayat", "Rina Kusuma",
    "Hendra Setiawan", "Sri Wahyuni", "Joko Susilo", "Endang Purwati", "Bambang Hartono",
    "Sumiati", "Darmawan", "Nurul Hidayah", "Supriyadi", "Lilik Setyowati",
  ];
  const statuses = ["SUBMITTED", "VERIFIED_KEC", "BATCH_SUBMITTED", "VERIFIED", "APPROVED", "DISBURSED", "RECEIVED"];

  return withUser(uid, async (c) => {
    const existingUsers = new Set(
      (await c.query<{ username: string }>("SELECT username FROM api_admin_list_users()")).rows.map((u) => u.username),
    );
    let createdUsers = 0;

    for (const [uname, nama, role, kecId] of staffSpecs) {
      if (!existingUsers.has(uname)) {
        await c.query("SELECT api_admin_create_user($1,$2,$3,$4::role_code,$5,NULL,NULL,NULL,NULL)", [uname, pwHash, nama, role, kecId]);
        createdUsers++;
      }
    }
    if (!existingUsers.has("warga_demo") && kelKlojen) {
      const demoNik = "0000030000000001";
      try {
        await c.query("SELECT api_admin_create_user($1,$2,$3,'MASYARAKAT'::role_code,NULL,$4,$5,$6,$7)", [
          "warga_demo", pwHash, "Siti Rahayu (Warga Demo)", nikEncrypt(demoNik), nikHmac(demoNik), demoNik.slice(-4), kelKlojen,
        ]);
        createdUsers++;
      } catch { /* nik sudah ada */ }
    }

    const n = Math.min(25, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      const kl = kels[(i * 7 + randomBytes(1)[0]) % kels.length];
      const pr = progs[i % progs.length];
      const st = statuses[i % statuses.length];
      const suffix = String(Date.now()).slice(-6) + String(randomBytes(2).readUInt16BE(0)).padStart(5, "0").slice(-4) + String(i % 10);
      const nik = `35730${String((kl.kecamatan_id % 5) + 1)}${suffix}`.slice(0, 16);
      const nama = `${wargaNames[i % wargaNames.length]} #${randomBytes(2).toString("hex").toUpperCase()}`;
      const uname = `warga_gen_${randomBytes(3).toString("hex")}`;

      const uidNew = (await c.query<{ id: string }>(
        "SELECT api_admin_create_user($1,$2,$3,'MASYARAKAT'::role_code,NULL,$4,$5,$6,$7) AS id",
        [uname, pwHash, nama, nikEncrypt(nik), nikHmac(nik), nik.slice(-4), kl.id],
      )).rows[0].id;
      createdUsers++;

      const wargaRow = (await c.query<{ id: string }>("SELECT id FROM warga WHERE user_id = $1", [uidNew])).rows[0];
      const baseNilai = Number(pr.nilai_default);
      const setujui = ["VERIFIED", "APPROVED", "DISBURSED", "RECEIVED"].includes(st) ? baseNilai : null;

      await c.query(
        "SELECT api_admin_create_pengajuan($1,$2,$3,$4,$5,$6::status_pengajuan,$7,$8)",
        [
          wargaRow.id,
          pr.id,
          kl.id,
          `Data simulasi ${pr.kode} (${kl.nama}) hasil generator God Mode.`,
          baseNilai,
          st,
          setujui,
          uidNew,
        ],
      );
    }

    return { createdUsers, createdPengajuan: n };
  });
}

function requireRow(r: { rowCount: number | null }): void {
  if (!r.rowCount) throw new Error("TRANSISI_STATUS_INVALID: data tidak ditemukan atau status sudah berubah");
}
