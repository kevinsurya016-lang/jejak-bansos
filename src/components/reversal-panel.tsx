import { Card } from "@/components/chrome";
import { rupiah, tgl } from "@/lib/format";
import type { Pengajuan, ReversalRow } from "@/lib/services";
import { reversalApplyAction, reversalDecideAction, reversalRequestAction } from "@/app/actions";

const ST: Record<string, string> = {
  PENDING: "Menunggu approver 1",
  APPROVED_1: "Menunggu approver 2",
  APPROVED: "Disetujui 2 approver",
  REJECTED: "Ditolak",
};

export function ReversalPanel({ rows, eligible, userId, back, canDecide, canRequest }: {
  rows: ReversalRow[]; eligible: Pengajuan[]; userId: string; back: string; canDecide: boolean; canRequest: boolean;
}) {
  return (
    <Card title="Reversal (koreksi data terkunci)" subtitle="Pengajuan yang sudah disetujui hanya dapat dikoreksi/dibatalkan lewat 2 approver berbeda — dan pemohon tidak boleh ikut menyetujui.">
      {canRequest && eligible.length > 0 && (
        <form action={reversalRequestAction} className="mb-5 grid gap-3 rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4 sm:grid-cols-2 md:grid-cols-5">
          <input type="hidden" name="back" value={back} />
          <div className="sm:col-span-2 md:col-span-2">
            <label htmlFor="rv-p">Pengajuan</label>
            <select id="rv-p" name="pengajuanId">
              {eligible.map((p) => <option key={p.id} value={p.id}>{p.no_pengajuan} · {p.nama} · {rupiah(p.nilai_disetujui)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="rv-j">Jenis</label>
            <select id="rv-j" name="jenis"><option value="KOREKSI_NILAI">Koreksi nilai</option><option value="PEMBATALAN">Pembatalan</option></select>
          </div>
          <div>
            <label htmlFor="rv-n">Nilai baru (Rp)</label>
            <input id="rv-n" name="nilaiBaru" type="number" min={1000} placeholder="khusus koreksi" />
          </div>
          <div className="sm:col-span-2 md:col-span-4">
            <label htmlFor="rv-a">Alasan (min. 20 karakter)</label>
            <input id="rv-a" name="alasan" required minLength={20} placeholder="Jelaskan dasar koreksi atau pembatalan secara lengkap" />
          </div>
          <div className="flex items-end"><button className="btn w-full">Ajukan Reversal</button></div>
        </form>
      )}
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-[#6C7378]">Belum ada permintaan reversal.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Pengajuan</th><th>Jenis</th><th>Alasan</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const mine = r.requested_by === userId || r.approved_by === userId;
                return (
                  <tr key={r.id}>
                    <td className="font-mono">
                      <span className="text-[#EDE7DC]">{r.no_pengajuan}</span>
                      <br /><span className="font-sans text-xs text-[#9EA5A8]">oleh {r.peminta}<br />{tgl(r.created_at)}</span>
                    </td>
                    <td className="whitespace-nowrap">{r.jenis === "KOREKSI_NILAI" ? `Koreksi → ${rupiah(r.nilai_baru)}` : "Pembatalan"}</td>
                    <td className="max-w-64 text-[#9EA5A8]">{r.alasan}</td>
                    <td>
                      <span className="rounded-full border border-[rgba(237,231,220,0.2)] px-2.5 py-0.5 text-xs font-semibold text-[#EDE7DC]">{ST[r.status]}</span>
                      {r.applied_at && <p className="mt-1 text-xs font-medium text-[#6dc4ce]">Diterapkan {tgl(r.applied_at)}</p>}
                    </td>
                    <td className="space-y-1.5">
                      {canDecide && !r.applied_at && (r.status === "PENDING" || r.status === "APPROVED_1") && !mine && (
                        <div className="flex flex-wrap gap-1.5">
                          <form action={reversalDecideAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="setuju" value="1" /><button className="btn btn-ok">Setujui</button></form>
                          <form action={reversalDecideAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><input type="hidden" name="setuju" value="0" /><button className="btn btn-danger">Tolak</button></form>
                        </div>
                      )}
                      {canDecide && mine && (r.status === "PENDING" || r.status === "APPROVED_1") && (
                        <span className="text-xs text-[#6C7378]">Anda tidak boleh memutus lagi (4-mata)</span>
                      )}
                      {canDecide && r.status === "APPROVED" && !r.applied_at && (
                        <form action={reversalApplyAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="back" value={back} /><button className="btn">Terapkan</button></form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
