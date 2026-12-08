"use client";

import { useState } from "react";
import { STATUS_DESC, STATUS_LABEL, STATUS_TONE, rupiah, tgl } from "@/lib/format";

type Hasil = {
  no_pengajuan: string;
  status: string;
  program: string;
  kelurahan: string;
  kecamatan: string;
  diajukan_pada: string;
  nilai_disetujui: string | null;
  riwayat: { status: string; at: string }[];
};

const STEPS = [
  { key: "SUBMITTED", label: "Diajukan" },
  { key: "VERIFIED_KEC", label: "Verif. Kec." },
  { key: "BATCH_SUBMITTED", label: "Rekap Kasi" },
  { key: "VERIFIED", label: "Verif. Kemensos" },
  { key: "APPROVED", label: "Disetujui" },
  { key: "DISBURSED", label: "SP2D" },
  { key: "RECEIVED", label: "Diterima" },
];

export function LacakForm() {
  const [hasil, setHasil] = useState<Hasil | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setErr(null); setHasil(null);
    const fd = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/lacak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ no: fd.get("no"), nik: fd.get("nik") }),
      });
      const j = await r.json();
      if (!r.ok) setErr(j.error ?? "Terjadi kesalahan.");
      else setHasil(j);
    } catch {
      setErr("Tidak dapat terhubung ke server.");
    }
    setBusy(false);
  }

  const reached = new Set(hasil?.riwayat.map((r) => r.status) ?? []);

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <form onSubmit={submit} className="panel space-y-4 rounded-md p-5 sm:p-6 lg:col-span-2">
        <div>
          <label htmlFor="no">Nomor pengajuan</label>
          <input id="no" name="no" placeholder="BNS-2026-000001" required pattern="BNS-\d{4}-\d{6}" />
        </div>
        <div>
          <label htmlFor="nik">NIK (16 digit)</label>
          <input id="nik" name="nik" inputMode="numeric" maxLength={16} pattern="\d{16}" required autoComplete="off" placeholder="16 digit angka tanpa spasi" />
        </div>
        <button className="btn w-full py-2.5" disabled={busy}>{busy ? "Mencari data…" : "Lacak Pengajuan"}</button>
        <p className="text-xs leading-relaxed text-[#6C7378]">
          NIK dicocokkan melalui <i>blind index</i> HMAC-SHA256 dan tidak pernah ditampilkan kembali. Laju percobaan dibatasi demi privasi.
        </p>
      </form>

      <div className="lg:col-span-3">
        {err && (
          <div role="alert" className="rounded-md border border-rose-500/40 bg-[#101317] px-4 py-3 text-sm font-medium text-rose-300">
            {err}
          </div>
        )}
        {!err && !hasil && (
          <div className="panel rounded-md p-8 text-center">
            <p className="font-display text-sm font-bold text-[#EDE7DC]">Hasil pelacakan akan tampil di sini</p>
            <p className="mt-1 text-xs text-[#9EA5A8]">Masukkan nomor pengajuan dan 16 digit NIK Anda untuk melihat posisi proses dan riwayat audit.</p>
          </div>
        )}
        {hasil && (
          <div className="panel rounded-md p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(237,231,220,0.13)] pb-4">
              <div>
                <p className="eyebrow text-[#6C7378]">Nomor Pengajuan</p>
                <p className="font-mono text-base font-bold text-[#EDE7DC]">{hasil.no_pengajuan}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_TONE[hasil.status]}`}>
                {STATUS_LABEL[hasil.status] ?? hasil.status}
              </span>
            </div>
            <p className="mt-3 text-xs text-[#9EA5A8]">{STATUS_DESC[hasil.status]}</p>

            <dl className="mt-4 grid grid-cols-2 gap-3 border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5 text-sm sm:grid-cols-4">
              <div><dt className="eyebrow text-[#6C7378]">Program</dt><dd className="mt-1 font-semibold text-[#EDE7DC]">{hasil.program}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Wilayah</dt><dd className="mt-1 text-[#9EA5A8]">{hasil.kelurahan}, {hasil.kecamatan}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Diajukan</dt><dd className="num mt-1 text-[#9EA5A8]">{tgl(hasil.diajukan_pada)}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Disetujui</dt><dd className="num mt-1 font-bold text-[#E8913C]">{rupiah(hasil.nilai_disetujui)}</dd></div>
            </dl>

            {hasil.status !== "REJECTED" && hasil.status !== "CANCELLED" && (
              <div className="mt-5">
                <p className="eyebrow mb-2.5 text-[#6C7378]">Tahapan Penyaluran</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-7">
                  {STEPS.map((st, idx) => {
                    const done = reached.has(st.key) || hasil.status === st.key;
                    return (
                      <div key={st.key} className={`rounded border px-2 py-2 text-center text-[11px] font-semibold ${done ? "border-[#E8913C] bg-[#0A0C0E] text-[#EDE7DC]" : "border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] text-[#6C7378]"}`}>
                        <span className={`num block text-[10px] ${done ? "text-[#E8913C]" : "text-[#6C7378]"}`}>{idx + 1}</span>
                        {st.label}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <h3 className="eyebrow mb-3 mt-6 text-[#6C7378]">Riwayat Tercatat di Jejak Audit</h3>
            <ol className="space-y-2.5 border-l border-[rgba(237,231,220,0.18)] pl-4">
              {hasil.riwayat.map((r, i) => (
                <li key={i} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#E8913C]" />
                  <b className="text-[#EDE7DC]">{STATUS_LABEL[r.status] ?? r.status}</b>
                  <span className="num ml-2 text-xs text-[#6C7378]">{tgl(r.at)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
