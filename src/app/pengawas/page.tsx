import Link from "next/link";
import { catatPengawasAction, tindakPengawasAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { ROLE_LABEL, tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Catatan Pengawas · Human-in-the-Loop" };

const KATEGORI_LABEL: Record<string, string> = {
  DATA_TIDAK_SESUAI: "Data Penerima Tidak Sesuai",
  NOMINAL_JANGGAL: "Nominal Janggal / Tidak Wajar",
  DOKUMEN_DIRAGUKAN: "Dokumen Lampiran Diragukan",
  DUPLIKASI_LAPANGAN: "Indikasi Duplikasi di Lapangan",
  LAINNYA: "Temuan Pengawasan Lainnya",
};

const CATATAN_TONE: Record<string, string> = {
  TERCATAT: "border border-[#E8913C]/60 bg-[#0A0C0E] text-[#E8913C]",
  DITINDAKLANJUTI: "border border-[#2E6B72] bg-[#0A0C0E] text-[#6dc4ce]",
  SELESAI: "border border-emerald-500/45 bg-[#0A0C0E] text-emerald-300",
};

export default async function PengawasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string; status?: string }>;
}) {
  const s = await requireRole("KEC_KASI", "KEMOS_VERIFIKATOR", "KEMOS_APPROVER", "KOMDIGI_ADMIN");
  const sp = await searchParams;
  const statusFilter = sp.status && ["TERCATAT", "DITINDAKLANJUTI", "SELESAI"].includes(sp.status) ? sp.status : undefined;

  const [allCatatan, pengajuanList] = await Promise.all([
    svc.listCatatanPengawas(s.userId),
    svc.listPengajuan(s.userId, { limit: 100 }),
  ]);

  const rows = statusFilter ? allCatatan.filter((c) => c.status === statusFilter) : allCatatan;
  const openCount = allCatatan.filter((c) => c.status === "TERCATAT").length;
  const progressCount = allCatatan.filter((c) => c.status === "DITINDAKLANJUTI").length;

  return (
    <ActorShell
      session={s}
      badge="Pengawasan Manual · Human-in-the-Loop"
      title="Pencatatan Laporan Pengawas Setempat"
      subtitle="Aplikasi hanya mencatat; penilaian kejanggalan atau laporan ketidaksesuaian diinput manual oleh pengawas lapangan maupun pejabat terkait."
      navBadges={{ "/pengawas": openCount }}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat label="Laporan Baru (Tercatat)" value={openCount} accent="amber" />
        <Stat label="Sedang Ditindaklanjuti" value={progressCount} accent="sky" />
        <Stat label="Total Catatan Pengawas" value={allCatatan.length} accent="indigo" />
      </div>

      <Card
        title="Catat Laporan Ketidaksesuaian Baru"
        subtitle="Pilih berkas pengajuan terkait (opsional) dan uraikan temuan lapangan untuk tercatat di audit log"
        className="mb-6"
      >
        <form action={catatPengawasAction} className="grid gap-3 md:grid-cols-4">
          <input type="hidden" name="back" value="/pengawas" />
          <div className="md:col-span-2">
            <label htmlFor="cp-pg">Pengajuan Terkait (Opsional)</label>
            <select id="cp-pg" name="pengajuanId" defaultValue="">
              <option value="">— Laporan Umum Wilayah / Tanpa Nomor —</option>
              {pengajuanList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.no_pengajuan} — {p.nama} (NIK {svc.viewNik(p)}) · {p.kecamatan}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cp-kat">Kategori Temuan</label>
            <select id="cp-kat" name="kategori" defaultValue="DATA_TIDAK_SESUAI">
              {Object.entries(KATEGORI_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button className="btn w-full">Simpan Catatan Pengawas</button>
          </div>
          <div className="md:col-span-4">
            <label htmlFor="cp-uraian">Uraian Temuan / Ketidaksesuaian (min. 10 karakter)</label>
            <textarea
              id="cp-uraian"
              name="uraian"
              rows={2}
              minLength={10}
              required
              placeholder="Contoh: Warga atas nama tersebut sudah pindah domisili menurut keterangan RT setempat, perlu peninjauan ulang sebelum SP2D."
            />
          </div>
        </form>
      </Card>

      <Card
        title="Daftar Catatan Pengawas"
        right={
          <form method="get" className="flex items-center gap-2">
            <select name="status" defaultValue={statusFilter ?? ""} className="w-44 py-1.5 text-xs">
              <option value="">Semua status</option>
              <option value="TERCATAT">Tercatat</option>
              <option value="DITINDAKLANJUTI">Ditindaklanjuti</option>
              <option value="SELESAI">Selesai</option>
            </select>
            <button className="btn btn-ghost py-1.5 text-xs">Filter</button>
          </form>
        }
      >
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#6C7378]">Belum ada catatan pengawas manual.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.id} className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-full px-2.5 py-0.5 font-semibold ${CATATAN_TONE[r.status]}`}>{r.status}</span>
                    <span className="font-bold text-[#EDE7DC]">{KATEGORI_LABEL[r.kategori] ?? r.kategori}</span>
                    {r.pengajuan_id && r.no_pengajuan && (
                      <Link href={`/pengajuan/${r.pengajuan_id}`} className="font-mono font-bold text-[#E8913C] hover:underline">
                        {r.no_pengajuan} ({r.nama_warga})
                      </Link>
                    )}
                  </div>
                  <span className="num text-xs text-[#6C7378]">{tgl(r.created_at)}</span>
                </div>

                <p className="mt-2 text-sm text-[#EDE7DC]">{r.uraian}</p>
                <p className="mt-1 text-xs text-[#9EA5A8]">
                  Dicatat oleh <b className="text-[#EDE7DC]">{r.pelapor_nama}</b> ({ROLE_LABEL[r.pelapor_role] ?? r.pelapor_role})
                  {r.kecamatan ? ` · Kec. ${r.kecamatan}` : ""}
                </p>

                {r.catatan_tindak_lanjut && (
                  <p className="mt-2 border-l-2 border-[#2E6B72] pl-3 text-xs text-[#6dc4ce]">
                    Tindak lanjut ({r.penindak_nama ?? "Pengawas"}): {r.catatan_tindak_lanjut}
                  </p>
                )}

                {r.status !== "SELESAI" && (
                  <form action={tindakPengawasAction} className="mt-3 flex flex-wrap items-center gap-2 border-t border-[rgba(237,231,220,0.1)] pt-3">
                    <input type="hidden" name="back" value="/pengawas" />
                    <input type="hidden" name="id" value={r.id} />
                    <select name="status" defaultValue="DITINDAKLANJUTI" className="w-40 py-1 text-xs">
                      <option value="DITINDAKLANJUTI">Ditindaklanjuti</option>
                      <option value="SELESAI">Tandai Selesai</option>
                    </select>
                    <input
                      name="tindakLanjut"
                      placeholder="Catatan tindak lanjut pengawas (min. 5 karakter)…"
                      minLength={5}
                      required
                      className="min-w-56 flex-1 py-1 text-xs"
                    />
                    <button className="btn btn-ok">Perbarui Status</button>
                  </form>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </ActorShell>
  );
}
