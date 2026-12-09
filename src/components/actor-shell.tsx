import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/chrome";
import { MobileDock, SidebarNav, type SidebarItem } from "@/components/nav-link";
import type { Session } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/format";

export function navItemsForRole(role: string): SidebarItem[] {
  switch (role) {
    case "MASYARAKAT":
      return [
        { href: "/masyarakat", label: "Pengajuan Saya", shortLabel: "Pengajuan", exact: true },
        { href: "/masyarakat/ajukan", label: "Ajukan Bantuan Baru", shortLabel: "Ajukan" },
      ];
    case "KEC_OPERATOR":
      return [
        { href: "/kecamatan", label: "Antrean Wilayah", shortLabel: "Antrean", exact: true },
        { href: "/kecamatan/input", label: "Input Warga Baru", shortLabel: "Input" },
        { href: "/kecamatan/rekap", label: "Rekap (Batch) 4-Mata", shortLabel: "Rekap" },
      ];
    case "KEC_KASI":
      return [
        { href: "/kecamatan", label: "Antrean Wilayah", shortLabel: "Antrean", exact: true },
        { href: "/kecamatan/rekap", label: "Kirim Rekap (4-Mata)", shortLabel: "Rekap" },
        { href: "/kecamatan/reversal", label: "Pengajuan Reversal", shortLabel: "Reversal" },
        { href: "/pengawas", label: "Catatan Pengawas", shortLabel: "Pengawas" },
      ];
    case "KEMOS_VERIFIKATOR":
      return [
        { href: "/kemensos", label: "Antrean Pengajuan", shortLabel: "Antrean", exact: true },
        { href: "/kemensos/sp2d", label: "Riwayat Penyaluran SP2D", shortLabel: "SP2D" },
        { href: "/pengawas", label: "Catatan Pengawas", shortLabel: "Pengawas" },
      ];
    case "KEMOS_BENDAHARA":
      return [
        { href: "/kemensos", label: "Antrean Pengajuan", shortLabel: "Antrean", exact: true },
        { href: "/kemensos/sp2d", label: "Riwayat Penyaluran SP2D", shortLabel: "SP2D" },
      ];
    case "KEMOS_APPROVER":
      return [
        { href: "/kemensos", label: "Antrean Persetujuan", shortLabel: "Antrean", exact: true },
        { href: "/kemensos/sp2d", label: "Riwayat Penyaluran SP2D", shortLabel: "SP2D" },
        { href: "/kemensos/reversal", label: "Reversal 2-Approver", shortLabel: "Reversal" },
        { href: "/pengawas", label: "Catatan Pengawas", shortLabel: "Pengawas" },
      ];
    case "KOMDIGI_ADMIN":
      return [
        { href: "/admin", label: "God Mode Admin", shortLabel: "Admin", exact: true },
        { href: "/pengawas", label: "Catatan Pengawas", shortLabel: "Pengawas" },
        { href: "/komdigi/audit", label: "Jejak Audit SHA-256", shortLabel: "Audit" },
        { href: "/komdigi/konfigurasi", label: "Konfigurasi 4-Mata", shortLabel: "Config" },
        { href: "/komdigi/reversal", label: "Reversal 2-Approver", shortLabel: "Reversal" },
        { href: "/komdigi", label: "Ringkasan & Grafik", shortLabel: "Grafik", exact: true },
      ];
    default:
      return [];
  }
}

export function ActorShell({
  session,
  title,
  subtitle,
  badge,
  actions,
  navBadges,
  children,
}: {
  session: Session;
  title: string;
  subtitle?: string;
  badge?: string;
  actions?: React.ReactNode;
  navBadges?: Record<string, number>;
  children: React.ReactNode;
}) {
  const items = navItemsForRole(session.role).map((it) => ({
    ...it,
    badge: navBadges?.[it.href],
  }));

  const dockItems: SidebarItem[] = items.slice(0, 4);

  return (
    <>
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 pb-8 pt-[82px] sm:px-6 sm:pt-[90px]">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Sidebar Ruang Kerja */}
          <aside className="no-print min-w-0 lg:sticky lg:top-[82px] lg:col-span-3">
            <div className="panel min-w-0 rounded-md p-3.5 sm:p-4">
              <div className="mb-3.5 border-b border-[rgba(237,231,220,0.13)] pb-3">
                <p className="eyebrow text-[#E8913C]">Ruang Kerja</p>
                <p className="font-display mt-1 text-sm font-bold text-[#EDE7DC]">{ROLE_LABEL[session.role]}</p>
                <p className="truncate text-xs text-[#9EA5A8]">{session.nama}</p>
              </div>
              <SidebarNav items={items} />
              <div className="mt-3.5 border-t border-[rgba(237,231,220,0.13)] pt-3">
                <Link
                  href="/transparansi"
                  className="eyebrow mt-1 block px-3 py-1.5 text-[#6C7378] transition hover:text-[#E8913C]"
                >
                  Transparansi Publik ↗
                </Link>
              </div>
            </div>
          </aside>

          {/* Konten Utama */}
          <main className="min-w-0 lg:col-span-9">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(237,231,220,0.13)] pb-4">
              <div>
                {badge && <p className="eyebrow mb-1.5 text-[#2E6B72]">{badge}</p>}
                <h1 className="font-display text-xl font-bold text-[#EDE7DC] sm:text-2xl">{title}</h1>
                {subtitle && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#9EA5A8]">{subtitle}</p>}
              </div>
              {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            {children}
          </main>
        </div>
      </div>
      <MobileDock items={dockItems} />
      <SiteFooter />
    </>
  );
}
