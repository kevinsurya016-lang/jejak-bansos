import Link from "next/link";
import { loginAction, registerWargaAction } from "@/app/actions";
import { Card, Flash, PageShell } from "@/components/chrome";
import { DemoQuickLoginButton } from "@/components/demo-quick-login";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portal Warga · Masuk & Daftar" };

export default async function WargaLandingPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string; next?: string }>;
}) {
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";
  const demoPw = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";
  const kelurahan = await svc.listKelurahanPublic();

  return (
    <PageShell
      badge="Portal 01 · Masyarakat (Warga Only)"
      title="Portal Warga — Masuk &amp; Pendaftaran"
      subtitle="Ajukan permohonan bantuan sosial, pantau status penyaluran, dan konfirmasi penerimaan bantuan disertai bukti sah."
      actions={
        <>
          <Link href="/lacak" className="btn btn-ghost">Lacak Tanpa Login</Link>
          <Link href="/pejabat" className="btn btn-ghost">Portal Pejabat →</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Card
            title="Masuk Akun Warga"
            subtitle="Gunakan akun warga terdaftar untuk mengelola pengajuan dan mengunggah bukti penerimaan"
          >
            <form action={loginAction} className="space-y-4">
              <input type="hidden" name="source" value="/warga" />
              <input type="hidden" name="next" value={sp.next ?? "/masyarakat"} />
              <div>
                <label htmlFor="username">Username Warga</label>
                <input id="username" name="username" autoComplete="username" placeholder="warga_demo" required />
              </div>
              <div>
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" required />
              </div>
              <button className="btn w-full py-2.5">Masuk Portal Warga</button>
            </form>

            {demo && (
              <div className="mt-5 rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="eyebrow text-[#E8913C]">Akun Demo Warga</p>
                    <p className="mt-1 text-xs text-[#9EA5A8]">
                      Username: <code className="font-mono text-[#EDE7DC]">warga_demo</code> · PW: <code className="font-mono text-[#E8913C]">{demoPw}</code>
                    </p>
                  </div>
                  <DemoQuickLoginButton username="warga_demo" password={demoPw} />
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="lg:col-span-7">
          <Card
            title="Daftar Akun Warga Baru (Sign Up)"
            subtitle="NIK dienkripsi AES-256-GCM; data diri terikat pada kelurahan domisili di Kota Malang"
          >
            <form action={registerWargaAction} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-username">Username Baru</label>
                <input
                  id="reg-username"
                  name="username"
                  minLength={4}
                  maxLength={32}
                  pattern="[a-z0-9_]+"
                  placeholder="huruf kecil / angka / _"
                  required
                />
              </div>
              <div>
                <label htmlFor="reg-password">Password</label>
                <input
                  id="reg-password"
                  name="password"
                  type="password"
                  minLength={8}
                  placeholder="minimal 8 karakter"
                  required
                />
              </div>
              <div>
                <label htmlFor="reg-nama">Nama Lengkap Sesuai KTP</label>
                <input id="reg-nama" name="nama" minLength={3} maxLength={120} placeholder="Nama lengkap penerima" required />
              </div>
              <div>
                <label htmlFor="reg-nik">NIK (16 Digit Angka)</label>
                <input
                  id="reg-nik"
                  name="nik"
                  inputMode="numeric"
                  pattern="\d{16}"
                  maxLength={16}
                  placeholder="3573xxxxxxxxxxxx"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="reg-kel">Kelurahan &amp; Kecamatan Domisili</label>
                <select id="reg-kel" name="kelurahanId" required defaultValue="">
                  <option value="" disabled>— Pilih kelurahan domisili —</option>
                  {kelurahan.map((k) => (
                    <option key={k.id} value={k.id}>
                      Kec. {k.kecamatan} — {k.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#6C7378]">
                  Setelah mendaftar, akun langsung aktif untuk mengajukan bansos dan mengonfirmasi penerimaan dana.
                </p>
                <button className="btn">Buat Akun &amp; Masuk</button>
              </div>
            </form>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
