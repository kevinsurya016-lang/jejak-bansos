import Link from "next/link";
import { buatBatchAction, masukBatchAction, submitBatchAction, tolakAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { rupiah, tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rekap (Batch) 4-Mata · Kecamatan" };

export default async function KecamatanRekapPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const s = await requireRole("KEC_OPERATOR", "KEC_KASI");
  const sp = await searchParams;
  const isOp = s.role === "KEC_OPERATOR";

  const [verifiedKec, batches, kels] = await Promise.all([
    svc.listPengajuan(s.userId, { status: "VERIFIED_KEC", limit: 100 }),
    svc.listBatch(s.userId),
    svc.listKelurahan(s.userId, s.kecamatanId),
  ]);
  const kecNama = kels[0]?.kecamatan ?? "Wilayah Anda";
  const draft = batches.find((b) => b.status === "DRAFT");

  return (
    <ActorShell
      session={s}
      badge={`Kecamatan ${kecNama} · 4-Mata Rekap`}
      title="Rekap (Batch) Kecamatan 4-Mata"
      subtitle="Prinsip 4-mata tingkat kecamatan: Operator menyusun rekap (draft) dan memasukkan pengajuan terverifikasi; Kasi meninjau lalu mengirimkannya ke Kemensos."
      navBadges={{ "/kecamatan/rekap": verifiedKec.length + (draft ? 1 : 0) }}
      actions={<Link href="/kecamatan" className="btn btn-ghost">← Antrean Wilayah</Link>}
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <Card
            title="Daftar Rekap (Batch)"
            subtitle="Pembuat rekap tidak dapat mengirimkannya sendiri (chk_batch_4eyes)"
            right={
              isOp && !draft ? (
                <form action={buatBatchAction}>
                  <input type="hidden" name="back" value="/kecamatan/rekap" />
                  <button className="btn">+ Buat Rekap Baru</button>
                </form>
              ) : null
            }
          >
            {batches.length === 0 ? (
              <p className="text-sm text-[#6C7378]">Belum ada rekap yang dibuat.</p>
            ) : (
              <ul className="space-y-3">
                {batches.map((b) => (
                  <li key={b.id} className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${b.status === "DRAFT" ? "border-[#E8913C]/60 text-[#E8913C]" : "border-[#2E6B72] text-[#6dc4ce]"}`}>
                        {b.status === "DRAFT" ? "Draft Aktif" : "Terkirim ke Kemensos"}
                      </span>
                      <span className="num text-xs text-[#6C7378]">{tgl(b.created_at)}</span>
                    </div>
                    <p className="num mt-2 font-bold text-[#EDE7DC]">{b.jumlah} pengajuan · {rupiah(b.total)}</p>
                    <p className="mt-0.5 text-xs text-[#9EA5A8]">
                      Dibuat: {b.pembuat}
                      {b.pengirim ? ` · Dikirim: ${b.pengirim}` : ""}
                    </p>
                    {!isOp && b.status === "DRAFT" && Number(b.jumlah) > 0 && (
                      <form action={submitBatchAction} className="mt-3">
                        <input type="hidden" name="back" value="/kecamatan/rekap" />
                        <input type="hidden" name="batchId" value={b.id} />
                        <button className="btn btn-ok w-full">Kirim Rekap ke Kemensos (4-Mata)</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="lg:col-span-7">
          <Card
            title="Pengajuan Siap Masuk Rekap (VERIFIED_KEC)"
            subtitle={`${verifiedKec.length} pengajuan terverifikasi kecamatan menunggu dimasukkan ke rekap draft`}
          >
            {verifiedKec.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#6C7378]">Tidak ada pengajuan berstatus VERIFIED_KEC saat ini.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th>No. / Warga</th><th>Program</th><th className="text-right">Nilai</th><th>Aksi</th></tr></thead>
                  <tbody>
                    {verifiedKec.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <Link href={`/pengajuan/${p.id}`} className="font-mono font-bold text-[#E8913C] hover:underline">{p.no_pengajuan}</Link>
                          <br />{p.nama}
                          <br /><span className="font-mono text-xs text-[#E8913C]">{svc.viewNik(p)}</span>
                          <br /><span className="text-xs text-[#9EA5A8]">{p.kelurahan}</span>
                        </td>
                        <td className="text-[#9EA5A8]">{p.program}</td>
                        <td className="text-right font-semibold text-[#EDE7DC]">{rupiah(p.nilai_diajukan)}</td>
                        <td className="space-y-1.5">
                          {isOp ? (
                            <>
                              {draft ? (
                                <form action={masukBatchAction}>
                                  <input type="hidden" name="back" value="/kecamatan/rekap" />
                                  <input type="hidden" name="id" value={p.id} />
                                  <input type="hidden" name="batchId" value={draft.id} />
                                  <button className="btn w-full">Masukkan ke Draft</button>
                                </form>
                              ) : (
                                <span className="text-xs text-[#6C7378]">Buat rekap draft dulu</span>
                              )}
                              <form action={tolakAction} className="flex gap-1">
                                <input type="hidden" name="id" value={p.id} />
                                <input type="hidden" name="back" value="/kecamatan/rekap" />
                                <input name="catatan" placeholder="Alasan tolak" required minLength={5} className="py-1 text-xs" />
                                <button className="btn btn-danger">Tolak</button>
                              </form>
                            </>
                          ) : (
                            <span className="text-xs text-[#6C7378]">Menunggu Operator memasukkan ke draft</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </ActorShell>
  );
}
