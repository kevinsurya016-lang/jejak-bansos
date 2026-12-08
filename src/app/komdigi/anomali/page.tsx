import Link from "next/link";
import { anomalyAction, anomalyScanAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Peringatan Anomali · Komdigi" };

const SEV: Record<string, string> = {
  LOW: "border-[rgba(237,231,220,0.2)] text-[#9EA5A8]",
  MEDIUM: "border-[#E8913C]/60 text-[#E8913C]",
  HIGH: "border-orange-400/70 text-orange-300",
  CRITICAL: "border-rose-500/70 text-rose-300",
};

export default async function KomdigiAnomaliPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; status?: string }> }) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
  const sp = await searchParams;
  const allAnomalies = await svc.listAnomaly(s.userId);
  const filter = sp.status === "OPEN" || sp.status === "CLOSED" ? sp.status : "ALL";
  const anomalies = allAnomalies.filter((a) =>
    filter === "OPEN" ? a.status === "OPEN" : filter === "CLOSED" ? a.status !== "OPEN" : true,
  );
  const openCount = allAnomalies.filter((a) => a.status === "OPEN").length;

  return (
    <ActorShell
      session={s}
      badge="Komdigi · Pengawasan Anomali"
      title="Peringatan Anomali Otomatis"
      subtitle="Deteksi otomatis dari trigger basis data (multi-program, pemotongan nilai >50%) dan pemindai aturan berkala (lonjakan operator, pengajuan tertahan)."
      navBadges={{ "/komdigi/anomali": openCount }}
      actions={
        <>
          <form action={anomalyScanAction}>
            <input type="hidden" name="back" value="/komdigi/anomali" />
            <button className="btn">Pindai Anomali Sekarang</button>
          </form>
          <Link href="/komdigi" className="btn btn-ghost">← Ringkasan</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat label="Anomali Terbuka" value={openCount} accent="amber" />
        <Stat label="Sudah Ditutup" value={allAnomalies.length - openCount} accent="emerald" />
        <Stat label="Total Tercatat" value={allAnomalies.length} accent="indigo" />
      </div>

      <Card
        title="Daftar Peringatan Anomali"
        right={
          <form method="get" className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <select name="status" defaultValue={filter} className="w-full py-1.5 text-xs sm:w-40">
              <option value="ALL">Semua status</option>
              <option value="OPEN">Terbuka saja</option>
              <option value="CLOSED">Sudah ditutup</option>
            </select>
            <button className="btn btn-ghost py-1.5 text-xs">Filter</button>
          </form>
        }
      >
        {anomalies.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#6C7378]">Tidak ada peringatan anomali yang sesuai filter.</p>
        ) : (
          <ul className="space-y-3">
            {anomalies.map((a) => (
              <li key={a.id} className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${SEV[a.severity]}`}>{a.severity}</span>
                    <span className="font-mono text-xs font-semibold text-[#EDE7DC]">{a.tipe}</span>
                  </div>
                  <span className="num text-xs text-[#6C7378]">{tgl(a.created_at)}</span>
                </div>
                <p className="mt-2 text-[#9EA5A8]">{a.detail}</p>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(237,231,220,0.13)] pt-2.5">
                  <p className="text-xs text-[#6C7378]">
                    Status: <b className="text-[#EDE7DC]">{a.status}</b>
                    {a.pengajuan_id && a.no_pengajuan && (
                      <> · Pengajuan: <Link href={`/pengajuan/${a.pengajuan_id}`} className="font-mono font-semibold text-[#E8913C] hover:underline">{a.no_pengajuan}</Link></>
                    )}
                  </p>
                  {a.status === "OPEN" && (
                    <div className="flex gap-2">
                      <form action={anomalyAction}>
                        <input type="hidden" name="back" value="/komdigi/anomali" />
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="confirmed" value="0" />
                        <button className="btn btn-ghost">Tandai Bukan Masalah</button>
                      </form>
                      <form action={anomalyAction}>
                        <input type="hidden" name="back" value="/komdigi/anomali" />
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="confirmed" value="1" />
                        <button className="btn btn-danger">Konfirmasi Pelanggaran</button>
                      </form>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </ActorShell>
  );
}
