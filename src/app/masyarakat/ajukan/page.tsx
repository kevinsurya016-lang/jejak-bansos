import Link from "next/link";
import { ajukanSendiriAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ajukan Bantuan Baru · Masyarakat" };

export default async function MasyarakatAjukanPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("MASYARAKAT");
  const sp = await searchParams;
  const [warga, programs] = await Promise.all([svc.myWarga(s.userId), svc.listProgram(s.userId)]);

  return (
    <ActorShell
      session={s}
      badge="Portal Warga · Formulir Pengajuan"
      title="Ajukan Bantuan Sosial Baru"
      subtitle="Pengajuan akan diverifikasi oleh petugas kecamatan sesuai domisili Anda sebelum diteruskan ke Kemensos."
      actions={<Link href="/masyarakat" className="btn btn-ghost">← Daftar Pengajuan</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Formulir Pengajuan Mandiri" subtitle={warga ? `Pemohon: ${warga.nama} (${warga.kelurahan}, Kec. ${warga.kecamatan})` : "Profil warga belum tertaut"}>
            <form action={ajukanSendiriAction} className="space-y-4">
              <input type="hidden" name="back" value="/masyarakat/ajukan" />
              <div>
                <label htmlFor="programId">Program Bantuan Sosial</label>
                <select id="programId" name="programId" required>
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>{p.nama} — pagu acuan {rupiah(p.nilai_default)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="nilai">Nilai diajukan (Rp)</label>
                <input id="nilai" name="nilai" type="number" min={100000} step={1000} required defaultValue={2400000} />
              </div>
              <div>
                <label htmlFor="alasan">Alasan &amp; kondisi keluarga (min. 10 karakter)</label>
                <textarea
                  id="alasan"
                  name="alasan"
                  rows={5}
                  minLength={10}
                  maxLength={1000}
                  required
                  placeholder="Jelaskan kondisi ekonomi/sosial keluarga Anda secara jujur dan jelas"
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button className="btn px-5 py-2.5" disabled={!warga}>Kirim Pengajuan</button>
                <Link href="/masyarakat" className="btn btn-ghost px-4 py-2.5">Batal</Link>
              </div>
            </form>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Aturan Validasi Otomatis">
            <ul className="space-y-3 text-xs leading-relaxed text-[#9EA5A8]">
              <li><b className="text-[#EDE7DC]">Anti-Duplikat Program:</b> 1 NIK tidak dapat memiliki lebih dari satu pengajuan aktif pada program yang sama.</li>
              <li><b className="text-[#EDE7DC]">Matriks Eksklusi:</b> Program PKH dan BLT Kelurahan tidak dapat digabung secara bersamaan.</li>
              <li><b className="text-[#EDE7DC]">Jejak Audit Permanen:</b> Nomor pengajuan diterbitkan otomatis dan tercatat di rantai hash audit.</li>
            </ul>
          </Card>
        </div>
      </div>
    </ActorShell>
  );
}
