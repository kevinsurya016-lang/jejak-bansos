import Link from "next/link";
import { wargaKonfirmasiTerimaAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah, STATUS_LABEL, STATUS_TONE, tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengajuan Saya · Masyarakat" };

export default async function MasyarakatPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; status?: string }> }) {
  const s = await requireRole("MASYARAKAT");
  const sp = await searchParams;
  const statusFilter = sp.status && sp.status in STATUS_LABEL ? sp.status : undefined;
  const [warga, allList, list] = await Promise.all([
    svc.myWarga(s.userId),
    svc.listPengajuan(s.userId, { limit: 100 }),
    svc.listPengajuan(s.userId, { status: statusFilter, limit: 100 }),
  ]);

  const aktifCount = allList.filter((p) => !["REJECTED", "CANCELLED", "RECEIVED"].includes(p.status)).length;
  const diterimaCount = allList.filter((p) => p.status === "RECEIVED" || p.status === "DISBURSED").length;

  return (
    <ActorShell
      session={s}
      badge="Portal Warga (Masyarakat)"
      title="Pengajuan Bantuan Saya"
      subtitle="Pantau progres verifikasi hingga pencairan dana, atau klik nomor pengajuan untuk melihat timeline audit dan mencetak bukti."
      actions={
        <>
          <Link href="/lacak" className="btn btn-ghost">Lacak Publik</Link>
          <Link href="/masyarakat/ajukan" className="btn">+ Ajukan Bantuan Baru</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat label="Total Pengajuan" value={allList.length} accent="indigo" />
        <Stat label="Sedang Diproses" value={aktifCount} accent="sky" />
        <Stat label="Disalurkan / Diterima" value={diterimaCount} accent="emerald" />
      </div>

      {warga && (
        <Card title="Profil Penerima Terverifikasi" className="mb-6">
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div><dt className="eyebrow text-[#6C7378]">Nama Lengkap</dt><dd className="mt-1 font-bold text-[#EDE7DC]">{warga.nama}</dd></div>
            <div><dt className="eyebrow text-[#6C7378]">NIK</dt><dd className="mt-1 font-mono text-[#E8913C]">{svc.viewNik(warga)}</dd></div>
            <div><dt className="eyebrow text-[#6C7378]">Wilayah Domisili</dt><dd className="mt-1 text-[#9EA5A8]">{warga.kelurahan}, Kec. {warga.kecamatan}</dd></div>
          </dl>
        </Card>
      )}

      <Card
        title="Riwayat Pengajuan Saya"
        subtitle="Klik nomor pengajuan untuk melihat rincian SP2D, persetujuan, dan jejak audit"
        right={
          <form method="get" className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <select name="status" defaultValue={statusFilter ?? ""} className="w-full py-1.5 text-xs sm:w-44">
              <option value="">Semua status</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn btn-ghost py-1.5 text-xs">Filter</button>
          </form>
        }
      >
        {list.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm text-[#9EA5A8]">Belum ada pengajuan yang sesuai filter.</p>
            <Link href="/masyarakat/ajukan" className="btn mt-3">Ajukan Bantuan Pertama Anda</Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>No. Pengajuan</th><th>Program</th><th className="text-right">Diajukan</th><th className="text-right">Disetujui</th><th>Status</th><th>Tanggal / Bukti</th></tr></thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono">
                      <Link href={`/pengajuan/${p.id}`} className="font-bold text-[#E8913C] hover:underline">{p.no_pengajuan}</Link>
                    </td>
                    <td>{p.program}</td>
                    <td className="text-right text-[#9EA5A8]">{rupiah(p.nilai_diajukan)}</td>
                    <td className="text-right font-semibold text-[#EDE7DC]">{rupiah(p.nilai_disetujui)}</td>
                    <td>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                      {p.catatan_tolak && <p className="mt-1 text-xs text-rose-300">{p.catatan_tolak}</p>}
                    </td>
                    <td className="text-xs text-[#9EA5A8]">
                      <span className="whitespace-nowrap">{tgl(p.created_at)}</span>
                      {p.status === "DISBURSED" && (
                        <form action={wargaKonfirmasiTerimaAction} className="mt-2 space-y-1.5 rounded border border-[#E8913C]/50 bg-[#0A0C0E] p-2">
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="back" value="/masyarakat" />
                          <p className="eyebrow text-[#E8913C]">Konfirmasi Terima + Bukti</p>
                          <input name="bukti" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required className="py-1 text-[11px]" />
                          <input name="catatan" placeholder="Catatan penerimaan…" className="py-1 text-[11px]" />
                          <button className="btn btn-ok w-full py-1">Approve Sudah Diterima</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </ActorShell>
  );
}
