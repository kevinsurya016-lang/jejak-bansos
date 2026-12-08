import { redirect } from "next/navigation";
import { mfaVerifyAction } from "@/app/actions";
import { Card, Flash, PageShell } from "@/components/chrome";
import { getPendingMfaSession } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Verifikasi MFA" };

export default async function MfaLoginPage({ searchParams }: { searchParams: Promise<{ err?: string; next?: string }> }) {
  const pending = await getPendingMfaSession();
  if (!pending) redirect("/login");
  const sp = await searchParams;
  return (
    <PageShell
      badge="Autentikasi Dua Faktor"
      title="Verifikasi Kode MFA"
      subtitle={`Akun ${pending.username} dilindungi autentikasi dua faktor (TOTP). Masukkan 6 digit dari aplikasi autentikator Anda atau salah satu kode pemulihan.`}
    >
      <div className="max-w-md">
        <Card title="Masukkan Kode Verifikasi">
          <Flash err={sp.err} />
          <form action={mfaVerifyAction} className="space-y-4">
            <input type="hidden" name="next" value={sp.next ?? ""} />
            <div>
              <label htmlFor="code">Kode 6 digit TOTP atau kode pemulihan (XXXX-XXXX)</label>
              <input id="code" name="code" required autoFocus autoComplete="one-time-code" placeholder="123456 atau A1B2-C3D4" />
            </div>
            <button className="btn w-full py-2.5">Verifikasi &amp; Lanjutkan</button>
          </form>
        </Card>
      </div>
    </PageShell>
  );
}
