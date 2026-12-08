// Uji abuse-case terhadap PostgreSQL NYATA (setelah db-setup + seed-demo).
// Tiap skenario berjalan di transaksi yang SELALU di-ROLLBACK.
// Pemakaian: npx tsx scripts/test-abuse.ts
import { Client, Pool } from "pg";
import { loadEnv } from "./_env";

loadEnv();
type R = { name: string; ok: boolean; detail: string };
const results: R[] = [];

async function main() {
  const { nikHmac } = await import("../src/lib/crypto");
  const app = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  const u = new URL(process.env.ADMIN_DATABASE_URL ?? "postgres://postgres@localhost:5433/postgres");
  const owner = new Client({ host: u.hostname, port: Number(u.port), user: "jb_owner", password: process.env.JB_OWNER_PASSWORD, database: process.env.DB_NAME ?? "jejak_bansos" });
  await owner.connect();

  const uid: Record<string, string> = {};
  for (const r of (await owner.query("SELECT id, username FROM app_user")).rows) uid[r.username] = r.id;

  // Jalankan fn dalam transaksi + ROLLBACK. as=null -> tanpa konteks pengguna.
  async function tx<T>(as: string | null, fn: (c: import("pg").PoolClient) => Promise<T>, useOwner = false): Promise<T> {
    const c = useOwner ? (owner as unknown as import("pg").PoolClient) : await app.connect();
    try {
      await c.query("BEGIN");
      if (as) await c.query("SELECT set_config('app.user_id', $1, true)", [uid[as]]);
      return await fn(c);
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      if (!useOwner) c.release();
    }
  }
  async function expectFail(name: string, as: string | null, fn: (c: import("pg").PoolClient) => Promise<unknown>, needle: string, useOwner = false) {
    try { await tx(as, fn, useOwner); results.push({ name, ok: false, detail: "TIDAK ditolak (seharusnya ditolak: " + needle + ")" }); }
    catch (e) {
      const m = (e as Error).message + " " + ((e as { constraint?: string }).constraint ?? "");
      results.push({ name, ok: m.includes(needle), detail: m.includes(needle) ? "Ditolak: " + needle : "Ditolak tapi alasan berbeda: " + m });
    }
  }
  async function expectOk(name: string, as: string | null, fn: (c: import("pg").PoolClient) => Promise<unknown>, check?: (r: unknown) => boolean | string) {
    try {
      const r = await tx(as, fn);
      const chk = check ? check(r) : true;
      results.push({ name, ok: chk === true, detail: chk === true ? "Berhasil sesuai prosedur" : String(chk) });
    } catch (e) { results.push({ name, ok: false, detail: "Gagal tak terduga: " + (e as Error).message }); }
  }

  const find = async (where: string) => (await owner.query(`SELECT p.*, w.nik_hmac, k.kecamatan_id FROM pengajuan p JOIN warga w ON w.id=p.warga_id JOIN kelurahan k ON k.id=p.kelurahan_id JOIN kecamatan kc ON kc.id=k.kecamatan_id WHERE ${where} ORDER BY p.created_at LIMIT 1`)).rows[0];
  const pSubmitted = await find("p.status='SUBMITTED' AND p.program_id=(SELECT id FROM program_bansos WHERE kode='PKH')");
  const pVerifiedKec = await find("p.status='VERIFIED_KEC'");
  const pVerifiedSmall = await find("p.status='VERIFIED' AND p.approved_by IS NULL");
  const pVerifiedBig = await find("p.status='VERIFIED' AND p.nilai_disetujui > 10000000");
  const pDisbursed = await find("p.status='DISBURSED'");
  const pDisbursedKlojen = await find("p.status='DISBURSED' AND kc.nama='Klojen'");
  const approvedRows = (await owner.query("SELECT * FROM pengajuan WHERE status='APPROVED' AND nilai_disetujui <= 10000000 ORDER BY created_at LIMIT 2")).rows;
  const pApproved = approvedRows[0];
  const pApproved2 = approvedRows[1];
  const rvPending = (await owner.query("SELECT * FROM reversal WHERE status='PENDING' LIMIT 1")).rows[0];
  const rvApplied = (await owner.query("SELECT * FROM reversal WHERE applied_at IS NOT NULL LIMIT 1")).rows[0];
  const klojenOp = uid.operator_klojen;

  // 1
  await expectFail("01 INSERT pengajuan tanpa app.user_id", null,
    (c) => c.query("INSERT INTO pengajuan(warga_id, program_id, kelurahan_id, alasan, nilai_diajukan, created_by) VALUES ($1,$2,$3,'alasan panjang cukup',1000,$4)", [pSubmitted.warga_id, pSubmitted.program_id, pSubmitted.kelurahan_id, klojenOp]), "AUDIT_CONTEXT_MISSING");
  // 2
  await expectFail("02a UPDATE audit_log oleh aplikasi (jb_app)", "admin_komdigi", (c) => c.query("UPDATE audit_log SET aksi='X' WHERE id=1"), "permission denied");
  await expectFail("02b UPDATE audit_log oleh OWNER (trigger)", "admin_komdigi", (c) => c.query("UPDATE audit_log SET aksi='X' WHERE id=1"), "AUDIT_LOG_IMMUTABLE", true);
  await expectFail("02c DELETE audit_log oleh OWNER (trigger)", "admin_komdigi", (c) => c.query("DELETE FROM audit_log WHERE id=1"), "AUDIT_LOG_IMMUTABLE", true);
  await expectFail("02d TRUNCATE audit_log oleh OWNER (trigger)", "admin_komdigi", (c) => c.query("TRUNCATE audit_log"), "AUDIT_LOG_IMMUTABLE", true);
  // 3, 4
  await expectFail("03 NIK/warga ganda pada program SAMA", "operator_klojen",
    (c) => c.query("INSERT INTO pengajuan(warga_id, program_id, kelurahan_id, alasan, nilai_diajukan, created_by) VALUES ($1,$2,$3,'alasan panjang cukup',1000,$4)", [pSubmitted.warga_id, pSubmitted.program_id, pSubmitted.kelurahan_id, klojenOp]), "DUPLIKAT_NIK");
  await expectFail("04 Kombinasi program terlarang (PKH + BLT-KEL)", "operator_klojen",
    (c) => c.query("INSERT INTO pengajuan(warga_id, program_id, kelurahan_id, alasan, nilai_diajukan, created_by) VALUES ($1,(SELECT id FROM program_bansos WHERE kode='BLT-KEL'),$2,'alasan panjang cukup',1000,$3)", [pSubmitted.warga_id, pSubmitted.kelurahan_id, klojenOp]), "PROGRAM_EKSKLUSIF");
  // 5-8 four-eyes
  await expectFail("05 Approve > Rp10 jt tanpa co-approver", "approver_kemensos", (c) => c.query("UPDATE pengajuan SET status='APPROVED' WHERE id=$1", [pVerifiedBig.id]), "4EYES_REQUIRED");
  await expectFail("06 Co-approver = approver (orang sama)", "approver_kemensos", (c) => c.query("UPDATE pengajuan SET co_approved_by=$2, status='APPROVED' WHERE id=$1", [pVerifiedBig.id, uid.approver_kemensos]), "4EYES_VIOLATION");
  await expectFail("07 Pemalsuan identitas co-approver (isi id orang lain)", "approver_kemensos_2", (c) => c.query("UPDATE pengajuan SET co_approved_by=$2, status='APPROVED' WHERE id=$1", [pVerifiedBig.id, uid.approver_kemensos]), "ACTOR_MISMATCH");
  await expectOk("08 Approve > Rp10 jt, 2 approver berbeda", "approver_kemensos_2",
    async (c) => (await c.query("UPDATE pengajuan SET co_approved_by=$2, status='APPROVED' WHERE id=$1 RETURNING status", [pVerifiedBig.id, uid.approver_kemensos_2])).rows[0].status,
    (r) => r === "APPROVED" || "status akhir " + r);
  // 9-11 immutability & reversal bypass
  await expectFail("09 UPDATE nilai pengajuan DISBURSED langsung", "admin_komdigi", (c) => c.query("UPDATE pengajuan SET nilai_disetujui=1000 WHERE id=$1", [pDisbursed.id]), "PENGAJUAN_IMMUTABLE");
  await expectFail("10a Bypass: set app.reversal_id acak", "admin_komdigi", async (c) => { await c.query("SELECT set_config('app.reversal_id', gen_random_uuid()::text, true)"); await c.query("UPDATE pengajuan SET nilai_disetujui=1000 WHERE id=$1", [pDisbursed.id]); }, "PENGAJUAN_IMMUTABLE");
  await expectFail("10b Bypass: pakai reversal PENDING (belum 2 approver)", "admin_komdigi", async (c) => { await c.query("SELECT set_config('app.reversal_id', $1, true)", [rvPending.id]); await c.query("UPDATE pengajuan SET status='CANCELLED' WHERE id=$1", [rvPending.pengajuan_id]); }, "PENGAJUAN_IMMUTABLE");
  await expectFail("10c Bypass: pakai ulang reversal yang sudah diterapkan", "admin_komdigi", async (c) => { await c.query("SELECT set_config('app.reversal_id', $1, true)", [rvApplied.id]); await c.query("UPDATE pengajuan SET nilai_disetujui=1000 WHERE id=$1", [rvApplied.pengajuan_id]); }, "PENGAJUAN_IMMUTABLE");
  await expectFail("10d Terapkan reversal PENDING lewat fn_apply_reversal", "admin_komdigi", (c) => c.query("SELECT fn_apply_reversal($1)", [rvPending.id]), "REVERSAL_INVALID");
  // 12 reversal 2-approver
  await expectFail("11 Pengaju reversal menyetujui sendiri", "admin_komdigi", (c) => c.query("UPDATE reversal SET status='APPROVED_1', approved_by=$2 WHERE id=$1", [rvPending.id, uid.admin_komdigi]), "ROLE_FORBIDDEN");
  await expectOk("12 Reversal 2-approver penuh lalu diterapkan", "approver_kemensos", async (c) => {
    const rid = (await c.query("INSERT INTO reversal(pengajuan_id, jenis, nilai_baru, alasan, requested_by) VALUES ($1,'KOREKSI_NILAI',1500000,'koreksi nilai berdasarkan verifikasi ulang lapangan',$2) RETURNING id", [pDisbursed.id, uid.approver_kemensos])).rows[0].id;
    await c.query("SELECT set_config('app.user_id', $1, true)", [uid.approver_kemensos_2]);
    await c.query("UPDATE reversal SET status='APPROVED_1', approved_by=$2 WHERE id=$1", [rid, uid.approver_kemensos_2]);
    await c.query("SELECT set_config('app.user_id', $1, true)", [uid.admin_komdigi]);
    await c.query("UPDATE reversal SET status='APPROVED', co_approved_by=$2 WHERE id=$1", [rid, uid.admin_komdigi]);
    await c.query("SELECT fn_apply_reversal($1)", [rid]);
    return (await c.query("SELECT nilai_disetujui FROM pengajuan WHERE id=$1", [pDisbursed.id])).rows[0].nilai_disetujui;
  }, (r) => Number(r) === 1500000 || "nilai akhir " + r);
  await expectFail("13 Co-approver reversal = approver pertama", "approver_kemensos", async (c) => {
    const rid = (await c.query("INSERT INTO reversal(pengajuan_id, jenis, nilai_baru, alasan, requested_by) VALUES ($1,'KOREKSI_NILAI',1500000,'koreksi nilai berdasarkan verifikasi ulang lapangan',$2) RETURNING id", [pDisbursed.id, uid.approver_kemensos])).rows[0].id;
    await c.query("SELECT set_config('app.user_id', $1, true)", [uid.approver_kemensos_2]);
    await c.query("UPDATE reversal SET status='APPROVED_1', approved_by=$2 WHERE id=$1", [rid, uid.approver_kemensos_2]);
    await c.query("UPDATE reversal SET status='APPROVED', co_approved_by=$2 WHERE id=$1", [rid, uid.approver_kemensos_2]);
  }, "chk_reversal_coapprover");
  // 14 batch
  await expectFail("14 Operator mengirim rekap buatannya sendiri", "operator_klojen", async (c) => {
    const b = (await c.query("INSERT INTO batch_rekap(kecamatan_id, created_by) VALUES ((SELECT kecamatan_id FROM app_user WHERE id=$1),$1) RETURNING id", [klojenOp])).rows[0].id;
    await c.query("UPDATE batch_rekap SET status='SUBMITTED', submitted_by=$2 WHERE id=$1", [b, klojenOp]);
  }, "ROLE_FORBIDDEN");
  // 15-17 transitions / roles
  await expectFail("15 Loncat status SUBMITTED -> APPROVED", "admin_komdigi", (c) => c.query("UPDATE pengajuan SET status='APPROVED' WHERE id=$1", [pSubmitted.id]), "TRANSISI_STATUS_INVALID");
  await expectFail("16 Operator kecamatan mencoba menyetujui", "operator_klojen", (c) => c.query("UPDATE pengajuan SET approved_by=$2, status='APPROVED' WHERE id=$1", [pVerifiedBig.id, klojenOp]), "ROLE_FORBIDDEN");
  await expectFail("17 Penyaluran ulang pengajuan yang sudah DISBURSED", "bendahara_kemensos", (c) => c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,'k-ulang-1',$2,'TRANSFER_BANK','SP2D-X-1',$3)", [pDisbursed.id, pDisbursed.nilai_disetujui, uid.bendahara_kemensos]), "TRANSISI_STATUS_INVALID");
  await expectFail("18 Penyaluran dengan nilai tidak sesuai", "bendahara_kemensos", (c) => c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,'k-nilai-1',999,'TRANSFER_BANK','SP2D-X-2',$2)", [pApproved.id, uid.bendahara_kemensos]), "NILAI_TIDAK_SESUAI");
  await expectFail("19 Penyaluran oleh bukan bendahara (approver)", "approver_kemensos", (c) => c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,'k-role-1',$2,'TRANSFER_BANK','SP2D-X-3',$3)", [pApproved.id, pApproved.nilai_disetujui, uid.approver_kemensos]), "ROLE_FORBIDDEN");
  await expectOk("20 Penyaluran prosedur benar -> status DISBURSED", "bendahara_kemensos", async (c) => {
    await c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,'k-ok-1',$2,'TRANSFER_BANK','SP2D-X-4',$3)", [pApproved.id, pApproved.nilai_disetujui, uid.bendahara_kemensos]);
    return (await c.query("SELECT status FROM pengajuan WHERE id=$1", [pApproved.id])).rows[0].status;
  }, (r) => r === "DISBURSED" || "status " + r);
  await expectFail("21 Idempotency key ganda ditolak", "bendahara_kemensos", async (c) => {
    await c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,'k-ok-1',$2,'TRANSFER_BANK','SP2D-X-5',$3)", [pApproved.id, pApproved.nilai_disetujui, uid.bendahara_kemensos]);
    await c.query("INSERT INTO penyaluran(pengajuan_id, idempotency_key, nilai, metode, no_sp2d, executed_by) VALUES ($1,'k-ok-1',$2,'TRANSFER_BANK','SP2D-X-6',$3)", [pApproved2.id, pApproved2.nilai_disetujui, uid.bendahara_kemensos]);
  }, "idempotency_key");
  // 22-26 RLS & privileges
  await expectOk("22 RLS: tanpa konteks pengguna tidak melihat pengajuan", null, async (c) => (await c.query("SELECT count(*)::int n FROM pengajuan")).rows[0].n, (r) => r === 0 || "terlihat " + r + " baris");
  await expectOk("23 RLS: warga hanya melihat pengajuannya sendiri", "warga_demo", async (c) => (await c.query("SELECT count(*)::int n, count(*) FILTER (WHERE warga_id IN (SELECT id FROM warga WHERE user_id=$1))::int own FROM pengajuan", [uid.warga_demo])).rows[0], (r) => { const x = r as { n: number; own: number }; return (x.n === x.own && x.n >= 1) || `n=${x.n} own=${x.own}`; });
  await expectOk("24 RLS: operator Lowokwaru tidak melihat pengajuan Klojen", "operator_lowokwaru", async (c) => (await c.query("SELECT count(*)::int n FROM pengajuan p JOIN kelurahan k ON k.id=p.kelurahan_id JOIN kecamatan kc ON kc.id=k.kecamatan_id WHERE kc.nama='Klojen'")).rows[0].n, (r) => r === 0 || "bocor " + r);
  await expectOk("25 RLS: Kemensos tidak melihat pengajuan yang belum dikirim kecamatan", "verifikator_kemensos", async (c) => (await c.query("SELECT count(*)::int n FROM pengajuan WHERE status IN ('SUBMITTED','VERIFIED_KEC','IN_BATCH')")).rows[0].n, (r) => r === 0 || "bocor " + r);
  await expectOk("26 RLS: warga tidak bisa membaca audit_log", "warga_demo", async (c) => (await c.query("SELECT count(*)::int n FROM audit_log")).rows[0].n, (r) => r === 0 || "bocor " + r);
  await expectFail("27 jb_app tidak boleh DISABLE TRIGGER", "admin_komdigi", (c) => c.query("ALTER TABLE pengajuan DISABLE TRIGGER ALL"), "must be owner");
  await expectFail("28 jb_app tidak boleh DELETE pengajuan", "admin_komdigi", (c) => c.query("DELETE FROM pengajuan"), "permission denied");
  await expectFail("29 jb_app tidak boleh INSERT app_user", "admin_komdigi", (c) => c.query("INSERT INTO app_user(username,password_hash,nama,role) VALUES ('x','x','x','KOMDIGI_ADMIN')"), "permission denied");
  await expectFail("30 Operator input warga di kelurahan luar kecamatan", "operator_klojen", (c) => c.query("INSERT INTO warga(nik_enc, nik_hmac, nik_last4, nama, kelurahan_id) VALUES ('x','hx','0000','Uji',(SELECT k.id FROM kelurahan k JOIN kecamatan kc ON kc.id=k.kecamatan_id WHERE kc.nama='Lowokwaru' LIMIT 1))"), "LINTAS_KECAMATAN");
  // 31-33 privasi & integritas
  await expectOk("31 NIK tidak tersimpan plain text", null, async () => (await owner.query("SELECT count(*)::int n FROM warga WHERE nik_enc ~ '^[0-9]{16}$' OR nik_hmac ~ '^[0-9]{16}$'")).rows[0].n, (r) => r === 0 || "plain terdeteksi " + r);
  await expectOk("32 Hash-chain audit utuh", "auditor_komdigi", async (c) => (await c.query("SELECT * FROM fn_verify_audit_chain()")).rows[0], (r) => (r as { ok: boolean }).ok || "rantai rusak");
  // Skenario 33 sepenuhnya di transaksi OWNER yang di-ROLLBACK (DDL transaksional di PostgreSQL).
  try {
    await owner.query("BEGIN");
    await owner.query("SELECT set_config('app.user_id', $1, true)", [uid.auditor_komdigi]);
    await owner.query("ALTER TABLE audit_log DISABLE TRIGGER trg_audit_log_no_mod");
    await owner.query("UPDATE audit_log SET data_baru = jsonb_set(coalesce(data_baru,'{}'::jsonb), '{x}', '1') WHERE id = (SELECT min(id) + 5 FROM audit_log)");
    const v = (await owner.query("SELECT * FROM fn_verify_audit_chain()")).rows[0];
    results.push({ name: "33 Hash-chain mendeteksi manipulasi (owner menonaktifkan trigger)", ok: v.ok === false, detail: v.ok === false ? `Terdeteksi di catatan #${v.broken_id}` : "manipulasi TIDAK terdeteksi" });
  } catch (e) { results.push({ name: "33 Hash-chain mendeteksi manipulasi", ok: false, detail: (e as Error).message }); }
  finally { await owner.query("ROLLBACK"); }
  await expectFail("34 Warga tidak boleh memverifikasi rantai audit", "warga_demo", (c) => c.query("SELECT * FROM fn_verify_audit_chain()"), "FORBIDDEN");
  // 35-36 publik
  const demo = await find("p.warga_id=(SELECT id FROM warga WHERE user_id=$$" + uid.warga_demo + "$$)");
  await expectOk("35 Lacak publik: NIK benar -> data; NIK salah -> null", null, async (c) => {
    const okRes = (await c.query("SELECT api_lacak($1,$2) d", [demo.no_pengajuan, nikHmac("0000030000000001")])).rows[0].d;
    const bad = (await c.query("SELECT api_lacak($1,$2) d", [demo.no_pengajuan, nikHmac("0000030000009999")])).rows[0].d;
    return { okRes: !!okRes, bad };
  }, (r) => { const x = r as { okRes: boolean; bad: unknown }; return (x.okRes && x.bad === null) || JSON.stringify(x); });
  await expectOk("36 Rate limit berbasis DB (percobaan ke-3 diblokir)", null, async (c) => {
    const b = "uji:" + Math.random();
    const a = [] as boolean[];
    for (let i = 0; i < 3; i++) a.push((await c.query("SELECT api_rate_limit($1,2,60) ok", [b])).rows[0].ok);
    return a;
  }, (r) => JSON.stringify(r) === "[true,true,false]" || JSON.stringify(r));

  // 37-52 Hardening v1.2
  await expectFail("37 Operator mencoba bypass IN_BATCH -> BATCH_SUBMITTED langsung", "operator_klojen", async (c) => {
    const b = (await c.query("INSERT INTO batch_rekap(kecamatan_id, created_by) VALUES ((SELECT kecamatan_id FROM app_user WHERE id=$1),$1) RETURNING id", [klojenOp])).rows[0].id;
    await c.query("UPDATE pengajuan SET status='IN_BATCH', batch_id=$2 WHERE id=$1", [pVerifiedKec.id, b]);
    await c.query("UPDATE pengajuan SET status='BATCH_SUBMITTED' WHERE id=$1", [pVerifiedKec.id]);
  }, "ROLE_FORBIDDEN");

  await expectFail("38 Bypass APPROVED -> DISBURSED tanpa catatan penyaluran SP2D", "bendahara_kemensos",
    (c) => c.query("UPDATE pengajuan SET status='DISBURSED' WHERE id=$1", [pApproved.id]), "PENYALURAN_WAJIB");

  await expectFail("39 Ubah nilai_disetujui setelah status VERIFIED tanpa reversal", "verifikator_kemensos",
    (c) => c.query("UPDATE pengajuan SET nilai_disetujui=99999999 WHERE id=$1", [pVerifiedBig.id]), "PENGAJUAN_IMMUTABLE");

  await expectFail("40 Non-approver (verifikator) mengisi approved_by pada VERIFIED", "verifikator_kemensos",
    (c) => c.query("UPDATE pengajuan SET approved_by=$2 WHERE id=$1", [pVerifiedSmall.id, uid.verifikator_kemensos]), "ROLE_FORBIDDEN");

  await expectFail("41 Approver kedua menimpa approved_by yang sudah tercatat", "approver_kemensos_2",
    (c) => c.query("UPDATE pengajuan SET approved_by=$2 WHERE id=$1", [pVerifiedBig.id, uid.approver_kemensos_2]), "APPROVED_BY_IMMUTABLE");

  await expectFail("42 Ubah data inti (nilai_diajukan) pada pengajuan SUBMITTED", "operator_klojen",
    (c) => c.query("UPDATE pengajuan SET nilai_diajukan=99999999 WHERE id=$1", [pSubmitted.id]), "PENGAJUAN_CORE_IMMUTABLE");

  await expectOk("43a RLS memblokir konfirmasi penerimaan lintas kecamatan (0 baris terubah)", "operator_lowokwaru",
    async (c) => (await c.query("UPDATE pengajuan SET status='RECEIVED' WHERE id=$1", [pDisbursedKlojen.id])).rowCount,
    (r) => r === 0 || "bocor ubah " + r);

  await expectFail("43b Trigger guard menolak konfirmasi penerimaan lintas kecamatan", "operator_lowokwaru",
    (c) => c.query("UPDATE pengajuan SET status='RECEIVED' WHERE id=$1", [pDisbursedKlojen.id]), "LINTAS_KECAMATAN", true);

  await expectFail("44 Reversal PENDING -> APPROVED_1 tanpa mengisi approved_by", "approver_kemensos",
    (c) => c.query("UPDATE reversal SET status='APPROVED_1' WHERE id=$1", [rvPending.id]), "REVERSAL_INVALID");

  await expectFail("45 Menimpa approved_by pada reversal yang sudah disetujui tahap 1", "approver_kemensos", async (c) => {
    await c.query("UPDATE reversal SET status='APPROVED_1', approved_by=$2 WHERE id=$1", [rvPending.id, uid.approver_kemensos]);
    await c.query("SELECT set_config('app.user_id', $1, true)", [uid.approver_kemensos_2]);
    await c.query("UPDATE reversal SET approved_by=$2 WHERE id=$1", [rvPending.id, uid.approver_kemensos_2]);
  }, "REVERSAL_IMMUTABLE");

  await expectFail("46 Reversal aktif ganda pada pengajuan yang sama ditolak", "approver_kemensos",
    (c) => c.query("INSERT INTO reversal(pengajuan_id, jenis, nilai_baru, alasan, requested_by) VALUES ($1,'PEMBATALAN',NULL,'upaya mengajukan reversal aktif kedua yang sama',$2)", [rvPending.pengajuan_id, uid.approver_kemensos]), "ux_reversal_active_pengajuan");

  await expectFail("47 jb_app tidak boleh membaca password_hash dari app_user", "admin_komdigi",
    (c) => c.query("SELECT password_hash FROM app_user LIMIT 1"), "permission denied");

  await expectFail("48a jb_app tidak boleh UPDATE system_config langsung", "admin_komdigi",
    (c) => c.query("UPDATE system_config SET value='999999999' WHERE key='threshold_4eyes'"), "permission denied");

  await expectFail("48b jb_owner tidak boleh UPDATE system_config tanpa alur 4-mata", "admin_komdigi",
    (c) => c.query("UPDATE system_config SET value='999999999' WHERE key='threshold_4eyes'"), "CONFIG_IMMUTABLE", true);

  await expectFail("49 Pengaju config_change_request menyetujui permintaannya sendiri", "admin_komdigi", async (c) => {
    const cid = (await c.query("INSERT INTO config_change_request(config_key, old_value, new_value, alasan, requested_by) VALUES ('threshold_4eyes','0','15000000','penyesuaian ambang batas untuk uji 4-mata',$1) RETURNING id", [uid.admin_komdigi])).rows[0].id;
    await c.query("UPDATE config_change_request SET status='APPLIED', decided_by=$2 WHERE id=$1", [cid, uid.admin_komdigi]);
  }, "ROLE_FORBIDDEN");

  await expectOk("50 Perubahan threshold_4eyes lewat 2 admin berbeda berhasil & tercatat", "admin_komdigi", async (c) => {
    const cid = (await c.query("INSERT INTO config_change_request(config_key, old_value, new_value, alasan, requested_by) VALUES ('threshold_4eyes','0','15000000','penyesuaian ambang batas sesuai kebijakan baru',$1) RETURNING id", [uid.admin_komdigi])).rows[0].id;
    await c.query("SELECT set_config('app.user_id', $1, true)", [uid.admin_komdigi_2]);
    await c.query("UPDATE config_change_request SET status='APPLIED', decided_by=$2 WHERE id=$1", [cid, uid.admin_komdigi_2]);
    return Number((await c.query("SELECT fn_threshold() AS t")).rows[0].t);
  }, (r) => r === 15000000 || "threshold " + r);

  await expectOk("51 Event autentikasi (gagal & sukses) menulis ke hash-chain audit tanpa memutus rantai", "auditor_komdigi", async (c) => {
    await c.query("SELECT api_auth_fail($1, 'admin_komdigi', 5, 15, '127.0.0.1')", [uid.admin_komdigi]);
    await c.query("SELECT api_auth_success($1, $2, 8, 'FULL', '127.0.0.1', 'test-agent')", [uid.admin_komdigi, "tok_" + Math.random()]);
    return (await c.query("SELECT * FROM fn_verify_audit_chain()")).rows[0];
  }, (r) => (r as { ok: boolean }).ok || "rantai rusak pasca event auth");

  await expectOk("52 Verifikasi cepat/checkpoint & rekonsiliasi total_disalurkan == sum(per_program)", "auditor_komdigi", async (c) => {
    const cp = (await c.query("SELECT * FROM fn_checkpoint_audit_chain()")).rows[0] as { ok: boolean };
    const fast = (await c.query("SELECT * FROM fn_verify_audit_chain_fast()")).rows[0] as { ok: boolean };
    const stats = (await c.query("SELECT api_stats_public() AS s")).rows[0].s as { total_disalurkan: number; per_program: { nilai_disalurkan: number }[] };
    const sumProg = stats.per_program.reduce((acc, p) => acc + Number(p.nilai_disalurkan), 0);
    return { cpOk: cp.ok, fastOk: fast.ok, sumProg, total: Number(stats.total_disalurkan) };
  }, (r) => {
    const x = r as { cpOk: boolean; fastOk: boolean; sumProg: number; total: number };
    return (x.cpOk && x.fastOk && x.sumProg === x.total && x.total > 0) || JSON.stringify(x);
  });

  await owner.end(); await app.end();

  let pass = 0;
  for (const r of results) { console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}\n        ${r.detail}`); if (r.ok) pass++; }
  console.log(`\nHASIL: ${pass}/${results.length} lulus`);
  process.exit(pass === results.length ? 0 : 1);
}
main().catch((e) => { console.error("Runner gagal:", e); process.exit(2); });
