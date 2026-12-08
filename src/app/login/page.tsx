import { loginAction } from "@/app/actions";
import { Flash, PageShell, Card } from "@/components/chrome";
import { DemoQuickLoginButton } from "@/components/demo-quick-login";
import { ROLE_LABEL } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Masuk" };

const DEMO = [
  ["warga_demo", "MASYARAKAT", "Portal warga + lacak"],
  ["operator_klojen", "KEC_OPERATOR", "Input & verifikasi Klojen"],
  ["kasi_klojen", "KEC_KASI", "Kirim batch 4-mata & reversal"],
  ["operator_lowokwaru", "KEC_OPERATOR", "Isolasi wilayah Lowokwaru"],
  ["kasi_lowokwaru", "KEC_KASI", "Kasi wilayah Lowokwaru"],
  ["verifikator_kemensos", "KEMOS_VERIFIKATOR", "Tetapkan nilai bantuan"],
  ["approver_kemensos", "KEMOS_APPROVER", "Approver utama Kemensos"],
  ["approver_kemensos_2", "KEMOS_APPROVER", "Co-approver 4-mata (>Rp10jt)"],
  ["bendahara_kemensos", "KEMOS_BENDAHARA", "Penyaluran SP2D idempotent"],
  ["auditor_komdigi", "KOMDIGI_AUDITOR", "Audit hash-chain & anomali"],
  ["admin_komdigi", "KOMDIGI_ADMIN", "Admin 1: reversal & config"],
  ["admin_komdigi_2", "KOMDIGI_ADMIN", "Admin 2: co-approver config"],
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ err?: string; next?: string }> }) {
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";
  const demoPw = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";
  return (
    <PageShell
      badge="Autentikasi Tercatat Audit"
      title="Masuk Portal Jejak Bansos"
      subtitle="Khusus warga terdaftar dan petugas berwenang. Pelacakan pengajuan publik tidak memerlukan akun."
    >
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Card title="Login Akun" subtitle="Semua keberhasilan dan kegagalan login tercatat pada hash-chain audit">
            <Flash err={sp.err} />
            <form action={loginAction} className="space-y-4">
              <input type="hidden" name="next" value={sp.next ?? ""} />
              <div>
                <label htmlFor="username">Username</label>
                <input id="username" name="username" autoComplete="username" required autoFocus />
              </div>
              <div>
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" required />
              </div>
              <button className="btn w-full py-2.5">Masuk</button>
              <p className="text-xs leading-relaxed text-[#6C7378]">
                Perlindungan akun: terkunci 15 menit setelah 5 kali gagal, mendukung MFA TOTP, dan seluruh aktivitas login tersimpan permanen di jejak audit.
              </p>
            </form>
          </Card>
        </div>

        {demo && (
          <div className="lg:col-span-3">
            <Card
              title="Akun Demo Interaktif (12 Aktor)"
              subtitle="Klik tombol 'Isi' untuk mengisi kredensial otomatis lalu klik 'Masuk'"
            >
              <p className="mb-3 text-xs text-[#9EA5A8]">
                Password seluruh akun demo: <code className="border border-[rgba(237,231,220,0.2)] bg-[#0A0C0E] px-2 py-0.5 font-bold text-[#E8913C]">{demoPw}</code>
              </p>
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th>Username</th><th>Peran</th><th>Fokus Uji</th><th></th></tr></thead>
                  <tbody>
                    {DEMO.map(([u, r, note]) => (
                      <tr key={u}>
                        <td><code className="text-xs font-semibold text-[#E8913C]">{u}</code></td>
                        <td className="whitespace-nowrap text-[#EDE7DC]">{ROLE_LABEL[r]}</td>
                        <td className="text-xs text-[#9EA5A8]">{note}</td>
                        <td className="text-right"><DemoQuickLoginButton username={u} password={demoPw} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-[#6C7378]">
                Skenario cepat 4-mata: masuk sebagai <code className="text-[#9EA5A8]">approver_kemensos_2</code> untuk menjadi co-approver pengajuan ATENSI Rp 12 juta, atau coba ubah ambang batas 4-mata lewat <code className="text-[#9EA5A8]">admin_komdigi</code> + <code className="text-[#9EA5A8]">admin_komdigi_2</code>.
              </p>
            </Card>
          </div>
        )}
      </div>
    </PageShell>
  );
}
