import Link from "next/link";
import { operatorInputAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Input Warga Baru · Kecamatan" };

export default async function KecamatanInputPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KEC_OPERATOR");
  const sp = await searchParams;
  const [programs, kels] = await Promise.all([
    svc.listProgram(s.userId),
    svc.listKelurahan(s.userId, s.kecamatanId),
  ]);
  const kecNama = kels[0]?.kecamatan ?? "Wilayah Anda";

  return (
    <ActorShell
      session={s}
      badge={`Kecamatan ${kecNama} · Operator`}
      title="Input Pengajuan Warga Baru"
      subtitle="Catat pengajuan warga walk-in di kantor kecamatan. NIK langsung dienkripsi AES-256-GCM sebelum disimpan ke basis data."
      actions={<Link href="/kecamatan" className="btn btn-ghost">← Antrean Wilayah</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Data Warga &amp; Pengajuan">
            <form action={operatorInputAction} className="space-y-4">
              <input type="hidden" name="back" value="/kecamatan/input" />
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="nik">NIK (16 digit angka)</label>
                  <input id="nik" name="nik" inputMode="numeric" pattern="\d{16}" maxLength={16} required autoComplete="off" placeholder="3573xxxxxxxxxxxx" />
                </div>
                <div>
                  <label htmlFor="nama">Nama lengkap sesuai KTP</label>
                  <input id="nama" name="nama" required minLength={3} placeholder="Nama lengkap warga" />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="kelurahanId">Kelurahan Domisili (Kec. {kecNama})</label>
                  <select id="kelurahanId" name="kelurahanId">
                    {kels.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="programId">Program Bantuan</label>
                  <select id="programId" name="programId">
                    {programs.map((p) => <option key={p.id} value={p.id}>{p.nama} — {rupiah(p.nilai_default)}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="nilai">Nilai diajukan (Rp)</label>
                <input id="nilai" name="nilai" type="number" min={100000} step={1000} defaultValue={2400000} required />
              </div>
              <div>
                <label htmlFor="alasan">Alasan / hasil asesmen awal (min. 10 karakter)</label>
                <textarea id="alasan" name="alasan" rows={4} minLength={10} required placeholder="Tuliskan kondisi sosial-ekonomi warga sesuai verifikasi awal" />
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn px-5 py-2.5">Simpan Pengajuan</button>
                <Link href="/kecamatan" className="btn btn-ghost px-4 py-2.5">Kembali</Link>
              </div>
            </form>
          </Card>
        </div>

        <Card title="Kontrol Anti-Fraud Wilayah" className="h-fit">
          <ul className="space-y-3 text-xs leading-relaxed text-[#9EA5A8]">
            <li><b className="text-[#EDE7DC]">Isolasi Wilayah (RLS):</b> Operator hanya dapat mendaftarkan warga pada kelurahan di Kecamatan {kecNama}.</li>
            <li><b className="text-[#EDE7DC]">Pemisahan Tugas:</b> Pengajuan yang Anda input tidak dapat Anda setujui di Kemensos atau disalurkan sendiri.</li>
            <li><b className="text-[#EDE7DC]">Privasi NIK:</b> NIK mentah tidak pernah disimpan di basis data; pencocokan memakai HMAC-SHA256.</li>
          </ul>
        </Card>
      </div>
    </ActorShell>
  );
}
