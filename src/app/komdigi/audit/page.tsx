import Link from "next/link";
import { auditCheckpointAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Jejak Audit Hash-Chain · Komdigi" };

export default async function KomdigiAuditPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; tabel?: string }> }) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const sp = await searchParams;
  const tabelFilter = sp.tabel?.trim() || undefined;

  const [audit, chain] = await Promise.all([
    svc.listAudit(s.userId, { tabel: tabelFilter, limit: 100 }),
    svc.verifyChainFast(s.userId),
  ]);

  return (
    <ActorShell
      session={s}
      badge="Komdigi · Catatan Audit"
      title="Jejak Audit Hash-Chain (Append-Only)"
      subtitle="Setiap mutasi tabel kritis, perubahan konfigurasi, maupun aktivitas login terikat berantai menggunakan SHA-256."
      actions={
        <>
          <form action={auditCheckpointAction}>
            <input type="hidden" name="back" value="/komdigi/audit" />
            <button className="btn btn-ghost">Verifikasi Penuh &amp; Checkpoint</button>
          </form>
          <a href="/api/export/audit" className="btn">Unduh CSV Audit</a>
          <Link href="/komdigi" className="btn btn-ghost">← Ringkasan</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat
          label="Status Rantai"
          value={chain.ok ? "Utuh" : "RUSAK"}
          hint={chain.ok ? "Verifikasi inkremental lulus" : `Putus di #${chain.broken_id}`}
          accent={chain.ok ? "emerald" : "amber"}
        />
        <Stat label="Total Entri" value={chain.total_entries} hint={`${chain.checked} dicek pasca-checkpoint`} accent="indigo" />
        <Stat label="Head Hash Terkini" value={<span className="font-mono text-lg text-[#E8913C]">{chain.head_hash ?? "—"}</span>} accent="sky" />
      </div>

      <Card
        title="Log Audit Terbaru"
        subtitle={`Menampilkan ${audit.length} catatan terbaru${tabelFilter ? ` pada tabel ${tabelFilter}` : ""}`}
        right={
          <form method="get" className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <select name="tabel" defaultValue={tabelFilter ?? ""} className="w-full py-1.5 text-xs sm:w-44">
              <option value="">Semua tabel</option>
              {["pengajuan", "penyaluran", "catatan_pengawas", "pengajuan_dokumen", "verifikasi", "reversal", "batch_rekap", "app_session", "app_user", "system_config", "config_change_request"].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button className="btn btn-ghost py-1.5 text-xs">Filter</button>
          </form>
        }
      >
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>#</th><th>Waktu</th><th>Pelaku</th><th>Aksi &amp; Tabel</th><th>Ringkasan</th><th>Prev → Row Hash</th></tr></thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono text-xs text-[#6C7378]">{a.id}</td>
                  <td className="whitespace-nowrap text-xs text-[#9EA5A8]">{tgl(a.at)}</td>
                  <td className="text-xs font-medium text-[#EDE7DC]">{a.nama}</td>
                  <td className="text-xs"><b className="text-[#EDE7DC]">{a.aksi}</b> <span className="text-[#9EA5A8]">{a.tabel}</span></td>
                  <td className="max-w-56 text-xs text-[#9EA5A8]">{a.ringkas ?? a.record_id.slice(0, 12)}</td>
                  <td className="whitespace-nowrap font-mono text-[11px] text-[#6C7378]">
                    {a.prev_hash.slice(0, 8)} → <span className="font-semibold text-[#E8913C]">{a.row_hash}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </ActorShell>
  );
}
