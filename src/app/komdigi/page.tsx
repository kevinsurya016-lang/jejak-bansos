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
  const s = await requireRole("KOMDIGI_ADMIN");
  const sp = await searchParams;

  const [stats, chain, reversals, thr, cfgChanges, pengawas] = await Promise.all([
    svc.komdigiStats(s.userId),
    svc.verifyChainFast(s.userId),
    svc.listReversal(s.userId),
    svc.getThreshold(),
    svc.listConfigChanges(s.userId),
    svc.listCatatanPengawas(s.userId),
  ]);

  const funnel = stats.funnel.map((f) => ({ status: STATUS_LABEL[f.status] ?? f.status, jumlah: Number(f.n) }));
  const tren = stats.tren.map((t) => ({ hari: t.hari, jumlah: Number(t.n) }));
  const pendingRev = reversals.filter((r) => r.status === "PENDING" || r.status === "APPROVED_1").length;
  const pendingCfg = cfgChanges.filter((c) => c.status === "PENDING").length;
  const activeCatatan = pengawas.filter((c) => c.status !== "SELESAI").length;

  return (
    <ActorShell
      session={s}
      badge="Komdigi · Ringkasan Sistem"
      title="Ringkasan Pencatatan & Grafik Sistem"
      subtitle="Pantauan eksekutif pencatatan penyaluran, catatan pengawas human-in-the-loop, dan keutuhan rantai hash audit."
      navBadges={{
        "/pengawas": activeCatatan,
        "/komdigi/konfigurasi": pendingCfg,
        "/komdigi/reversal": pendingRev,
      }}
      actions={
        <>
          <Link href="/admin" className="btn btn-ghost">God Mode Admin</Link>
          <a href="/api/export/audit" className="btn">Unduh CSV Audit</a>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label="Integritas Rantai Audit"
          value={chain.ok ? "Utuh" : "RUSAK"}
          hint={chain.ok ? `${chain.total_entries} catatan · head ${chain.head_hash ?? "—"}` : `Putus di catatan #${chain.broken_id}`}
          accent={chain.ok ? "emerald" : "amber"}
        />
        <Stat label="Catatan Pengawas" value={activeCatatan} hint="Laporan manual pengawas aktif" accent="amber" />
        <Stat label="Reversal Menunggu" value={pendingRev} accent="indigo" />
        <Stat label="Ambang Batas 4-Mata" value={rupiah(thr)} hint="Wajib 2 Admin untuk ubah" accent="sky" />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card title="Funnel Pengajuan"><BarBox data={funnel} x="status" y="jumlah" /></Card>
        <Card title="Tren Pengajuan Harian"><LineBox data={tren} x="hari" y="jumlah" /></Card>
      </div>

      <Card title="Modul Pengelolaan & Pencatatan" subtitle="Pilih ruang kerja spesifik sesuai kebutuhan pengelolaan atau pencatatan">
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/admin" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#E8913C]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">God Mode Admin</span>
              <span className="eyebrow text-[#E8913C]">Kendali Penuh</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Kelola akun demo & warga, auto-generate data simulasi, hapus data, dan manipulasi pengajuan.</p>
          </Link>

          <Link href="/pengawas" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#2E6B72]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Catatan Pengawas (Manual)</span>
              <span className="eyebrow num text-[#E8913C]">{activeCatatan} aktif</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Pelaporan ketidaksesuaian lapangan secara human-in-the-loop oleh pengawas setempat.</p>
          </Link>

          <Link href="/komdigi/audit" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#2E6B72]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Jejak Audit Hash-Chain</span>
              <span className="eyebrow num text-[#6dc4ce]">{chain.total_entries} entri</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Telusuri seluruh log mutasi &amp; autentikasi, buat checkpoint, dan unduh CSV audit.</p>
          </Link>

          <Link href="/komdigi/konfigurasi" className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 transition hover:border-[#E8913C]">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#EDE7DC]">Konfigurasi 4-Mata</span>
              <span className="eyebrow num text-[#9EA5A8]">{pendingCfg} menunggu</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9EA5A8]">Kelola perubahan ambang batas 4-mata dengan mekanisme usulan Admin 1 dan persetujuan Admin 2.</p>
          </Link>
        </div>
      </Card>
    </ActorShell>
  );
}
