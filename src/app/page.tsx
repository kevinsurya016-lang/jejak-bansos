import { q } from "@/lib/db";
import { PublicMobileDock, SiteHeader } from "@/components/chrome";
import { PortalLanding, type PortalStats } from "@/components/portal-landing";

export const dynamic = "force-dynamic";

export default async function Home() {
  const stats = (await q<{ s: PortalStats }>("SELECT api_stats_public() AS s")).rows[0].s;
  const isDemo = process.env.DEMO_MODE === "true";

  return (
    <>
      <SiteHeader />
      <main>
        <PortalLanding stats={stats} isDemo={isDemo} />
      </main>
      <PublicMobileDock />
    </>
  );
}
