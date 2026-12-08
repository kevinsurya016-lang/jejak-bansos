import Link from "next/link";
import { ActorShell } from "@/components/actor-shell";
import { Card, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah, tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Riwayat Penyaluran SP2D · Kemensos" };

export default async function KemensosSp2dPage() {
  const s = await requireRole("KEMOS_VERIFIKATOR", "KEMOS_APPROVER", "KEMOS_BENDAHARA");
  const penyaluran = await svc.listPenyaluran(s.userId, 100);
  const totalSp2d = penyaluran.reduce((acc, py) => acc + Number(py.nilai), 0);

  return (
    <ActorShell
      session={s}
      badge="Kemensos · Pencairan Dana"
      title="Riwayat Penyaluran SP2D"
      subtitle="Buku besar penyaluran dana bersifat immutable dan dilindungi idempotency key terhadap eksekusi ganda."
      actions={<Link href="/kemensos" className="btn btn-ghost">← Antrean Pengajuan</Link>}
    >
      <div className="mb-6 grid grid-cols-2 gap-4">
        <Stat label="Jumlah SP2D Tercatat" value={penyaluran.length} accent="indigo" />
        <Stat label="Total Dana Disalurkan (SP2D)" value={rupiah(totalSp2d)} accent="emerald" />
      </div>

      <Card title="Daftar Transaksi SP2D" subtitle="Klik nomor pengajuan untuk melihat detail, status konfirmasi warga, dan riwayat audit">
        {penyaluran.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#6C7378]">Belum ada catatan penyaluran SP2D.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>No. SP2D</th><th>Pengajuan / Penerima</th><th>Program</th><th className="text-right">Nilai</th><th>Metode</th><th>Bendahara</th><th>Waktu</th></tr></thead>
              <tbody>
                {penyaluran.map((py) => (
                  <tr key={py.id}>
                    <td className="font-mono font-bold text-[#E8913C]">{py.no_sp2d}</td>
                    <td>
                      <Link href={`/pengajuan/${py.pengajuan_id}`} className="font-mono text-xs font-semibold text-[#EDE7DC] hover:underline">{py.no_pengajuan}</Link>
                      <br /><span className="text-xs text-[#9EA5A8]">{py.nama_warga}</span>
                    </td>
                    <td className="text-[#9EA5A8]">{py.program}</td>
                    <td className="text-right font-semibold text-[#EDE7DC]">{rupiah(py.nilai)}</td>
                    <td className="text-xs text-[#9EA5A8]">{py.metode}</td>
                    <td className="text-xs text-[#9EA5A8]">{py.pelaksana}</td>
                    <td className="whitespace-nowrap text-xs text-[#6C7378]">{tgl(py.created_at)}</td>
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
