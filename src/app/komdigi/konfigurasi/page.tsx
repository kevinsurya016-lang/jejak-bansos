import Link from "next/link";
import { configDecideAction, configRequestAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah, tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Konfigurasi 4-Mata · Komdigi" };

export default async function KomdigiKonfigurasiPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
  const sp = await searchParams;
  const isAdmin = s.role === "KOMDIGI_ADMIN";
  const [thr, cfgChanges] = await Promise.all([
    svc.getThreshold(),
    svc.listConfigChanges(s.userId),
  ]);
  const pendingCfg = cfgChanges.filter((c) => c.status === "PENDING").length;

  return (
    <ActorShell
      session={s}
      badge="Komdigi · Tata Kelola Konfigurasi"
      title="Konfigurasi Sistem 4-Mata"
      subtitle="Ambang batas wajib 4-mata Kemensos (threshold_4eyes) dikunci oleh basis data: Admin 1 mengusulkan perubahan dan Admin 2 menyetujui atau menolak."
      navBadges={{ "/komdigi/konfigurasi": pendingCfg }}
      actions={<Link href="/komdigi" className="btn btn-ghost">← Ringkasan</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4">
        <Stat label="Ambang Batas 4-Mata Aktif" value={rupiah(thr)} hint="Nilai di atas batas ini wajib 2 Approver" accent="sky" />
        <Stat label="Usulan Menunggu Keputusan" value={pendingCfg} accent="amber" />
      </div>

      {isAdmin && (
        <Card title="Usulkan Perubahan Ambang Batas (Admin 1)" subtitle="Perubahan tidak langsung berlaku sampai disetujui Admin Komdigi kedua" className="mb-6">
          <form action={configRequestAction} className="grid gap-3 md:grid-cols-5">
            <input type="hidden" name="back" value="/komdigi/konfigurasi" />
            <div>
              <label htmlFor="cfg-val">Ambang batas baru (Rp)</label>
              <input id="cfg-val" name="newValue" type="number" min={100000} max={1000000000} step={500000} defaultValue={thr} required />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="cfg-reason">Dasar / Alasan Perubahan (min. 15 karakter)</label>
              <input id="cfg-reason" name="alasan" required minLength={15} placeholder="Contoh: Penyesuaian pagu ATENSI berdasarkan surat edaran terbaru" />
            </div>
            <div className="flex items-end"><button className="btn w-full">Usulkan</button></div>
          </form>
        </Card>
      )}

      <Card title="Riwayat &amp; Persetujuan Perubahan Konfigurasi">
        {cfgChanges.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#6C7378]">Belum ada riwayat usulan perubahan konfigurasi.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Kunci</th><th>Perubahan</th><th>Alasan</th><th>Pengusul</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody>
                {cfgChanges.map((cc) => (
                  <tr key={cc.id}>
                    <td className="font-mono text-xs text-[#E8913C]">{cc.config_key}</td>
                    <td className="whitespace-nowrap text-xs font-semibold text-[#EDE7DC]">{rupiah(cc.old_value)} → {rupiah(cc.new_value)}</td>
                    <td className="max-w-64 text-xs text-[#9EA5A8]">{cc.alasan}</td>
                    <td className="text-xs text-[#EDE7DC]">{cc.peminta}<br /><span className="text-[#6C7378]">{tgl(cc.created_at)}</span></td>
                    <td className="text-xs font-semibold text-[#9EA5A8]">{cc.status}{cc.pemutus ? ` (${cc.pemutus})` : ""}</td>
                    <td>
                      {isAdmin && cc.status === "PENDING" && cc.requested_by !== s.userId && (
                        <div className="flex gap-1.5">
                          <form action={configDecideAction}>
                            <input type="hidden" name="back" value="/komdigi/konfigurasi" />
                            <input type="hidden" name="id" value={cc.id} />
                            <input type="hidden" name="setuju" value="1" />
                            <button className="btn btn-ok">Setujui</button>
                          </form>
                          <form action={configDecideAction}>
                            <input type="hidden" name="back" value="/komdigi/konfigurasi" />
                            <input type="hidden" name="id" value={cc.id} />
                            <input type="hidden" name="setuju" value="0" />
                            <button className="btn btn-danger">Tolak</button>
                          </form>
                        </div>
                      )}
                      {isAdmin && cc.status === "PENDING" && cc.requested_by === s.userId && (
                        <span className="text-xs text-[#6C7378]">Menunggu Admin lain (4-mata)</span>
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
