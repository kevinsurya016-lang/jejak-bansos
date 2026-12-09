import Link from "next/link";
import { Card, Flash, PageShell } from "@/components/chrome";
import { AccountDropdownLogin, type DemoAccountOption } from "@/components/pejabat-login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portal Admin · God Mode" };

const ADMIN_ACCOUNTS: DemoAccountOption[] = [
  {
    username: "admin_komdigi",
    label: "Fitri Handayani (admin_komdigi)",
    roleLabel: "Admin God Mode 1",
    scope: "Kendali Penuh",
    group: "Administrator Sistem",
    summary: "Kelola akun warga/demo, auto-generate, delete all data, dan manipulasi data.",
  },
  {
    username: "admin_komdigi_2",
    label: "Wahyu Pratama (admin_komdigi_2)",
    roleLabel: "Admin God Mode 2",
    scope: "Co-Approver Konfigurasi",
    group: "Administrator Sistem",
    summary: "Admin kedua untuk persetujuan 4-mata konfigurasi & manipulasi God Mode.",
  },
];

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string; next?: string }>;
}) {
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";
  const demoPw = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";

  return (
    <PageShell
      badge="Portal 03 · Administrator God Mode"
      title="Portal Login Admin"
      subtitle="Akses khusus perancang data untuk mengelola seluruh akun demo/warga, generate data otomatis, menghapus seluruh data simulasi, dan manipulasi langsung status pengajuan."
      actions={
        <>
          <Link href="/warga" className="btn btn-ghost">Portal Warga</Link>
          <Link href="/pejabat" className="btn btn-ghost">Portal Pejabat</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mx-auto max-w-xl">
        <Card
          title="Autentikasi Admin (God Mode)"
          subtitle="Setiap tindakan manipulasi tetap tercatat pada rantai hash audit"
        >
          <AccountDropdownLogin
            accounts={ADMIN_ACCOUNTS}
            demoEnabled={demo}
            demoPassword={demoPw}
            sourcePath="/admin-login"
            nextPath={sp.next ?? "/admin"}
            dropdownLabel="Dropdown Akun Admin"
            submitLabel="Masuk God Mode Admin"
          />
        </Card>
      </div>
    </PageShell>
  );
}
