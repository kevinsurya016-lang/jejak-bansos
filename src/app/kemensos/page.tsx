import Link from "next/link";
import { randomUUID } from "node:crypto";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import * as svc from "@/lib/services";
import { approveAction, salurkanAction, tolakAction, verifikasiKemosAction } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Antrean Pengajuan · Kemensos" };

export default async function KemensosPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; q?: string; status?: string }> }) {
  const s = await requireRole("KEMOS_VERIFIKATOR", "KEMOS_APPROVER", "KEMOS_BENDAHARA");
  const sp = await searchParams;
  const statusFilter = sp.status && sp.status in STATUS_LABEL ? sp.status : undefined;
  const search = sp.q?.trim() || undefined;

  const [allList, list, thr, reversals] = await Promise.all([
    svc.listPengajuan(s.userId, { limit: 200 }),
    svc.listPengajuan(s.userId, { status: statusFilter, search, limit: 100 }),
    svc.getThreshold(),
    s.role === "KEMOS_APPROVER" ? svc.listReversal(s.userId) : Promise.resolve([]),
  ]);

  const count = (st: string) => allList.filter((p) => p.status === st).length;
  const roleTitle = s.role === "KEMOS_VERIFIKATOR" ? "Verifikator" : s.role === "KEMOS_APPROVER" ? "Approver" : "Bendahara";
  const myQueueCount =
    s.role === "KEMOS_VERIFIKATOR"
      ? count("BATCH_SUBMITTED")
      : s.role === "KEMOS_APPROVER"
        ? count("VERIFIED")
        : count("APPROVED");
  const pendingRevCount = reversals.filter((r) => r.status === "PENDING" || r.status === "APPROVED_1").length;

  return (
    <ActorShell
      session={s}
      badge={`Kemensos · ${roleTitle}`}
      title={`Antrean ${roleTitle} Kemensos`}
      subtitle={`Pemisahan tugas aktif di basis data: Verifikator menetapkan nilai → Approver menyetujui (wajib 2 approver berbeda di atas ${rupiah(thr)}) → Bendahara menerbitkan SP2D.`}
      navBadges={{
        "/kemensos": myQueueCount,
        "/kemensos/reversal": pendingRevCount,
      }}
      actions={<Link href="/kemensos/sp2d" className="btn btn-ghost">Riwayat SP2D →</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Menunggu Verifikasi" value={count("BATCH_SUBMITTED")} accent="sky" />
        <Stat label="Menunggu Persetujuan" value={count("VERIFIED")} accent="amber" />
        <Stat label="Siap Disalurkan (SP2D)" value={count("APPROVED")} accent="indigo" />
        <Stat label="Tersalurkan / Diterima" value={count("DISBURSED") + count("RECEIVED")} accent="emerald" />
      </div>

      <Card
        title="Antrean Pengajuan dari Kecamatan"
        subtitle={`Ambang batas 4-mata aktif: ${rupiah(thr)}`}
        right={
          <form method="get" className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <input name="q" defaultValue={search ?? ""} placeholder="Cari no / nama / kelurahan…" className="w-full py-1.5 text-xs sm:w-44" />
            <select name="status" defaultValue={statusFilter ?? ""} className="w-full py-1.5 text-xs sm:w-40">
              <option value="">Semua status</option>
              {["BATCH_SUBMITTED", "VERIFIED", "APPROVED", "DISBURSED", "RECEIVED", "REJECTED", "CANCELLED"].map((k) => (
                <option key={k} value={k}>{STATUS_LABEL[k]}</option>
              ))}
            </select>
            <button className="btn btn-ghost py-1.5 text-xs">Filter</button>
          </form>
        }
      >
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>No. / Warga</th><th>Program</th><th className="text-right">Diajukan</th><th className="text-right">Disetujui</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              {list.map((p) => {
                const big = Number(p.nilai_disetujui ?? 0) > thr;
                return (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/pengajuan/${p.id}`} className="font-mono font-bold text-[#E8913C] hover:underline">{p.no_pengajuan}</Link>
                      <br /><span className="text-[#EDE7DC]">{p.nama}</span>
                      <br /><span className="font-mono text-xs text-[#E8913C]">{svc.viewNik(p)}</span>
                      <br /><span className="text-xs text-[#9EA5A8]">{p.kelurahan}, {p.kecamatan}</span>
                    </td>
                    <td className="text-[#9EA5A8]">{p.program}</td>
                    <td className="text-right text-[#9EA5A8]">{rupiah(p.nilai_diajukan)}</td>
                    <td className="text-right font-semibold text-[#EDE7DC]">{rupiah(p.nilai_disetujui)}</td>
                    <td>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                      {p.status === "VERIFIED" && big && (
                        <p className="mt-1 text-xs font-medium text-[#E8913C]">
                          4-mata: {p.approved_by ? `1/2 (oleh ${p.approver_nama})` : "0/2"}
                        </p>
                      )}
                      {p.catatan_tolak && <p className="mt-1 max-w-48 text-xs text-rose-300">{p.catatan_tolak}</p>}
                    </td>
                    <td className="space-y-1.5">
                      {s.role === "KEMOS_VERIFIKATOR" && p.status === "BATCH_SUBMITTED" && (
                        <>
                          <form action={verifikasiKemosAction} className="flex gap-1">
                            <input type="hidden" name="id" value={p.id} />
                            <input name="nilai" type="number" defaultValue={Number(p.nilai_diajukan)} max={Number(p.nilai_diajukan)} min={1000} className="w-28 py-1 text-xs" />
                            <button className="btn btn-ok">Verifikasi</button>
                          </form>
                          <Tolak id={p.id} />
                        </>
                      )}
                      {s.role === "KEMOS_APPROVER" && p.status === "VERIFIED" && (
                        <>
                          {p.approved_by === s.userId
                            ? <span className="text-xs text-[#6C7378]">Menunggu co-approver lain</span>
                            : (
                              <form action={approveAction}>
                                <input type="hidden" name="id" value={p.id} />
                                <button className="btn btn-ok w-full">{big && p.approved_by ? "Setujui (Co-Approver)" : "Setujui"}</button>
                              </form>
                            )}
                          <Tolak id={p.id} />
                        </>
                      )}
                      {s.role === "KEMOS_BENDAHARA" && p.status === "APPROVED" && (
                        <form action={salurkanAction} className="flex gap-1">
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="key" value={randomUUID()} />
                          <select name="metode" className="w-32 py-1 text-xs">
                            <option value="TRANSFER_BANK">Transfer bank</option>
                            <option value="KANTOR_POS">Kantor pos</option>
                            <option value="E_WALLET">E-wallet</option>
                          </select>
                          <button className="btn">Salurkan SP2D</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
              {list.length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-sm text-[#6C7378]">Tidak ada pengajuan sesuai filter.</td></tr>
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
      <input type="hidden" name="back" value="/kemensos" />
      <input name="catatan" placeholder="Alasan tolak" required minLength={5} className="py-1 text-xs" />
      <button className="btn btn-danger">Tolak</button>
    </form>
  );
}
