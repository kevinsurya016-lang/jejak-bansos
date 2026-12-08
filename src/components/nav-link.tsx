"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function HeaderNavLink({ href, children, exact = false }: {
  href: string;
  children: React.ReactNode;
  exact?: boolean;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`text-[10.5px] font-semibold uppercase tracking-[0.13em] transition ${
        active ? "text-[#E8913C]" : "text-[#9EA5A8] hover:text-[#E8913C]"
      }`}
    >
      {children}
    </Link>
  );
}

export type SidebarItem = {
  href: string;
  label: string;
  shortLabel?: string;
  badge?: number;
  exact?: boolean;
};

export function SidebarNav({ items }: { items: SidebarItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Menu ruang kerja" className="flex w-full max-w-full flex-row gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
      {items.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center justify-between gap-2 rounded border px-3 py-2 text-xs font-medium transition ${
              active
                ? "border-[#E8913C] bg-[#0A0C0E] font-semibold text-[#EDE7DC]"
                : "border-transparent text-[#9EA5A8] hover:border-[rgba(237,231,220,0.13)] hover:text-[#EDE7DC]"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-[#E8913C]" : "bg-[#6C7378]/40"}`}
              />
              <span className="truncate">{item.label}</span>
            </span>
            {typeof item.badge === "number" && item.badge > 0 && (
              <span className={`num font-mono text-[11px] font-semibold ${active ? "text-[#E8913C]" : "text-[#9EA5A8]"}`}>
                {item.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileDock({ items }: { items: SidebarItem[] }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navigasi cepat mobile"
      className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-[rgba(237,231,220,0.13)] bg-[#0A0C0E]/92 backdrop-blur-[14px] lg:hidden"
    >
      <div className="mx-auto flex max-w-md items-center justify-around gap-1 px-2 py-2">
        {items.slice(0, 4).map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 py-1 text-center text-[9.5px] font-semibold uppercase tracking-[0.04em] transition sm:text-[10px] sm:tracking-[0.08em] ${
                active ? "text-[#E8913C]" : "text-[#9EA5A8] hover:text-[#EDE7DC]"
              }`}
            >
              <span className="max-w-full truncate">{item.shortLabel ?? item.label}</span>
              <span className={`h-1 w-1 rounded-full ${active ? "bg-[#E8913C]" : "bg-transparent"}`} aria-hidden="true" />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
