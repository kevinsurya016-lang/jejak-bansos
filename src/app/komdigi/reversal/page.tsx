import Link from "next/link";
import { ActorShell } from "@/components/actor-shell";
import { Flash } from "@/components/chrome";
import { ReversalPanel } from "@/components/reversal-panel";
import { requireRole } from "@/lib/auth";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reversal 2-Approver · Komdigi" };

export default async function KomdigiReversalPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KOMDIGI_AUDITOR", "KOMDIGI_ADMIN");
  const sp = await searchParams;
  const isAdmin = s.role === "KOMDIGI_ADMIN";
  const [reversals, eligible] = await Promise.all([
    svc.listReversal(s.userId),
    isAdmin ? svc.listPengajuan(s.userId, { statusIn: ["APPROVED", "DISBURSED", "RECEIVED"], limit: 100 }) : Promise.resolve([]),
  ]);
  const pendingRev = reversals.filter((r) => r.status === "PENDING" || r.status === "APPROVED_1").length;

  return (
    <ActorShell
      session={s}
      badge={`Komdigi · ${isAdmin ? "Admin" : "Auditor"}`}
      title="Pengawasan &amp; Eksekusi Reversal 2-Approver"
      subtitle="Satu-satunya mekanisme sah di basis data untuk mengoreksi nilai atau membatalkan pengajuan yang sudah terkunci."
      navBadges={{ "/komdigi/reversal": pendingRev }}
      actions={<Link href="/komdigi" className="btn btn-ghost">← Ringkasan</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />
      <ReversalPanel
        rows={reversals}
        eligible={eligible}
        userId={s.userId}
        back="/komdigi/reversal"
        canDecide={isAdmin}
        canRequest={isAdmin}
      />
    </ActorShell>
  );
}
