import Link from "next/link";
import { ActorShell } from "@/components/actor-shell";
import { Flash } from "@/components/chrome";
import { ReversalPanel } from "@/components/reversal-panel";
import { requireRole } from "@/lib/auth";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reversal 2-Approver · Kemensos" };

export default async function KemensosReversalPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KEMOS_APPROVER");
  const sp = await searchParams;
  const [eligible, reversals] = await Promise.all([
    svc.listPengajuan(s.userId, { statusIn: ["APPROVED", "DISBURSED", "RECEIVED"], limit: 100 }),
    svc.listReversal(s.userId),
  ]);
  const pendingCount = reversals.filter((r) => r.status === "PENDING" || r.status === "APPROVED_1").length;

  return (
    <ActorShell
      session={s}
      badge="Kemensos · Koreksi Data Terkunci"
      title="Reversal 2-Approver"
      subtitle="Pengajuan yang telah disetujui atau disalurkan hanya dapat dikoreksi atau dibatalkan melalui persetujuan 2 pejabat berbeda (pemohon tidak boleh ikut menyetujui)."
      navBadges={{ "/kemensos/reversal": pendingCount }}
      actions={<Link href="/kemensos" className="btn btn-ghost">← Antrean Persetujuan</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />
      <ReversalPanel
        rows={reversals}
        eligible={eligible}
        userId={s.userId}
        back="/kemensos/reversal"
        canDecide
        canRequest
      />
    </ActorShell>
  );
}
