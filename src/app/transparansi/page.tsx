import Link from "next/link";
import { q } from "@/lib/db";
import { rupiah, STATUS_LABEL, tgl } from "@/lib/format";
import { Card, PageShell, Stat } from "@/components/chrome";
import { BarBox, PieBox } from "@/components/charts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transparansi Publik" };

type Stats = {
  total_pengajuan: number;
  total_disalurkan: string;
  total_disetujui_terkini: string;
  jumlah_penyaluran: number;
  total_reversal_diterapkan: number;
  threshold_4eyes: number;
  audit_entries: number;
  audit_head_hash: string | null;
  audit_last_at: string | null;
  per_status: Record<string, number>;
  per_program: { program: string; jumlah: number; nilai: string; nilai_disalurkan: string; nilai_disetujui_terkini: string }[];
  per_kecamatan: { kecamatan: string; jumlah: number }[];
};

export default async function TransparansiPage() {
  const stats = (await q<{ s: Stats }>("SELECT api_stats_public() AS s")).rows[0].s;
  const statusData = Object.entries(stats.per_status).map(([k, v]) => ({ status: STATUS_LABEL[k] ?? k, jumlah: v }));
  const selisihReversal = Number(stats.total_disalurkan) - Number(stats.total_disetujui_terkini);

  return (
    <PageShell
      badge="Data Publik Real-Time · Zero PII"
      title="Transparansi &amp; Rekonsiliasi Dana Bansos"
      subtitle="Statistik agregat penyaluran bantuan sosial dan bukti kriptografi jejak audit publik tanpa menampilkan data pribadi penerima."
      actions={
        <>
          <a href="/api/export/transparansi?format=json" className="btn btn-ghost">Open Data JSON</a>
          <a href="/api/export/transparansi?format=csv" className="btn btn-ghost">Open Data CSV</a>
          <Link href="/lacak" className="btn">Lacak Pengajuan</Link>
        </>
      }
    >
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3.5 sm:gap-4 md:grid-cols-4">
          <Stat label="Total Pengajuan" value={stats.total_pengajuan} hint="Seluruh tahap proses" accent="indigo" />
          <Stat
            label="Dana Disalurkan (SP2D)"
            value={rupiah(stats.total_disalurkan)}
            hint={`${stats.jumlah_penyaluran} SP2D tercatat`}
            accent="emerald"
          />
          <Stat
            label="Catatan Audit Berantai"
            value={stats.audit_entries}
            hint="Append-only · SHA-256"
            accent="amber"
          />
          <Stat
            label="Wilayah Cakupan"
            value={`${stats.per_kecamatan.length} Kec.`}
            hint="57 kelurahan Kota Malang"
            accent="sky"
          />
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card title="Pengajuan per Tahap" subtitle="Funnel proses dari pengajuan warga hingga konfirmasi diterima">
            {statusData.length ? <BarBox data={statusData} x="status" y="jumlah" label="Pengajuan per tahap" /> : <Empty />}
          </Card>
          <Card title="Proporsi per Program Bansos" subtitle="Distribusi pengajuan lintas program">
            {stats.per_program.some((p) => p.jumlah > 0)
              ? <PieBox data={stats.per_program.filter((p) => p.jumlah > 0)} name="program" value="jumlah" />
              : <Empty />}
          </Card>
          <Card title="Sebaran Pengajuan per Kecamatan" subtitle="Agregat wilayah tanpa data pribadi">
            <BarBox data={stats.per_kecamatan} x="kecamatan" y="jumlah" label="Pengajuan per kecamatan" />
          </Card>
          <Card
            title="Rekonsiliasi Dana per Program"
            subtitle="Total kolom SP2D selalu cocok persis dengan total dana disalurkan"
          >
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr><th>Program</th><th className="text-right">Jumlah</th><th className="text-right">Disalurkan (SP2D)</th><th className="text-right">Disetujui Terkini</th></tr>
                </thead>
                <tbody>
                  {stats.per_program.map((p) => (
                    <tr key={p.program}>
                      <td className="font-medium text-[#EDE7DC]">{p.program}</td>
                      <td className="text-right text-[#9EA5A8]">{p.jumlah}</td>
                      <td className="text-right font-semibold text-[#E8913C]">{rupiah(p.nilai_disalurkan)}</td>
                      <td className="text-right text-[#9EA5A8]">{rupiah(p.nilai_disetujui_terkini)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-[rgba(237,231,220,0.2)] bg-[#0A0C0E] font-bold">
                    <td className="text-[#EDE7DC]">Total</td>
                    <td className="text-right text-[#EDE7DC]">{stats.total_pengajuan}</td>
                    <td className="text-right text-[#E8913C]">{rupiah(stats.total_disalurkan)}</td>
                    <td className="text-right text-[#EDE7DC]">{rupiah(stats.total_disetujui_terkini)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {selisihReversal !== 0 && (
              <p className="mt-3 rounded border border-[#E8913C]/40 bg-[#0A0C0E] px-3 py-2 text-xs text-[#E8913C]">
                Catatan rekonsiliasi: terdapat {stats.total_reversal_diterapkan} reversal diterapkan dengan selisih koreksi nilai{" "}
                <span className="num font-semibold">{rupiah(Math.abs(selisihReversal))}</span> antara SP2D awal dan nilai disetujui terkini.
              </p>
            )}
          </Card>
        </div>

        <Card
          title="Bukti Integritas Jejak Audit Publik"
          subtitle="Setiap mutasi data dan aktivitas autentikasi terikat dalam rantai hash SHA-256"
        >
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <div className="border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5">
              <dt className="eyebrow text-[#6C7378]">Head Hash Audit</dt>
              <dd className="mt-1 truncate font-mono text-sm font-bold text-[#E8913C]">{stats.audit_head_hash ?? "—"}…</dd>
            </div>
            <div className="border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5">
              <dt className="eyebrow text-[#6C7378]">Total Entri</dt>
              <dd className="num mt-1 text-sm font-bold text-[#EDE7DC]">{stats.audit_entries} catatan</dd>
            </div>
            <div className="border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5">
              <dt className="eyebrow text-[#6C7378]">Ambang Batas 4-Mata</dt>
              <dd className="num mt-1 text-sm font-bold text-[#EDE7DC]">{rupiah(stats.threshold_4eyes)}</dd>
            </div>
            <div className="border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5">
              <dt className="eyebrow text-[#6C7378]">Audit Terakhir</dt>
              <dd className="num mt-1 text-xs font-semibold text-[#9EA5A8]">{tgl(stats.audit_last_at)}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </PageShell>
  );
}

function Empty() { return <p className="py-10 text-center text-sm text-[#6C7378]">Belum ada data.</p>; }
