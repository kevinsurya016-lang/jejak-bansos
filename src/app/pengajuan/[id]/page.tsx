import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { wargaKonfirmasiTerimaAction } from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash } from "@/components/chrome";
import { PrintButton } from "@/components/print-button";
import { requireRole } from "@/lib/auth";
import { ROLE_HOME, ROLE_LABEL, rupiah, STATUS_DESC, STATUS_LABEL, STATUS_TONE, tgl } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "Detail Pengajuan" };

export default async function PengajuanDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; err?: string }>;
}) {
  const s = await requireRole();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!z.string().uuid().safeParse(id).success) notFound();

  const detail = await svc.getPengajuanDetail(s.userId, id);
  if (!detail) notFound();
  const { pengajuan: p, timeline, penyaluran, reversals, dokumen, verifikasi } = detail;

  return (
    <ActorShell
      session={s}
      badge={`Detail Berkas · ${p.no_pengajuan}`}
      title={`Pengajuan ${p.no_pengajuan}`}
      subtitle={STATUS_DESC[p.status]}
      actions={
        <>
          <PrintButton />
          <Link href={ROLE_HOME[s.role] ?? "/"} className="no-print btn btn-ghost">← Kembali ke Antrean</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card
            title="Informasi Penerima &amp; Program"
            right={<span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_TONE[p.status]}`}>{STATUS_LABEL[p.status]}</span>}
          >
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="eyebrow text-[#6C7378]">Nama Penerima</dt><dd className="mt-1 font-bold text-[#EDE7DC]">{p.nama}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">NIK Penerima</dt><dd className="mt-1 font-mono text-[#E8913C]">{svc.viewNik(p)}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Wilayah Domisili</dt><dd className="mt-1 text-[#9EA5A8]">{p.kelurahan}, Kec. {p.kecamatan}, {p.kota_kab}, {p.provinsi}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Program Bantuan</dt><dd className="mt-1 font-semibold text-[#EDE7DC]">{p.program}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Nilai Diajukan</dt><dd className="num mt-1 font-semibold text-[#9EA5A8]">{rupiah(p.nilai_diajukan)}</dd></div>
              <div><dt className="eyebrow text-[#6C7378]">Nilai Disetujui</dt><dd className="num mt-1 text-base font-bold text-[#E8913C]">{rupiah(p.nilai_disetujui)}</dd></div>
              <div className="sm:col-span-2"><dt className="eyebrow text-[#6C7378]">Alasan Pengajuan</dt><dd className="mt-1.5 border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3 text-[#9EA5A8]">{p.alasan}</dd></div>
              {p.catatan_tolak && (
                <div className="sm:col-span-2"><dt className="eyebrow text-rose-400">Catatan Penolakan</dt><dd className="mt-1.5 border border-rose-500/40 bg-[#0A0C0E] p-3 text-rose-300">{p.catatan_tolak}</dd></div>
              )}
            </dl>
          </Card>

          <Card title="Riwayat Jejak Audit Berantai (Hash-Chain)" subtitle="Seluruh perubahan status dan nilai tercatat permanen di basis data">
            <ol className="space-y-3 border-l border-[rgba(237,231,220,0.18)] pl-4">
              {timeline.map((ev) => (
                <li key={ev.id} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#E8913C]" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#EDE7DC]">
                      {ev.status_lama && ev.status_lama !== ev.status_baru
                        ? `${STATUS_LABEL[ev.status_lama] ?? ev.status_lama} → ${STATUS_LABEL[ev.status_baru ?? ""] ?? ev.status_baru}`
                        : ev.aksi === "INSERT"
                          ? "Pengajuan Dibuat (SUBMITTED)"
                          : `Pembaruan (${STATUS_LABEL[ev.status_baru ?? ""] ?? ev.status_baru})`}
                    </span>
                    <span className="font-mono text-[11px] text-[#6C7378]">#{ev.id} · {ev.hash_prefix}</span>
                  </div>
                  <p className="text-xs text-[#9EA5A8]">
                    Oleh <b className="text-[#EDE7DC]">{ev.pelaku_nama}</b> ({ROLE_LABEL[ev.pelaku_role] ?? ev.pelaku_role}) · <span className="num">{tgl(ev.at)}</span>
                  </p>
                  {ev.nilai_lama !== ev.nilai_baru && ev.nilai_baru && (
                    <p className="num mt-0.5 text-xs text-[#6dc4ce]">Nilai disetujui: {ev.nilai_lama ? `${rupiah(ev.nilai_lama)} → ` : ""}{rupiah(ev.nilai_baru)}</p>
                  )}
                </li>
              ))}
            </ol>
          </Card>

          <Card title="Riwayat Verifikasi Terstruktur" subtitle="Log keputusan verifikasi per tahap (Kecamatan & Kemensos)">
            {verifikasi.length ? (
              <ul className="space-y-2.5 text-xs">
                {verifikasi.map((v) => (
                  <li key={v.id} className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`font-bold ${v.status === "REJECTED" ? "text-[#E8913C]" : "text-[#6dc4ce]"}`}>
                        {v.tahap} · {v.status}
                      </span>
                      <span className="num text-[#6C7378]">{tgl(v.verified_at)}</span>
                    </div>
                    <p className="mt-1 text-[#EDE7DC]">{v.catatan ?? "Tanpa catatan tambahan."}</p>
                    <p className="mt-1 text-[#9EA5A8]">Pemeriksa: {v.verifikator_nama}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#6C7378]">Belum ada catatan verifikasi pada berkas ini.</p>
            )}
          </Card>

          <Card title="Dokumen Pendukung &amp; Integritas SHA-256" subtitle="Sidik jari kriptografi berkas lampiran (append-only)">
            {dokumen.length ? (
              <ul className="space-y-2.5 text-xs">
                {dokumen.map((d) => (
                  <li key={d.id} className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#EDE7DC]">{d.jenis_dokumen} · <span className="font-mono font-normal text-[#9EA5A8]">{d.file_path}</span></span>
                      <span className="num text-[#6C7378]">{d.mime_type} · {(Number(d.size_bytes) / 1024).toFixed(1)} KB</span>
                    </div>
                    <p className="mt-1 break-all font-mono text-[11px] text-[#E8913C]">SHA-256: {d.file_hash}</p>
                    {d.catatan && <p className="mt-1 text-xs text-[#9EA5A8]">Catatan: {d.catatan}</p>}
                    <p className="mt-0.5 text-[#6C7378]">Diunggah oleh {d.uploader_nama} · <span className="num">{tgl(d.uploaded_at)}</span></p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#6C7378]">Belum ada dokumen pendukung yang dilampirkan.</p>
            )}
          </Card>

          {s.role === "MASYARAKAT" && p.status === "DISBURSED" && (
            <Card
              title="Konfirmasi Penerimaan Bantuan (Wajib Bukti Valid)"
              subtitle="Unggah foto bukti penerimaan/struk/surat tanda terima (JPG, PNG, WebP, atau PDF maks. 5 MB) agar status berubah menjadi Diterima."
            >
              <form action={wargaKonfirmasiTerimaAction} className="space-y-3">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="back" value={`/pengajuan/${p.id}`} />
                <div>
                  <label htmlFor="bukti-file">File Bukti Penerimaan Sah</label>
                  <input id="bukti-file" name="bukti" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required />
                </div>
                <div>
                  <label htmlFor="bukti-catatan">Keterangan Penerimaan</label>
                  <input id="bukti-catatan" name="catatan" placeholder="Contoh: Dana diterima utuh di rekening / kantor pos tanggal hari ini" />
                </div>
                <button className="btn btn-ok">Approve Bantuan Sudah Diterima</button>
              </form>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Otorisasi &amp; Pemisahan Tugas">
            <dl className="space-y-2.5 text-xs">
              <div><dt className="text-[#6C7378]">Verifikator Kemensos</dt><dd className="font-semibold text-[#EDE7DC]">{p.verifikator_nama ?? "—"}</dd></div>
              <div><dt className="text-[#6C7378]">Approver 1</dt><dd className="font-semibold text-[#EDE7DC]">{p.approver_nama ?? "—"}</dd></div>
              <div><dt className="text-[#6C7378]">Co-Approver (4-Mata)</dt><dd className="font-semibold text-[#EDE7DC]">{p.co_approver_nama ?? "—"}</dd></div>
              <div><dt className="text-[#6C7378]">Tanggal Diajukan</dt><dd className="num text-[#9EA5A8]">{tgl(p.created_at)}</dd></div>
              <div><dt className="text-[#6C7378]">Pembaruan Terakhir</dt><dd className="num text-[#9EA5A8]">{tgl(p.updated_at)}</dd></div>
            </dl>
          </Card>

          <Card title="Catatan Penyaluran (SP2D)">
            {penyaluran ? (
              <dl className="space-y-2.5 text-xs">
                <div><dt className="text-[#6C7378]">Nomor SP2D</dt><dd className="font-mono text-sm font-bold text-[#E8913C]">{penyaluran.no_sp2d}</dd></div>
                <div><dt className="text-[#6C7378]">Nilai Disalurkan</dt><dd className="num font-bold text-[#EDE7DC]">{rupiah(penyaluran.nilai)}</dd></div>
                <div><dt className="text-[#6C7378]">Metode</dt><dd className="text-[#9EA5A8]">{penyaluran.metode}</dd></div>
                <div><dt className="text-[#6C7378]">Bendahara Pelaksana</dt><dd className="font-semibold text-[#EDE7DC]">{penyaluran.pelaksana}</dd></div>
                <div><dt className="text-[#6C7378]">Tanggal SP2D</dt><dd className="num text-[#9EA5A8]">{tgl(penyaluran.tanggal_sp2d)}</dd></div>
                <div><dt className="text-[#6C7378]">Waktu Penyaluran</dt><dd className="num text-[#9EA5A8]">{tgl(penyaluran.created_at)}</dd></div>
                <div><dt className="text-[#6C7378]">Diterima Warga</dt><dd className="num text-[#6dc4ce]">{penyaluran.received_at ? tgl(penyaluran.received_at) : "Menunggu konfirmasi"}</dd></div>
              </dl>
            ) : (
              <p className="text-xs text-[#6C7378]">Belum ada catatan penyaluran SP2D.</p>
            )}
          </Card>

          {reversals.length > 0 && (
            <Card title="Riwayat Reversal 2-Approver">
              <ul className="space-y-2.5 text-xs">
                {reversals.map((r) => (
                  <li key={r.id} className="rounded border border-[#E8913C]/40 bg-[#0A0C0E] p-2.5">
                    <p className="font-bold text-[#E8913C]">{r.jenis === "KOREKSI_NILAI" ? `Koreksi → ${rupiah(r.nilai_baru)}` : "Pembatalan"} · {r.status}</p>
                    <p className="mt-0.5 text-[#9EA5A8]">{r.alasan}</p>
                    <p className="mt-1 text-[11px] text-[#6C7378]">Pemohon: {r.peminta}{r.applied_at ? ` · Diterapkan ${tgl(r.applied_at)}` : ""}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </ActorShell>
  );
}
