import Link from "next/link";
import { ActorShell } from "@/components/actor-shell";
import { Flash } from "@/components/chrome";
import { ReversalPanel } from "@/components/reversal-panel";
import { requireRole } from "@/lib/auth";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengajuan Reversal · Kecamatan" };

export default async function KecamatanReversalPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KEC_KASI");
  const sp = await searchParams;
  const [allList, reversals, kels] = await Promise.all([
    svc.listPengajuan(s.userId, { statusIn: ["APPROVED", "DISBURSED", "RECEIVED"], limit: 100 }),
    svc.listReversal(s.userId),
    svc.listKelurahan(s.userId, s.kecamatanId),
  ]);
  const kecNama = kels[0]?.kecamatan ?? "Wilayah Anda";

  return (
    <ActorShell
      session={s}
      badge={`Kecamatan ${kecNama} · Kasi`}
      title="Pengajuan Reversal Wilayah"
      subtitle="Ajukan koreksi nilai atau pembatalan untuk pengajuan yang sudah terkunci (APPROVED/DISBURSED/RECEIVED) di wilayah Anda. Keputusan final wajib disetujui 2 approver Kemensos/Komdigi."
      actions={<Link href="/kecamatan" className="btn btn-ghost">← Antrean Wilayah</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />
      <ReversalPanel
        rows={reversals}
        eligible={allList}
        userId={s.userId}
        back="/kecamatan/reversal"
        canDecide={false}
        canRequest
      />
    </ActorShell>
  );
}
