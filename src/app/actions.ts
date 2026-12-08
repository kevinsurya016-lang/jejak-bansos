"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import {
  changePassword,
  completeMfaLogin,
  confirmMfaEnrollment,
  disableMfa,
  login,
  requireRole,
  revokeOtherSessions,
  setSessionCookie,
} from "@/lib/auth";
import { extractClientIp } from "@/lib/http";
import { humanError, ROLE_HOME } from "@/lib/format";
import * as svc from "@/lib/services";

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
  "/komdigi/anomali",
  "/komdigi/audit",
  "/komdigi/konfigurasi",
  "/komdigi/reversal",
  "/keamanan",
]);

const back = (fd: FormData, fallback = "/") => {
  const b = String(fd.get("back") ?? "");
  return ALLOWED_BACK.has(b) ? b : fallback;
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
  let next = String(fd.get("next") ?? "");
  if (!next.startsWith("/") || next.startsWith("//")) next = "";
  const meta = await clientMeta();
  const r = await login(username, password, meta.ip, meta.ua);
  if (!r.ok) redirect(`/login?err=${enc(r.error)}`);
  await setSessionCookie(r.token, r.mfaRequired);
  if (r.mfaRequired) redirect(`/login/mfa${next ? `?next=${enc(next)}` : ""}`);
  redirect(next && ALLOWED_BACK.has(next) ? next : ROLE_HOME[r.role] ?? "/");
}

export async function mfaVerifyAction(fd: FormData) {
  const code = String(fd.get("code") ?? "").trim();
  let next = String(fd.get("next") ?? "");
  if (!next.startsWith("/") || next.startsWith("//")) next = "";
  const meta = await clientMeta();
  const r = await completeMfaLogin(code, meta.ip);
  if (!r.ok) redirect(`/login/mfa?err=${enc(r.error)}${next ? `&next=${enc(next)}` : ""}`);
  redirect(next && ALLOWED_BACK.has(next) ? next : ROLE_HOME[r.role] ?? "/");
}

// ---- Keamanan akun (semua peran) ----
export async function changePasswordAction(fd: FormData) {
  const s = await requireRole();
  const currentPw = String(fd.get("currentPassword") ?? "");
  const newPw = String(fd.get("newPassword") ?? "");
  const confirmPw = String(fd.get("confirmPassword") ?? "");
  if (newPw !== confirmPw) redirect(`/keamanan?err=${enc("Konfirmasi password baru tidak sama.")}`);
  try {
    await changePassword(s.userId, currentPw, newPw);
  } catch (e) {
    redirect(`/keamanan?err=${enc(e instanceof Error ? e.message : humanError(e))}`);
  }
  redirect(`/keamanan?msg=${enc("Password berhasil diperbarui dan sesi perangkat lain telah dicabut.")}`);
}

export async function revokeSessionsAction() {
  const s = await requireRole();
  return run("/keamanan", async () => {
    const n = await revokeOtherSessions(s.userId);
    return `${n} sesi perangkat lain berhasil dicabut.`;
  }, "Sesi perangkat lain dicabut.");
}

export async function mfaEnableAction(fd: FormData) {
  const s = await requireRole();
  const secret = String(fd.get("secret") ?? "").trim().toUpperCase();
  const code = String(fd.get("code") ?? "").trim();
  let recovery: string[];
  try {
    recovery = await confirmMfaEnrollment(s.userId, secret, code);
  } catch (e) {
    redirect(`/keamanan?err=${enc(e instanceof Error ? e.message : humanError(e))}`);
  }
  redirect(`/keamanan?msg=${enc("MFA TOTP berhasil diaktifkan! Simpan kode pemulihan di bawah ini di tempat aman.")}&recovery=${enc(recovery.join(","))}`);
}

export async function mfaDisableAction(fd: FormData) {
  const s = await requireRole();
  const currentPw = String(fd.get("currentPassword") ?? "");
  const code = String(fd.get("code") ?? "").trim();
  try {
    await disableMfa(s.userId, currentPw, code);
  } catch (e) {
    redirect(`/keamanan?err=${enc(e instanceof Error ? e.message : humanError(e))}`);
  }
  redirect(`/keamanan?msg=${enc("MFA berhasil dinonaktifkan.")}`);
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

// ---- Komdigi ----
export async function anomalyAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
  return run(back(fd, "/komdigi/anomali"), () => svc.closeAnomaly(s.userId, idSchema.parse(fd.get("id")), fd.get("confirmed") === "1").then(() => undefined), "Anomali ditutup.");
}
export async function anomalyScanAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
  return run(back(fd, "/komdigi/anomali"), async () => {
    const n = await svc.runAnomalyScan(s.userId);
    return n > 0 ? `Pemindaian selesai: ${n} anomali baru terdeteksi.` : "Pemindaian selesai: tidak ada anomali baru.";
  }, "Pemindaian selesai.");
}
export async function auditCheckpointAction(fd: FormData) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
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
    "Usulan perubahan ambang batas 4-mata dibuat. Menunggu persetujuan Admin Komdigi kedua.",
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
