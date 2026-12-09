"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { login, requireRole, setSessionCookie } from "@/lib/auth";
import { extractClientIp } from "@/lib/http";
import { humanError, ROLE_HOME } from "@/lib/format";
import * as svc from "@/lib/services";

const ALLOWED_LOGIN_SOURCES = new Set(["/login", "/warga", "/pejabat", "/admin-login"]);

const ALLOWED_BACK = new Set([
  "/masyarakat",
  "/masyarakat/ajukan",
  "/kecamatan",
  "/kecamatan/input",
  "/kecamatan/rekap",
  "/kecamatan/reversal",
  "/kemensos",
  "/kemensos/sp2d",
  "/kemensos/reversal",
  "/komdigi",
  "/komdigi/audit",
  "/komdigi/konfigurasi",
  "/komdigi/reversal",
  "/pengawas",
  "/admin",
  "/warga",
  "/pejabat",
  "/admin-login",
]);

const back = (fd: FormData, fallback = "/") => {
  const b = String(fd.get("back") ?? "");
  if (ALLOWED_BACK.has(b)) return b;
  if (/^\/pengajuan\/[0-9a-f-]{36}$/i.test(b)) return b;
  return fallback;
};
const enc = encodeURIComponent;

async function clientMeta() {
  const h = await headers();
  return { ip: extractClientIp(h), ua: h.get("user-agent") ?? "" };
}

/** Jalankan aksi; hasil/galat dikembalikan lewat query string (tanpa JS klien). */
async function run(path: string, fn: () => Promise<string | void>, okMsg: string): Promise<never> {
  let err: string | null = null;
  let msg = okMsg;
  try {
    const r = await fn();
    if (typeof r === "string") msg = r;
  } catch (e) {
    err = humanError(e);
  }
  redirect(err ? `${path}?err=${enc(err)}` : `${path}?msg=${enc(msg)}`);
}

const idSchema = z.string().uuid();
const rp = z.coerce.number().positive().max(1_000_000_000);

export async function loginAction(fd: FormData) {
  const username = String(fd.get("username") ?? "");
  const password = String(fd.get("password") ?? "");
  const srcRaw = String(fd.get("source") ?? "/login");
  const src = ALLOWED_LOGIN_SOURCES.has(srcRaw) ? srcRaw : "/login";
  let next = String(fd.get("next") ?? "");
  if (!next.startsWith("/") || next.startsWith("//")) next = "";
  const meta = await clientMeta();
  const r = await login(username, password, meta.ip, meta.ua);
  if (!r.ok) redirect(`${src}?err=${enc(r.error)}`);
  await setSessionCookie(r.token);
  const validNext = next && (ALLOWED_BACK.has(next) || /^\/pengajuan\/[0-9a-f-]{36}$/i.test(next));
  redirect(validNext ? next : ROLE_HOME[r.role] ?? "/");
}

export async function registerWargaAction(fd: FormData) {
  const p = z.object({
    username: z.string().regex(/^[a-z0-9_]{4,32}$/, "Username wajib 4-32 karakter huruf kecil, angka, atau _"),
    password: z.string().min(8, "Password minimal 8 karakter").max(128),
    nama: z.string().min(3, "Nama minimal 3 karakter").max(120),
    nik: z.string().regex(/^\d{16}$/, "NIK wajib 16 digit angka"),
    kelurahanId: z.coerce.number().int().positive("Pilih kelurahan domisili"),
  }).safeParse(Object.fromEntries(fd));

  if (!p.success) redirect(`/warga?err=${enc(p.error.issues[0].message)}`);

  try {
    await svc.registerWarga(p.data);
  } catch (e) {
    redirect(`/warga?err=${enc(e instanceof Error ? humanError(e) || e.message : humanError(e))}`);
  }

  const meta = await clientMeta();
  const r = await login(p.data.username, p.data.password, meta.ip, meta.ua);
  if (!r.ok) redirect(`/warga?msg=${enc("Akun warga berhasil dibuat. Silakan masuk.")}`);
  await setSessionCookie(r.token);
  redirect(`/masyarakat?msg=${enc("Selamat datang! Akun warga Anda berhasil terdaftar dan aktif.")}`);
}

// ---- Masyarakat ----
export async function ajukanSendiriAction(fd: FormData) {
  const s = await requireRole("MASYARAKAT");
  const path = back(fd, "/masyarakat/ajukan");
  const p = z.object({ programId: z.coerce.number().int().positive(), alasan: z.string().min(10).max(1000), nilai: rp }).safeParse(Object.fromEntries(fd));
  if (!p.success) redirect(`${path}?err=${enc("Isian tidak valid: alasan minimal 10 karakter dan nilai harus angka positif.")}`);
  return run(path, async () => {
    const r = await svc.ajukanSendiri(s.userId, p.data);
    return `Pengajuan berhasil dibuat. Nomor: ${r.no_pengajuan}`;
  }, "ok");
}

export async function wargaKonfirmasiTerimaAction(fd: FormData) {
  const s = await requireRole("MASYARAKAT");
  const idParsed = idSchema.safeParse(fd.get("id"));
  if (!idParsed.success) redirect(`/masyarakat?err=${enc("ID pengajuan tidak valid.")}`);
  const id = idParsed.data;
  const path = back(fd, `/pengajuan/${id}`);
  const file = fd.get("bukti");
  const catatan = String(fd.get("catatan") ?? "").trim();

  if (!(file instanceof File) || file.size === 0) {
    redirect(`${path}?err=${enc("Wajib mengunggah foto atau dokumen bukti penerimaan yang valid.")}`);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  return run(
    path,
    () => svc.wargaKonfirmasiTerimaDenganBukti(s.userId, id, {
      name: file.name,
      mime: file.type,
      bytes,
      catatan,
    }),
    "Penerimaan bansos beserta bukti valid berhasil dikonfirmasi.",
  );
}

// ---- Kecamatan ----
export async function operatorInputAction(fd: FormData) {
  const s = await requireRole("KEC_OPERATOR");
  const path = back(fd, "/kecamatan/input");
  const p = z.object({
    nik: z.string().regex(/^\d{16}$/, "NIK harus 16 digit"),
    nama: z.string().min(3).max(120),
    kelurahanId: z.coerce.number().int().positive(),
    programId: z.coerce.number().int().positive(),
    alasan: z.string().min(10).max(1000),
    nilai: rp,
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) redirect(`${path}?err=${enc("Isian tidak valid: " + p.error.issues[0].message)}`);
  return run(path, async () => {
    const r = await svc.inputPengajuanOperator(s.userId, p.data);
    return `Pengajuan ${r.no_pengajuan} berhasil diinput.`;
  }, "ok");
}
export async function verifikasiKecAction(fd: FormData) {
  const s = await requireRole("KEC_OPERATOR");
  return run(back(fd, "/kecamatan"), () => svc.verifikasiKecamatan(s.userId, idSchema.parse(fd.get("id"))), "Pengajuan terverifikasi kecamatan.");
}
export async function buatBatchAction(fd: FormData) {
  const s = await requireRole("KEC_OPERATOR");
  return run(back(fd, "/kecamatan/rekap"), async () => { await svc.buatBatch(s.userId, s.kecamatanId!); }, "Rekap (batch) baru dibuat.");
}
export async function masukBatchAction(fd: FormData) {
  const s = await requireRole("KEC_OPERATOR");
  return run(back(fd, "/kecamatan/rekap"), () => svc.masukkanKeBatch(s.userId, idSchema.parse(fd.get("id")), idSchema.parse(fd.get("batchId"))), "Pengajuan dimasukkan ke rekap.");
}
export async function submitBatchAction(fd: FormData) {
  const s = await requireRole("KEC_KASI");
  return run(back(fd, "/kecamatan/rekap"), () => svc.submitBatch(s.userId, idSchema.parse(fd.get("batchId"))), "Rekap dikirim ke Kemensos.");
}
export async function terimaAction(fd: FormData) {
  const s = await requireRole("KEC_OPERATOR", "KEC_KASI");
  return run(back(fd, "/kecamatan"), () => svc.konfirmasiDiterima(s.userId, idSchema.parse(fd.get("id"))), "Penerimaan dana dikonfirmasi.");
}

// ---- Tolak (kecamatan & kemensos) ----
export async function tolakAction(fd: FormData) {
  const s = await requireRole("KEC_OPERATOR", "KEC_KASI", "KEMOS_VERIFIKATOR", "KEMOS_APPROVER");
  const path = back(fd);
  const catatan = String(fd.get("catatan") ?? "").trim();
  return run(path, () => svc.tolak(s.userId, idSchema.parse(fd.get("id")), catatan), "Pengajuan ditolak.");
}

// ---- Kemensos ----
export async function verifikasiKemosAction(fd: FormData) {
  const s = await requireRole("KEMOS_VERIFIKATOR");
  const nilai = rp.safeParse(fd.get("nilai"));
  if (!nilai.success) redirect(`/kemensos?err=${enc("Nilai disetujui harus angka positif.")}`);
  return run("/kemensos", () => svc.verifikasiKemensos(s.userId, idSchema.parse(fd.get("id")), nilai.data), "Pengajuan terverifikasi.");
}
export async function approveAction(fd: FormData) {
  const s = await requireRole("KEMOS_APPROVER");
  return run("/kemensos", async () => {
    const r = await svc.approve(s.userId, idSchema.parse(fd.get("id")));
    return r === "FIRST"
      ? "Persetujuan pertama tercatat. Menunggu co-approver (4-eyes, nilai di atas ambang)."
      : "Pengajuan disetujui.";
  }, "ok");
}
export async function salurkanAction(fd: FormData) {
  const s = await requireRole("KEMOS_BENDAHARA");
  const metode = z.enum(["TRANSFER_BANK", "KANTOR_POS", "E_WALLET"]).parse(fd.get("metode"));
  return run("/kemensos", async () => {
    const r = await svc.salurkan(s.userId, idSchema.parse(fd.get("id")), metode, z.string().min(16).max(64).parse(fd.get("key")));
    return r === "DUPLICATE"
      ? "Permintaan sama sudah pernah diproses (idempotent) — tidak ada penyaluran ganda."
      : "Dana disalurkan dan tercatat (SP2D).";
  }, "ok");
}

// ---- Reversal ----
export async function reversalRequestAction(fd: FormData) {
  const s = await requireRole("KEMOS_APPROVER", "KOMDIGI_ADMIN", "KEC_KASI");
  const path = back(fd);
  const p = z.object({
    pengajuanId: z.string().uuid(),
    jenis: z.enum(["KOREKSI_NILAI", "PEMBATALAN"]),
    alasan: z.string().min(20, "Alasan minimal 20 karakter").max(1000),
    nilaiBaru: z.coerce.number().positive().optional(),
  }).safeParse({ ...Object.fromEntries(fd), nilaiBaru: fd.get("nilaiBaru") || undefined });
  if (!p.success) redirect(`${path}?err=${enc(p.error.issues[0].message)}`);
  return run(
    path,
    () => svc.requestReversal(s.userId, {
      pengajuanId: p.data.pengajuanId,
      jenis: p.data.jenis,
      nilaiBaru: p.data.jenis === "KOREKSI_NILAI" ? p.data.nilaiBaru ?? null : null,
      alasan: p.data.alasan,
    }).then(() => undefined),
    "Permintaan reversal dibuat.",
  );
}
export async function reversalDecideAction(fd: FormData) {
  const s = await requireRole("KEMOS_APPROVER", "KOMDIGI_ADMIN");
  const path = back(fd);
  return run(path, () => svc.decideReversal(s.userId, idSchema.parse(fd.get("id")), fd.get("setuju") === "1"), "Keputusan reversal tercatat.");
}
export async function reversalApplyAction(fd: FormData) {
  const s = await requireRole("KEMOS_APPROVER", "KOMDIGI_ADMIN");
  const path = back(fd);
  return run(path, () => svc.applyReversal(s.userId, idSchema.parse(fd.get("id"))).then(() => undefined), "Reversal diterapkan pada pengajuan.");
}

// ---- Catatan Pengawas (Human-in-the-Loop) ----
export async function catatPengawasAction(fd: FormData) {
  const s = await requireRole("KEC_KASI", "KEMOS_VERIFIKATOR", "KEMOS_APPROVER", "KOMDIGI_ADMIN");
  const path = back(fd, "/pengawas");
  const rawPid = String(fd.get("pengajuanId") ?? "").trim();
  const p = z.object({
    pengajuanId: z.string().uuid().nullable(),
    kategori: z.enum(["DATA_TIDAK_SESUAI", "NOMINAL_JANGGAL", "DOKUMEN_DIRAGUKAN", "DUPLIKASI_LAPANGAN", "LAINNYA"]),
    uraian: z.string().min(10, "Uraian laporan minimal 10 karakter").max(1000),
  }).safeParse({
    pengajuanId: rawPid ? rawPid : null,
    kategori: fd.get("kategori"),
    uraian: String(fd.get("uraian") ?? "").trim(),
  });
  if (!p.success) redirect(`${path}?err=${enc(p.error.issues[0].message)}`);
  return run(path, () => svc.buatCatatanPengawas(s.userId, p.data).then(() => undefined), "Catatan laporan pengawas tersimpan.");
}

export async function tindakPengawasAction(fd: FormData) {
  const s = await requireRole("KEC_KASI", "KEMOS_VERIFIKATOR", "KEMOS_APPROVER", "KOMDIGI_ADMIN");
  const path = back(fd, "/pengawas");
  const p = z.object({
    id: z.string().uuid(),
    status: z.enum(["DITINDAKLANJUTI", "SELESAI"]),
    tindakLanjut: z.string().min(5, "Catatan tindak lanjut minimal 5 karakter").max(800),
  }).safeParse({
    id: fd.get("id"),
    status: fd.get("status"),
    tindakLanjut: String(fd.get("tindakLanjut") ?? "").trim(),
  });
  if (!p.success) redirect(`${path}?err=${enc(p.error.issues[0].message)}`);
  return run(
    path,
    () => svc.updateCatatanPengawas(s.userId, p.data.id, p.data.status, p.data.tindakLanjut),
    "Status laporan pengawas diperbarui.",
  );
}

// ---- Komdigi Admin & God Mode ----
export async function auditCheckpointAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  return run(back(fd, "/komdigi/audit"), async () => {
    const r = await svc.checkpointAuditChain(s.userId);
    if (!r.ok) throw new Error(`Integritas rantai putus di catatan #${r.broken_id}`);
    return `Verifikasi penuh berhasil (${r.total_entries} catatan utuh). Checkpoint disimpan (head: ${r.head_hash}).`;
  }, "Checkpoint audit tersimpan.");
}
export async function configRequestAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const path = back(fd, "/komdigi/konfigurasi");
  const p = z.object({
    newValue: rp,
    alasan: z.string().min(15, "Alasan minimal 15 karakter").max(500),
  }).safeParse({ newValue: fd.get("newValue"), alasan: fd.get("alasan") });
  if (!p.success) redirect(`${path}?err=${enc(p.error.issues[0].message)}`);
  return run(
    path,
    () => svc.requestConfigChange(s.userId, "threshold_4eyes", String(Math.round(p.data.newValue)), p.data.alasan).then(() => undefined),
    "Usulan perubahan ambang batas 4-mata dibuat. Menunggu persetujuan Admin kedua.",
  );
}
export async function configDecideAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const setuju = fd.get("setuju") === "1";
  return run(
    back(fd, "/komdigi/konfigurasi"),
    () => svc.decideConfigChange(s.userId, idSchema.parse(fd.get("id")), setuju),
    setuju ? "Perubahan ambang batas 4-mata disetujui dan langsung berlaku." : "Usulan perubahan konfigurasi ditolak.",
  );
}

export async function adminGenerateDataAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const count = z.coerce.number().int().min(1).max(25).catch(8).parse(fd.get("count"));
  return run("/admin", async () => {
    const r = await svc.adminAutoGenerateDemo(s.userId, count);
    return `Berhasil generate ${r.createdUsers} akun baru & ${r.createdPengajuan} data pengajuan simulasi.`;
  }, "Data demo di-generate.");
}

export async function adminDeleteAllDataAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  if (String(fd.get("konfirmasi") ?? "").trim() !== "HAPUS SEMUA") {
    redirect(`/admin?err=${enc('Ketik tepat "HAPUS SEMUA" untuk menghapus seluruh data.')}`);
  }
  return run("/admin", async () => {
    const r = await svc.adminDeleteAllData(s.userId);
    return `Seluruh data transaksional dihapus (${r.pengajuan} pengajuan, ${r.warga} warga, ${r.users} akun non-admin). Akun Admin tetap aman.`;
  }, "Data dihapus.");
}

export async function adminCreateUserAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const p = z.object({
    username: z.string().regex(/^[a-z0-9_]{3,40}$/, "Username wajib 3-40 huruf kecil, angka, atau _"),
    password: z.string().min(6, "Password minimal 6 karakter").max(128),
    nama: z.string().min(2).max(120),
    role: z.enum([
      "MASYARAKAT",
      "KEC_OPERATOR",
      "KEC_KASI",
      "KEMOS_VERIFIKATOR",
      "KEMOS_APPROVER",
      "KEMOS_BENDAHARA",
      "KOMDIGI_ADMIN",
    ]),
    kecamatanId: z.string().optional(),
    nik: z.string().optional(),
    kelurahanId: z.string().optional(),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) redirect(`/admin?err=${enc(p.error.issues[0].message)}`);
  return run("/admin", async () => {
    await svc.adminCreateUser(s.userId, {
      username: p.data.username,
      password: p.data.password,
      nama: p.data.nama,
      role: p.data.role,
      kecamatanId: p.data.kecamatanId ? Number(p.data.kecamatanId) : null,
      nik: p.data.nik ?? null,
      kelurahanId: p.data.kelurahanId ? Number(p.data.kelurahanId) : null,
    });
    return `Akun ${p.data.username} (${p.data.role}) berhasil dibuat.`;
  }, "Akun dibuat.");
}

export async function adminUpdateUserAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const p = z.object({
    userId: z.string().uuid(),
    nama: z.string().min(2).max(120),
    role: z.enum([
      "MASYARAKAT",
      "KEC_OPERATOR",
      "KEC_KASI",
      "KEMOS_VERIFIKATOR",
      "KEMOS_APPROVER",
      "KEMOS_BENDAHARA",
      "KOMDIGI_ADMIN",
    ]),
    kecamatanId: z.string().optional(),
    aktif: z.string().optional(),
    newPassword: z.string().optional(),
  }).safeParse(Object.fromEntries(fd));
  if (!p.success) redirect(`/admin?err=${enc(p.error.issues[0].message)}`);
  return run("/admin", () => svc.adminUpdateUser(s.userId, p.data.userId, {
    nama: p.data.nama,
    role: p.data.role,
    kecamatanId: p.data.kecamatanId ? Number(p.data.kecamatanId) : null,
    aktif: p.data.aktif === "1",
    newPassword: p.data.newPassword ?? null,
  }).then(() => undefined), "Data akun diperbarui.");
}

export async function adminDeleteUserAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const userId = idSchema.parse(fd.get("userId"));
  return run("/admin", () => svc.adminDeleteUser(s.userId, userId).then(() => undefined), "Akun dan data terkait berhasil dihapus.");
}

export async function adminManipulatePengajuanAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const rawSetujui = String(fd.get("nilaiDisetujui") ?? "").trim();
  const p = z.object({
    id: z.string().uuid(),
    status: z.enum([
      "SUBMITTED", "VERIFIED_KEC", "IN_BATCH", "BATCH_SUBMITTED",
      "VERIFIED", "APPROVED", "DISBURSED", "RECEIVED", "REJECTED", "CANCELLED",
    ]),
    nilaiDiajukan: rp,
    nilaiDisetujui: rawSetujui ? rp : z.null(),
    alasan: z.string().min(10, "Alasan minimal 10 karakter").max(1000),
    catatanTolak: z.string().optional(),
  }).safeParse({
    id: fd.get("id"),
    status: fd.get("status"),
    nilaiDiajukan: fd.get("nilaiDiajukan"),
    nilaiDisetujui: rawSetujui ? rawSetujui : null,
    alasan: String(fd.get("alasan") ?? "").trim(),
    catatanTolak: String(fd.get("catatanTolak") ?? "").trim(),
  });
  if (!p.success) redirect(`/admin?err=${enc(p.error.issues[0].message)}`);
  return run(
    "/admin",
    () => svc.adminManipulatePengajuan(s.userId, p.data.id, {
      status: p.data.status,
      nilaiDiajukan: p.data.nilaiDiajukan,
      nilaiDisetujui: p.data.nilaiDisetujui,
      alasan: p.data.alasan,
      catatanTolak: p.data.catatanTolak || null,
    }).then(() => undefined),
    "Pengajuan berhasil dimanipulasi via God Mode.",
  );
}

export async function adminDeletePengajuanAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const id = idSchema.parse(fd.get("id"));
  return run("/admin", () => svc.adminDeletePengajuan(s.userId, id).then(() => undefined), "Pengajuan berhasil dihapus permanen.");
}
