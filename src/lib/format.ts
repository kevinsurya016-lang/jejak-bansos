export const rupiah = (n: number | string | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n));

export const tgl = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(d)) : "—";

export const STATUS_LABEL: Record<string, string> = {
  SUBMITTED: "Diajukan",
  VERIFIED_KEC: "Terverifikasi Kecamatan",
  IN_BATCH: "Masuk Rekap Kecamatan",
  BATCH_SUBMITTED: "Dikirim ke Kemensos",
  VERIFIED: "Terverifikasi Kemensos",
  APPROVED: "Disetujui",
  DISBURSED: "Dana Disalurkan",
  RECEIVED: "Diterima Penerima",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan (Reversal)",
};

export const STATUS_DESC: Record<string, string> = {
  SUBMITTED: "Pengajuan tercatat dan menunggu verifikasi lapangan petugas kecamatan.",
  VERIFIED_KEC: "Data dan kondisi penerima lolos verifikasi kecamatan, menunggu masuk rekap.",
  IN_BATCH: "Pengajuan tergabung dalam draft rekap kecamatan, menunggu pengiriman Kasi.",
  BATCH_SUBMITTED: "Rekap telah dikirim Kasi Kecamatan ke Kemensos untuk verifikasi kelayakan.",
  VERIFIED: "Verifikator Kemensos telah menetapkan nilai bantuan; menunggu persetujuan Approver.",
  APPROVED: "Disetujui pejabat berwenang (dengan 4-mata bila melebihi ambang); menunggu penyaluran SP2D.",
  DISBURSED: "Dana telah disalurkan oleh Bendahara Kemensos dan memiliki nomor SP2D.",
  RECEIVED: "Penerimaan bantuan telah dikonfirmasi beserta bukti terima yang valid.",
  REJECTED: "Pengajuan ditolak beserta catatan alasan yang tercatat pada jejak audit.",
  CANCELLED: "Pengajuan dibatalkan melalui prosedur reversal 2-approver yang tercatat.",
};

export const STATUS_TONE: Record<string, string> = {
  SUBMITTED: "border border-[rgba(237,231,220,0.2)] bg-[#0A0C0E] text-[#9EA5A8]",
  VERIFIED_KEC: "border border-[#2E6B72] bg-[#0A0C0E] text-[#6dc4ce]",
  IN_BATCH: "border border-[#2E6B72] bg-[#0A0C0E] text-[#6dc4ce]",
  BATCH_SUBMITTED: "border border-[rgba(237,231,220,0.3)] bg-[#0A0C0E] text-[#EDE7DC]",
  VERIFIED: "border border-[#E8913C]/60 bg-[#0A0C0E] text-[#E8913C]",
  APPROVED: "border border-emerald-500/45 bg-[#0A0C0E] text-emerald-300",
  DISBURSED: "border border-[#2E6B72] bg-[#0A0C0E] text-teal-300",
  RECEIVED: "border border-emerald-400/60 bg-[#0A0C0E] text-emerald-200",
  REJECTED: "border border-rose-500/45 bg-[#0A0C0E] text-rose-300",
  CANCELLED: "border border-[#E8913C]/70 bg-[#0A0C0E] text-[#E8913C]",
};

export const ROLE_LABEL: Record<string, string> = {
  MASYARAKAT: "Masyarakat",
  KEC_OPERATOR: "Operator Kecamatan",
  KEC_KASI: "Kasi Kecamatan",
  KEMOS_VERIFIKATOR: "Verifikator Kemensos",
  KEMOS_APPROVER: "Approver Kemensos",
  KEMOS_BENDAHARA: "Bendahara Kemensos",
  KOMDIGI_ADMIN: "Admin Komdigi (God Mode)",
  SYSTEM: "Sistem",
};

export const ROLE_HOME: Record<string, string> = {
  MASYARAKAT: "/masyarakat",
  KEC_OPERATOR: "/kecamatan",
  KEC_KASI: "/kecamatan",
  KEMOS_VERIFIKATOR: "/kemensos",
  KEMOS_APPROVER: "/kemensos",
  KEMOS_BENDAHARA: "/kemensos",
  KOMDIGI_ADMIN: "/admin",
};

/** Terjemahkan error DB ("KODE: pesan") menjadi pesan Bahasa Indonesia ramah pengguna. */
const ERR: Record<string, string> = {
  AUDIT_CONTEXT_MISSING: "Sesi tidak valid. Silakan login ulang.",
  AUDIT_LOG_IMMUTABLE: "Jejak audit tidak dapat diubah.",
  DUPLIKAT_NIK: "Warga ini sudah memiliki pengajuan aktif pada program yang sama.",
  PROGRAM_EKSKLUSIF: "Kombinasi program ini dilarang oleh aturan eksklusi program.",
  "4EYES_REQUIRED": "Nilai di atas ambang batas wajib disetujui oleh dua approver berbeda.",
  "4EYES_VIOLATION": "Co-approver harus orang yang berbeda dari approver pertama.",
  PENGAJUAN_IMMUTABLE: "Pengajuan yang sudah disetujui tidak dapat diubah langsung. Gunakan reversal 2-approver.",
  PENGAJUAN_CORE_IMMUTABLE: "Data inti pengajuan (NIK, program, wilayah, nilai diajukan, alasan) tidak dapat diubah setelah dibuat.",
  APPROVED_BY_IMMUTABLE: "Approver pertama yang sudah tercatat tidak dapat diganti.",
  PENYALURAN_WAJIB: "Status DISBURSED hanya sah melalui pencatatan penyaluran SP2D oleh Bendahara.",
  SOD_VIOLATION: "Pemisahan tugas dilanggar: satu orang tidak boleh memproses dan menyalurkan pengajuan yang sama.",
  TRANSISI_STATUS_INVALID: "Perubahan status tidak diizinkan dari status saat ini.",
  ROLE_FORBIDDEN: "Peran Anda tidak berwenang melakukan tindakan ini.",
  ACTOR_MISMATCH: "Identitas pelaku tidak sesuai.",
  LINTAS_KECAMATAN: "Data berada di luar wilayah kecamatan Anda.",
  NILAI_WAJIB: "Nilai yang disetujui wajib diisi.",
  NILAI_MELEBIHI_PENGAJUAN: "Nilai disetujui tidak boleh melebihi nilai yang diajukan.",
  NILAI_TIDAK_SESUAI: "Nilai penyaluran harus sama dengan nilai yang disetujui.",
  ALASAN_TOLAK_WAJIB: "Alasan penolakan wajib diisi (minimal 5 karakter).",
  BATCH_INVALID: "Rekap harus berstatus DRAFT dan memiliki minimal 1 pengajuan.",
  BATCH_IMMUTABLE: "Rekap yang sudah dikirim tidak dapat diubah.",
  REVERSAL_INVALID: "Permintaan reversal tidak valid pada kondisi saat ini.",
  REVERSAL_IMMUTABLE: "Reversal sudah final dan tidak dapat diubah.",
  CONFIG_INVALID: "Permintaan perubahan konfigurasi tidak valid.",
  CONFIG_IMMUTABLE: "Konfigurasi sistem hanya dapat diubah lewat persetujuan 4-mata (2 Admin Komdigi).",
  KELURAHAN_MISMATCH: "Kelurahan harus sama dengan domisili warga.",
  NIK_INVALID: "NIK harus 16 digit angka.",
  NIK_WILAYAH_LAIN: "NIK ini sudah terdaftar di wilayah kecamatan lain. Hubungi Admin untuk pemindahan domisili.",
  BUKTI_TERIMA_WAJIB: "Unggah bukti penerimaan (foto/dokumen) yang valid terlebih dahulu sebelum konfirmasi terima.",
  USERNAME_INVALID: "Username wajib 4-32 karakter huruf kecil, angka, atau garis bawah (_).",
  USERNAME_TAKEN: "Username sudah terdaftar, silakan pilih username lain.",
  KECAMATAN_WAJIB: "Operator dan Kasi Kecamatan wajib memiliki wilayah kecamatan.",
  ADMIN_SELF_LOCKOUT: "Admin tidak dapat menonaktifkan atau menurunkan peran akunnya sendiri.",
  ADMIN_SELF_DELETE: "Admin tidak dapat menghapus akun yang sedang digunakan untuk login.",
  CATATAN_IMMUTABLE: "Laporan awal pengawas bersifat permanen dan hanya dapat ditambah tindak lanjutnya.",
  FORBIDDEN: "Anda tidak berwenang.",
};

export function humanError(e: unknown): string {
  const err = e as { message?: string; code?: string; constraint?: string };
  const m = err?.message ?? "";
  const code = m.split(":")[0].trim();
  if (ERR[code]) return ERR[code];
  if (err?.code === "23505") {
    if (err.constraint?.includes("nik_hmac")) return "NIK sudah terdaftar pada wilayah lain atau sistem.";
    if (err.constraint === "ux_reversal_active_pengajuan") return "Pengajuan ini masih memiliki permintaan reversal yang belum selesai.";
    return "Data duplikat terdeteksi.";
  }
  if (err?.code === "23514") {
    if (err.constraint === "chk_batch_4eyes") return "Pembuat rekap tidak boleh mengirimkannya sendiri (4-eyes).";
    if (err.constraint === "chk_cfg_4eyes") return "Pengaju perubahan konfigurasi tidak boleh menyetujuinya sendiri (4-eyes).";
    if (err.constraint?.startsWith("chk_sod")) return "Pemisahan tugas dilanggar: satu orang tidak boleh memegang dua peran pada pengajuan yang sama.";
    return "Data tidak memenuhi aturan validasi.";
  }
  if (err?.code === "42501") return "Akses ditolak oleh basis data.";
  return "Terjadi kesalahan. Silakan coba lagi.";
}

/**
 * Sanitasi sel CSV (RFC 4180) + pencegahan CSV Formula Injection (=, +, -, @, TAB, CR).
 */
export function sanitizeCsvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
