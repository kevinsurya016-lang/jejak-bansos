import Link from "next/link";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import * as svc from "@/lib/services";
import { terimaAction, tolakAction, verifikasiKecAction } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Antrean Wilayah · Kecamatan" };

export default async function KecamatanPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; q?: string; status?: string }> }) {
  const s = await requireRole("KEC_OPERATOR", "KEC_KASI");
  const sp = await searchParams;
  const isOp = s.role === "KEC_OPERATOR";
  const statusFilter = sp.status && sp.status in STATUS_LABEL ? sp.status : undefined;
  const search = sp.q?.trim() || undefined;

  const [allList, list, batches, kels] = await Promise.all([
    svc.listPengajuan(s.userId, { limit: 200 }),
    svc.listPengajuan(s.userId, { status: statusFilter, search, limit: 100 }),
    svc.listBatch(s.userId),
    svc.listKelurahan(s.userId, s.kecamatanId),
  ]);

  const kecNama = kels[0]?.kecamatan ?? "Wilayah Anda";
  const count = (st: string) => allList.filter((p) => p.status === st).length;
  const draftCount = batches.filter((b) => b.status === "DRAFT").length;

  return (
    <ActorShell
      session={s}
      badge={`Kecamatan ${kecNama} · ${isOp ? "Operator" : "Kasi"}`}
      title={`Antrean Pengajuan Kecamatan ${kecNama}`}
      subtitle={
        isOp
          ? "Verifikasi lapangan pengajuan warga di wilayah Anda dan konfirmasi penerimaan bantuan setelah SP2D disalurkan."
          : "Pantau seluruh pengajuan di wilayah Anda dan konfirmasi penerimaan warga. Untuk pengiriman rekap ke Kemensos, buka menu Rekap (Batch)."
      }
      navBadges={{
        "/kecamatan": count("SUBMITTED") + count("DISBURSED"),
        "/kecamatan/rekap": draftCount + count("VERIFIED_KEC"),
      }}
      actions={
        <>
          {isOp && <Link href="/kecamatan/input" className="btn">+ Input Warga Baru</Link>}
          <Link href="/kecamatan/rekap" className="btn btn-ghost">Kelola Rekap (Batch)</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Menunggu Verifikasi" value={count("SUBMITTED")} accent="amber" />
        <Stat label="Siap Masuk Rekap" value={count("VERIFIED_KEC")} accent="sky" />
        <Stat label="Menunggu Terima" value={count("DISBURSED")} accent="indigo" />
        <Stat label="Diterima Warga" value={count("RECEIVED")} accent="emerald" />
      </div>

      <Card
        title={`Daftar Pengajuan Kecamatan ${kecNama}`}
        subtitle={`Menampilkan ${list.length} pengajuan (terisolasi RLS wilayah kecamatan)`}
        right={
          <form method="get" className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <input name="q" defaultValue={search ?? ""} placeholder="Cari no / nama / kelurahan…" className="w-full py-1.5 text-xs sm:w-44" />
            <select name="status" defaultValue={statusFilter ?? ""} className="w-full py-1.5 text-xs sm:w-40">
              <option value="">Semua status</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn btn-ghost py-1.5 text-xs">Cari</button>
          </form>
        }
      >
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>No. / Warga</th><th>Program</th><th className="text-right">Nilai</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/pengajuan/${p.id}`} className="font-mono font-bold text-[#E8913C] hover:underline">{p.no_pengajuan}</Link>
                    <br /><span className="text-[#EDE7DC]">{p.nama}</span>
                    <br /><span className="font-mono text-xs text-[#6C7378]">{svc.viewNik(p)}</span>
                    <br /><span className="text-xs text-[#9EA5A8]">{p.kelurahan}</span>
                  </td>
                  <td className="text-[#9EA5A8]">{p.program}</td>
                  <td className="text-right font-semibold text-[#EDE7DC]">{rupiah(p.nilai_disetujui ?? p.nilai_diajukan)}</td>
                  <td>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                    {p.catatan_tolak && <p className="mt-1 max-w-48 text-xs text-rose-300">{p.catatan_tolak}</p>}
                  </td>
                  <td className="space-y-1.5">
                    {isOp && p.status === "SUBMITTED" && (
                      <>
                        <form action={verifikasiKecAction}><input type="hidden" name="id" value={p.id} /><button className="btn btn-ok w-full">Verifikasi</button></form>
                        <Tolak id={p.id} />
                      </>
                    )}
                    {isOp && p.status === "VERIFIED_KEC" && (
                      <Link href="/kecamatan/rekap" className="btn btn-ghost w-full text-xs">Masukkan ke Rekap →</Link>
                    )}
                    {p.status === "DISBURSED" && (
                      <form action={terimaAction}><input type="hidden" name="id" value={p.id} /><button className="btn btn-ok w-full">Konfirmasi diterima</button></form>
                    )}
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-sm text-[#6C7378]">Tidak ada pengajuan yang cocok dengan filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </ActorShell>
  );
}

function Tolak({ id }: { id: string }) {
  return (
    <form action={tolakAction} className="flex gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value="/kecamatan" />
      <input name="catatan" placeholder="Alasan tolak" required minLength={5} className="py-1 text-xs" />
      <button className="btn btn-danger">Tolak</button>
    </form>
  );
}
