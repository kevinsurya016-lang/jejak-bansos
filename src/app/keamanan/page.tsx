import { changePasswordAction, mfaDisableAction, mfaEnableAction, revokeSessionsAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash } from "@/components/chrome";
import { beginMfaSetup, listMySessions, requireRole } from "@/lib/auth";
import { ROLE_LABEL, tgl } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Keamanan Akun & MFA" };

export default async function KeamananPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; recovery?: string }> }) {
  const s = await requireRole();
  const sp = await searchParams;
  const [sessions, mfaSetup] = await Promise.all([
    listMySessions(s.userId),
    !s.mfaEnabled ? beginMfaSetup(s.username) : Promise.resolve(null),
  ]);
  const recoveryCodes = sp.recovery ? sp.recovery.split(",").filter(Boolean) : [];

  return (
    <ActorShell
      session={s}
      badge={`${ROLE_LABEL[s.role]} · ${s.username}`}
      title="Keamanan Akun &amp; MFA"
      subtitle="Kelola kata sandi, autentikasi dua faktor (TOTP RFC 6238), dan daftar sesi aktif Anda. Seluruh perubahan tercatat permanen di jejak audit."
    >
      <Flash msg={sp.msg} err={sp.err} />

      {recoveryCodes.length > 0 && (
        <div className="mb-6 rounded border border-[#E8913C] bg-[#101317] p-5">
          <h2 className="font-display text-sm font-bold text-[#E8913C]">Simpan Kode Pemulihan MFA (Hanya Ditampilkan Sekali)</h2>
          <p className="mt-1 text-xs text-[#9EA5A8]">
            Catat 8 kode sekali pakai berikut di tempat aman. Gunakan salah satu jika perangkat autentikator Anda hilang.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {recoveryCodes.map((c) => (
              <code key={c} className="rounded border border-[rgba(237,231,220,0.2)] bg-[#0A0C0E] px-3 py-1.5 text-center font-mono text-sm font-bold text-[#EDE7DC]">
                {c}
              </code>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="Autentikasi Dua Faktor (MFA TOTP)"
          subtitle={s.mfaEnabled ? "MFA aktif melindungi akun Anda pada setiap proses login." : "Sangat disarankan untuk Approver, Bendahara, dan Admin Komdigi."}
        >
          {s.mfaEnabled ? (
            <div className="space-y-4">
              <div className="rounded border border-[#2E6B72] bg-[#0A0C0E] px-4 py-3 text-sm font-semibold text-[#6dc4ce]">
                Status MFA: Aktif (RFC 6238 TOTP)
              </div>
              <form action={mfaDisableAction} className="space-y-3 border-t border-[rgba(237,231,220,0.13)] pt-4">
                <p className="eyebrow text-[#9EA5A8]">Nonaktifkan MFA</p>
                <div>
                  <label htmlFor="dis-pw">Password saat ini</label>
                  <input id="dis-pw" name="currentPassword" type="password" required />
                </div>
                <div>
                  <label htmlFor="dis-code">Kode 6 digit TOTP</label>
                  <input id="dis-code" name="code" pattern="\d{6}" maxLength={6} required placeholder="123456" />
                </div>
                <button className="btn btn-danger">Nonaktifkan MFA</button>
              </form>
            </div>
          ) : mfaSetup ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-[#9EA5A8]">
                1. Pindai kode QR di bawah dengan aplikasi autentikator (QR dibuat lokal di server, rahasia tidak dikirim ke layanan eksternal).
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <div
                  className="rounded border border-[rgba(237,231,220,0.2)] bg-white p-2"
                  dangerouslySetInnerHTML={{ __html: mfaSetup.qrSvg }}
                />
                <div className="min-w-0 flex-1 space-y-2 text-xs">
                  <p className="font-semibold text-[#EDE7DC]">Atau masukkan kunci manual (Base32):</p>
                  <code className="block break-all rounded border border-[rgba(237,231,220,0.2)] bg-[#0A0C0E] px-2.5 py-2 font-mono text-xs font-bold text-[#E8913C]">
                    {mfaSetup.secret}
                  </code>
                </div>
              </div>
              <form action={mfaEnableAction} className="space-y-3 border-t border-[rgba(237,231,220,0.13)] pt-4">
                <input type="hidden" name="secret" value={mfaSetup.secret} />
                <div>
                  <label htmlFor="en-code">2. Masukkan kode 6 digit dari aplikasi autentikator</label>
                  <input id="en-code" name="code" pattern="\d{6}" maxLength={6} required placeholder="123456" />
                </div>
                <button className="btn btn-ok w-full">Aktifkan MFA Sekarang</button>
              </form>
            </div>
          ) : null}
        </Card>

        <Card title="Ubah Password" subtitle="Minimal 10 karakter dengan kombinasi huruf besar, huruf kecil, angka, dan simbol">
          <form action={changePasswordAction} className="space-y-3">
            <div>
              <label htmlFor="cp-cur">Password saat ini</label>
              <input id="cp-cur" name="currentPassword" type="password" autoComplete="current-password" required />
            </div>
            <div>
              <label htmlFor="cp-new">Password baru</label>
              <input id="cp-new" name="newPassword" type="password" autoComplete="new-password" minLength={10} required />
            </div>
            <div>
              <label htmlFor="cp-cfm">Konfirmasi password baru</label>
              <input id="cp-cfm" name="confirmPassword" type="password" autoComplete="new-password" minLength={10} required />
            </div>
            <button className="btn w-full">Simpan Password Baru</button>
            <p className="text-xs text-[#6C7378]">Mengubah password otomatis mencabut seluruh sesi login di perangkat lain.</p>
          </form>
        </Card>
      </div>

      <div className="mt-6">
        <Card
          title="Sesi Login Aktif"
          subtitle={`${sessions.length} sesi aktif pada akun Anda`}
          right={
            sessions.length > 1 ? (
              <form action={revokeSessionsAction}>
                <button className="btn btn-danger">Keluar dari Semua Perangkat Lain</button>
              </form>
            ) : null
          }
        >
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>Status</th><th>Alamat IP</th><th>Perangkat</th><th>Masuk</th><th>Kedaluwarsa</th></tr></thead>
              <tbody>
                {sessions.map((ss) => (
                  <tr key={ss.id}>
                    <td>
                      {ss.is_current
                        ? <span className="rounded-full border border-[#2E6B72] px-2.5 py-0.5 text-xs font-semibold text-[#6dc4ce]">Sesi ini</span>
                        : <span className="rounded-full border border-[rgba(237,231,220,0.2)] px-2.5 py-0.5 text-xs font-semibold text-[#9EA5A8]">Perangkat lain</span>}
                    </td>
                    <td className="font-mono text-xs text-[#EDE7DC]">{ss.ip ?? "—"}</td>
                    <td className="max-w-64 truncate text-xs text-[#9EA5A8]">{ss.user_agent || "Browser"}</td>
                    <td className="whitespace-nowrap text-xs text-[#9EA5A8]">{tgl(ss.created_at)}</td>
                    <td className="whitespace-nowrap text-xs text-[#6C7378]">{tgl(ss.expires_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </ActorShell>
  );
}
