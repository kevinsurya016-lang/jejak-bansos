import Link from "next/link";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { BarBox, LineBox } from "@/components/charts";
import { requireRole } from "@/lib/auth";
import { rupiah, STATUS_LABEL } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ringkasan Pengawasan · Komdigi" };

export default async function KomdigiPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
  const sp = await searchParams;
  const isAdmin = s.role === "KOMDIGI_ADMIN";

  const [stats, chain, reversals, thr, cfgChanges] = await Promise.all([
    svc.komdigiStats(s.userId),
    svc.verifyChainFast(s.userId),
    svc.listReversal(s.userId),
    svc.getThreshold(),
    svc.listConfigChanges(s.userId),
  ]);

  const funnel = stats.funnel.map((f) => ({ status: STATUS_LABEL[f.status] ?? f.status, jumlah: Number(f.n) }));
  const tren = stats.tren.map((t) => ({ hari: t.hari, jumlah: Number(t.n) }));
  const pendingRev = reversals.filter((r) => r.status === "PENDING" || r.status === "APPROVED_1").length;
  const pendingCfg = cfgChanges.filter((c) => c.status === "PENDING").length;

  return (
    <ActorShell
      session={s}
      badge={`Komdigi · ${isAdmin ? "Admin" : "Auditor Independen"}`}
      title={isAdmin ? "Ringkasan Pengawasan Admin Komdigi" : "Ringkasan Pengawasan Auditor Komdigi"}
      subtitle="Pantauan eksekutif keutuhan rantai hash audit, funnel penyaluran, dan pintasan menuju masing-masing modul pengawasan."
      navBadges={{
        "/komdigi/anomali": stats.open,
        "/komdigi/konfigurasi": pendingCfg,
        "/komdigi/reversal": pendingRev,
      }}
      actions={<a href="/api/export/audit" className="btn">Unduh CSV Audit</a>}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label="Integritas Rantai Audit"
          value={chain.ok ? "Utuh" : "RUSAK"}
          hint={chain.ok ? `${chain.total_entries} catatan · head ${chain.head_hash ?? "—"}` : `Putus di catatan #${chain.broken_id}`}
          accent={chain.ok ? "emerald" : "amber"}
        />
        <Stat label="Anomali Terbuka" value={stats.open} hint="Perlu tindak lanjut auditor" accent="amber" />
        <Stat label="Reversal Menunggu" value={pendingRev} accent="indigo" />
        <Stat label="Ambang Batas 4-Mata" value={rupiah(thr)} hint="Wajib 2 Admin untuk ubah" accent="sky" />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card title="Funnel Pengajuan"><BarBox data={funnel} x="status" y="jumlah" /></Card>
        <Card title="Tren Pengajuan Harian"><LineBox data={tren} x="hari" y="jumlah" /></Card>
      </div>

      <Card title="Modul Pengawasan Terpisah" subtitle="Pilih ruang kerja spesifik sesuai tugas audit atau tata kelola">
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/komdigi/anomali" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#E8913C]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Peringatan Anomali</span>
              <span className="eyebrow num text-[#E8913C]">{stats.open} terbuka</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Tinjau temuan multi-program, potongan nilai &gt;50%, dan jalankan pemindaian anomali.</p>
          </Link>

          <Link href="/komdigi/audit" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#2E6B72]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Jejak Audit Hash-Chain</span>
              <span className="eyebrow num text-[#6dc4ce]">{chain.total_entries} entri</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Telusuri seluruh log mutasi &amp; autentikasi, buat checkpoint, dan unduh CSV untuk BPK.</p>
          </Link>

          <Link href="/komdigi/konfigurasi" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#E8913C]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Konfigurasi 4-Mata</span>
              <span className="eyebrow num text-[#9EA5A8]">{pendingCfg} menunggu</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Kelola perubahan ambang batas 4-mata dengan mekanisme usulan Admin 1 dan persetujuan Admin 2.</p>
          </Link>

          <Link href="/komdigi/reversal" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#2E6B72]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Reversal 2-Approver</span>
              <span className="eyebrow num text-[#9EA5A8]">{pendingRev} menunggu</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Awasi, setujui, atau terapkan koreksi nilai dan pembatalan pengajuan terkunci.</p>
          </Link>
        </div>
      </Card>
    </ActorShell>
  );
}
