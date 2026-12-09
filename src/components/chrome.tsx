import Link from "next/link";
import { getSession, logout } from "@/lib/auth";
import { ROLE_HOME, ROLE_LABEL } from "@/lib/format";
import { redirect } from "next/navigation";
import { HeaderNavLink, MobileDock, type SidebarItem } from "@/components/nav-link";

async function logoutAction() {
  "use server";
  await logout();
  redirect("/");
}

export function Brand() {
  return (
    <Link href="/" className="font-display text-[15px] font-bold tracking-[-0.02em] text-[#EDE7DC] transition hover:opacity-90">
      JEJAK BANSOS<span className="text-[#E8913C]">.</span>
    </Link>
  );
}

export async function SiteHeader() {
  const s = await getSession();
  return (
    <header className="no-print fixed inset-x-0 top-0 z-30 h-[58px] border-b border-[rgba(237,231,220,0.13)] bg-[#0A0C0E]/82 backdrop-blur-[14px]">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Brand />
        <nav aria-label="Navigasi utama" className="flex items-center gap-3 sm:gap-5">
          <div className="hidden items-center gap-5 sm:flex">
            <HeaderNavLink href="/" exact>Beranda</HeaderNavLink>
            <HeaderNavLink href="/transparansi">Transparansi</HeaderNavLink>
            <HeaderNavLink href="/lacak">Lacak</HeaderNavLink>
            {s ? (
              <HeaderNavLink href={ROLE_HOME[s.role] ?? "/"}>Dasbor</HeaderNavLink>
            ) : (
              <>
                <HeaderNavLink href="/warga">Warga</HeaderNavLink>
                <HeaderNavLink href="/pejabat">Pejabat</HeaderNavLink>
              </>
            )}
          </div>
          {s ? (
            <div className="flex items-center gap-3">
              <span className="eyebrow hidden text-[#6C7378] md:inline">
                {ROLE_LABEL[s.role]}
              </span>
              <form action={logoutAction}>
                <button className="btn py-1.5 text-[10.5px]">Keluar</button>
              </form>
            </div>
          ) : (
            <Link href="/admin-login" className="btn py-1.5 text-[10.5px]">Admin</Link>
          )}
        </nav>
      </div>
    </header>
  );
}

export async function PublicMobileDock() {
  const s = await getSession();
  const items: SidebarItem[] = [
    { href: "/", label: "Beranda", exact: true },
    { href: "/transparansi", label: "Transparansi" },
    { href: "/lacak", label: "Lacak" },
    s
      ? { href: ROLE_HOME[s.role] ?? "/", label: "Dasbor" }
      : { href: "/warga", label: "Portal", shortLabel: "Masuk" },
  ];
  return <MobileDock items={items} />;
}

export function SiteFooter() {
  const isDemo = process.env.DEMO_MODE === "true";
  return (
    <footer className="no-print mt-16 border-t border-[rgba(237,231,220,0.13)] bg-[#0A0C0E]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 pb-20 pt-6 text-xs text-[#6C7378] sm:px-6 lg:pb-6">
        <p>
          <span className="font-semibold text-[#EDE7DC]">Jejak Bansos v1.2</span> — Akuntabilitas &amp; Audit Distribusi Bansos Kota Malang.
          {isDemo && <> Data demonstrasi bersifat <span className="text-[#9EA5A8]">fiktif</span>.</>}
        </p>
        <nav aria-label="Tautan footer" className="flex flex-wrap gap-5">
          <Link href="/transparansi" className="eyebrow transition hover:text-[#E8913C]">Transparansi</Link>
          <Link href="/lacak" className="eyebrow transition hover:text-[#E8913C]">Lacak</Link>
          <Link href="/api/export/transparansi" className="eyebrow transition hover:text-[#E8913C]">Open Data</Link>
          <Link href="/privasi" className="eyebrow transition hover:text-[#E8913C]">Privasi</Link>
          <Link href="/syarat" className="eyebrow transition hover:text-[#E8913C]">Syarat</Link>
        </nav>
      </div>
    </footer>
  );
}

export function Card({ title, subtitle, children, right, className = "" }: {
  title?: string; subtitle?: string; children: React.ReactNode; right?: React.ReactNode; className?: string;
}) {
  return (
    <section className={`panel min-w-0 rounded-md ${className}`}>
      {(title || right) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(237,231,220,0.13)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            {title && <h2 className="font-display text-sm font-bold text-[#EDE7DC] sm:text-base">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-[#9EA5A8]">{subtitle}</p>}
          </div>
          {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
        </div>
      )}
      <div className="min-w-0 p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function Flash({ msg, err }: { msg?: string; err?: string }) {
  if (!msg && !err) return null;
  return (
    <div
      role={err ? "alert" : "status"}
      className={`mb-5 rounded-md border px-4 py-3 text-sm font-medium ${
        err
          ? "border-rose-500/40 bg-[#101317] text-rose-300"
          : "border-[#2E6B72] bg-[#101317] text-[#EDE7DC]"
      }`}
    >
      <span className={`mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle ${err ? "bg-rose-400" : "bg-[#E8913C]"}`} aria-hidden="true" />
      {err ?? msg}
    </div>
  );
}

export function Stat({ label, value, hint, accent = "indigo" }: {
  label: string; value: React.ReactNode; hint?: string; accent?: "indigo" | "emerald" | "amber" | "sky";
}) {
  const dot = {
    indigo: "bg-[#E8913C]",
    emerald: "bg-[#2E6B72]",
    amber: "bg-[#E8913C]",
    sky: "bg-[#2E6B72]",
  }[accent];
  return (
    <div className="panel min-w-0 rounded-md px-3.5 py-3.5 sm:px-5 sm:py-4">
      <div className="flex items-start gap-2">
        <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
        <p className="eyebrow leading-snug text-[#9EA5A8]">{label}</p>
      </div>
      <p className="font-display num mt-2.5 text-[clamp(13.5px,3.8vw,22px)] font-bold leading-tight break-words text-[#EDE7DC] sm:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-[11px] leading-snug text-[#6C7378] sm:text-xs">{hint}</p>}
    </div>
  );
}

export function PageShell({ title, subtitle, badge, actions, children }: {
  title: string; subtitle?: string; badge?: string; actions?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-8 pt-[82px] sm:px-6 sm:pt-[90px]">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[rgba(237,231,220,0.13)] pb-5">
          <div>
            {badge && <p className="eyebrow mb-2 text-[#E8913C]">{badge}</p>}
            <h1 className="font-display text-2xl font-bold text-[#EDE7DC] sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#9EA5A8]">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </main>
      <PublicMobileDock />
      <SiteFooter />
    </>
  );
}
