import Link from "next/link";
import { loginAction } from "@/app/actions";
import { Card, Flash, PageShell } from "@/components/chrome";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pilih Portal Masuk" };

const PORTALS = [
  {
    code: "PORTAL 01",
    title: "Portal Warga (Masyarakat)",
    desc: "Masuk atau daftar akun warga baru, ajukan bantuan sosial, dan konfirmasi penerimaan dengan mengunggah bukti valid.",
    href: "/warga",
    cta: "Masuk / Daftar Warga →",
    accent: "text-[#E8913C]",
  },
  {
    code: "PORTAL 02",
    title: "Portal Pejabat & Operator",
    desc: "Khusus Operator & Kasi Kecamatan, Verifikator, Approver, dan Bendahara Kemensos. Tersedia dropdown pemilihan akun demo.",
    href: "/pejabat",
    cta: "Masuk Portal Pejabat →",
    accent: "text-[#6dc4ce]",
  },
  {
    code: "PORTAL 03",
    title: "Portal Admin (God Mode)",
    desc: "Kendali penuh perancang data: kelola akun demo/warga, auto-generate data, delete all data, dan manipulasi pengajuan.",
    href: "/admin-login",
    cta: "Masuk Portal Admin →",
    accent: "text-[#E8913C]",
  },
];

export default async function LoginHubPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string; next?: string }>;
}) {
  const sp = await searchParams;
  return (
    <PageShell
      badge="Autentikasi · 3 Pintu Masuk"
      title="Pilih Portal Akses Anda"
      subtitle="Sistem memisahkan halaman masuk untuk Warga, Pejabat & Operator, serta Admin pengelola data."
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-8 grid gap-4 md:grid-cols-3">
        {PORTALS.map((p) => (
          <div key={p.href} className="panel flex flex-col justify-between rounded-md p-5">
            <div>
              <p className={`eyebrow ${p.accent}`}>{p.code}</p>
              <h2 className="font-display mt-2 text-lg font-bold text-[#EDE7DC]">{p.title}</h2>
              <p className="mt-2 text-xs leading-relaxed text-[#9EA5A8]">{p.desc}</p>
            </div>
            <div className="mt-5 border-t border-[rgba(237,231,220,0.13)] pt-4">
              <Link href={p.href} className="btn w-full">{p.cta}</Link>
            </div>
          </div>
        ))}
      </div>

      <div className="mx-auto max-w-md">
        <Card title="Login Cepat Langsung" subtitle="Atau masuk langsung dengan username apa pun jika sudah mengetahui kredensialnya">
          <form action={loginAction} className="space-y-3.5">
            <input type="hidden" name="source" value="/login" />
            <input type="hidden" name="next" value={sp.next ?? ""} />
            <div>
              <label htmlFor="hub-user">Username</label>
              <input id="hub-user" name="username" autoComplete="username" required />
            </div>
            <div>
              <label htmlFor="hub-pw">Password</label>
              <input id="hub-pw" name="password" type="password" autoComplete="current-password" required />
            </div>
            <button className="btn btn-ghost w-full">Masuk</button>
          </form>
        </Card>
      </div>
    </PageShell>
  );
}
