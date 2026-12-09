import Link from "next/link";
import {
  adminCreateUserAction,
  adminDeleteAllDataAction,
  adminDeletePengajuanAction,
  adminDeleteUserAction,
  adminGenerateDataAction,
  adminManipulatePengajuanAction,
  adminUpdateUserAction,
} from "@/app/actions";
import { ActorShell } from "@/components/actor-shell";
import { Card, Flash, Stat } from "@/components/chrome";
import { requireRole } from "@/lib/auth";
import { ROLE_LABEL, rupiah, STATUS_LABEL, STATUS_TONE } from "@/lib/format";
import * as svc from "@/lib/services";

export const dynamic = "force-dynamic";
export const metadata = { title: "God Mode Admin · Pengelola Data" };

const EDITABLE_ROLES = [
  "MASYARAKAT",
  "KEC_OPERATOR",
  "KEC_KASI",
  "KEMOS_VERIFIKATOR",
  "KEMOS_APPROVER",
  "KEMOS_BENDAHARA",
  "KOMDIGI_ADMIN",
];

export default async function AdminGodModePage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string }>;
}) {
  const s = await requireRole("KOMDIGI_ADMIN");
  const sp = await searchParams;

  const [users, pengajuan, kecs, kels, chain] = await Promise.all([
    svc.adminListUsers(s.userId),
    svc.listPengajuan(s.userId, { limit: 200 }),
    svc.listKecamatanPublic(),
    svc.listKelurahanPublic(),
    svc.verifyChainFast(s.userId),
  ]);

  const totalDisalurkan = pengajuan
    .filter((p) => p.status === "DISBURSED" || p.status === "RECEIVED")
    .reduce((acc, p) => acc + Number(p.nilai_disetujui ?? p.nilai_diajukan ?? 0), 0);

  return (
    <ActorShell
      session={s}
      badge="Admin · God Mode Pengelola Data"
      title="Admin God Mode — Perancang &amp; Manipulasi Data"
      subtitle="Pusat kendali penuh akun demo dan warga, auto-generate data simulasi, hapus semua data, serta manipulasi langsung status dan nominal pengajuan."
      actions={
        <>
          <Link href="/pengawas" className="btn btn-ghost">Catatan Pengawas →</Link>
          <Link href="/komdigi/audit" className="btn">Jejak Audit</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Total Pengajuan" value={pengajuan.length} accent="indigo" />
        <Stat label="Total Akun Aktif" value={users.filter((u) => u.aktif).length} hint={`dari ${users.length} akun`} accent="sky" />
        <Stat label="Dana Tersalurkan" value={rupiah(totalDisalurkan)} accent="emerald" />
        <Stat label="Hash-Chain Audit" value={chain.ok ? "Utuh" : "RUSAK"} hint={`${chain.total_entries} catatan`} accent="amber" />
      </div>

      {/* Bagian 1: Generator & Reset */}
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card
          title="Auto Generate Data Demo"
          subtitle="Memulihkan akun demo standar (jika kosong) & menambahkan warga + pengajuan realistis acak Kota Malang"
        >
          <form action={adminGenerateDataAction} className="flex flex-wrap items-end gap-3">
            <div className="min-w-44 flex-1">
              <label htmlFor="gen-count">Jumlah Data Pengajuan Baru</label>
              <select id="gen-count" name="count" defaultValue="8">
                <option value="5">5 Warga &amp; Pengajuan (+ akun demo)</option>
                <option value="10">10 Warga &amp; Pengajuan (+ akun demo)</option>
                <option value="20">20 Warga &amp; Pengajuan (+ akun demo)</option>
              </select>
            </div>
            <button className="btn">Auto Generate Data</button>
          </form>
        </Card>

        <Card
          title="Delete All Data (Reset Simulasi)"
          subtitle="Menghapus seluruh pengajuan, warga, batch, penyaluran, catatan, dan akun non-admin. Akun Admin & hash-chain audit tetap terjaga."
        >
          <form action={adminDeleteAllDataAction} className="flex flex-wrap items-end gap-3">
            <div className="min-w-48 flex-1">
              <label htmlFor="del-all-confirm">Konfirmasi Penghapusan</label>
              <input
                id="del-all-confirm"
                name="konfirmasi"
                placeholder="Ketik persis: HAPUS SEMUA"
                required
              />
            </div>
            <button className="btn btn-danger">Delete All Data</button>
          </form>
        </Card>
      </div>

      {/* Bagian 2: Rancang Akun Demo / Akun Warga Baru */}
      <Card
        title="Rancang Akun Demo / Akun Warga Baru"
        subtitle="Tambahkan akun Warga (isi NIK & Kelurahan) maupun Pejabat/Admin (kecamatan wajib untuk Operator/Kasi)"
        className="mb-6"
      >
        <form action={adminCreateUserAction} className="grid gap-3 md:grid-cols-4">
          <div>
            <label htmlFor="cu-user">Username</label>
            <input id="cu-user" name="username" pattern="[a-z0-9_]+" minLength={3} placeholder="contoh: warga_baru" required />
          </div>
          <div>
            <label htmlFor="cu-pw">Password</label>
            <input id="cu-pw" name="password" type="password" minLength={6} defaultValue="Demo@Bansos2026" required />
          </div>
          <div>
            <label htmlFor="cu-nama">Nama Lengkap</label>
            <input id="cu-nama" name="nama" minLength={2} placeholder="Nama akun / warga" required />
          </div>
          <div>
            <label htmlFor="cu-role">Peran (Role)</label>
            <select id="cu-role" name="role" defaultValue="MASYARAKAT">
              {EDITABLE_ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cu-kec">Kecamatan (untuk Operator/Kasi)</label>
            <select id="cu-kec" name="kecamatanId" defaultValue="">
              <option value="">— Tidak perlu (kecuali Kec.) —</option>
              {kecs.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="cu-nik">NIK 16 Digit (Wajib jika Masyarakat)</label>
            <input id="cu-nik" name="nik" inputMode="numeric" maxLength={16} placeholder="3573xxxxxxxxxxxx" />
          </div>
          <div>
            <label htmlFor="cu-kel">Kelurahan (Wajib jika Masyarakat)</label>
            <select id="cu-kel" name="kelurahanId" defaultValue="">
              <option value="">— Pilih jika akun warga —</option>
              {kels.map((k) => <option key={k.id} value={k.id}>Kec. {k.kecamatan} — {k.nama}</option>)}
            </select>
          </div>
          <div className="flex items-end">
            <button className="btn w-full">+ Buat Akun Baru</button>
          </div>
        </form>
      </Card>

      {/* Bagian 3: Kelola Semua Akun */}
      <Card
        title="Manajemen Akun Demo &amp; Warga"
        subtitle={`Menampilkan ${users.length} akun. NIK penuh terlihat bagi Admin; Anda bisa ubah peran, reset password, nonaktifkan, atau hapus akun.`}
        className="mb-6"
      >
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Username &amp; NIK</th>
                <th>Edit Nama, Peran &amp; Status</th>
                <th className="text-right">Hapus</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === s.userId;
                const fullNik = u.nik_enc ? svc.viewNik({ nik_enc: u.nik_enc }) : null;
                return (
                  <tr key={u.id}>
                    <td className="min-w-44">
                      <span className="font-mono font-bold text-[#E8913C]">{u.username}</span>
                      {isSelf && <span className="ml-1.5 rounded-full border border-[#2E6B72] px-2 py-0.5 text-[10px] text-[#6dc4ce]">Sesi ini</span>}
                      {fullNik && (
                        <>
                          <br /><span className="font-mono text-xs text-[#EDE7DC]">NIK: {fullNik}</span>
                          <br /><span className="text-xs text-[#6C7378]">{u.kelurahan_nama}</span>
                        </>
                      )}
                      {!fullNik && u.kecamatan_nama && (
                        <><br /><span className="text-xs text-[#6C7378]">Wilayah: {u.kecamatan_nama}</span></>
                      )}
                    </td>
                    <td className="min-w-[440px]">
                      <form action={adminUpdateUserAction} className="grid gap-2 sm:grid-cols-6">
                        <input type="hidden" name="userId" value={u.id} />
                        <input name="nama" defaultValue={u.nama} className="py-1 text-xs sm:col-span-2" required />
                        <select name="role" defaultValue={u.role} className="py-1 text-xs sm:col-span-1">
                          {EDITABLE_ROLES.map((r) => (
                            <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>
                          ))}
                        </select>
                        <select name="kecamatanId" defaultValue={u.kecamatan_id ?? ""} className="py-1 text-xs sm:col-span-1">
                          <option value="">— Non-Kec —</option>
                          {kecs.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
                        </select>
                        <select name="aktif" defaultValue={u.aktif ? "1" : "0"} className="py-1 text-xs sm:col-span-1">
                          <option value="1">Aktif</option>
                          <option value="0">Nonaktif</option>
                        </select>
                        <div className="flex gap-1 sm:col-span-1">
                          <input name="newPassword" type="password" placeholder="PW baru" className="w-24 py-1 text-xs" />
                          <button className="btn btn-ok shrink-0">Simpan</button>
                        </div>
                      </form>
                    </td>
                    <td className="text-right">
                      {!isSelf && (
                        <form action={adminDeleteUserAction}>
                          <input type="hidden" name="userId" value={u.id} />
                          <button className="btn btn-danger">Hapus</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Bagian 4: Manipulasi Data Pengajuan (God Mode) */}
      <Card
        title="Perancang &amp; Manipulasi Pengajuan (God Mode)"
        subtitle="Ubah status, nominal diajukan, nominal disetujui, atau alasan langsung melewati guard normal (tetap tercatat di audit trail)."
      >
        {pengajuan.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#6C7378]">Belum ada pengajuan. Gunakan Auto Generate Data di atas untuk membuat data simulasi.</p>
        ) : (
          <div className="space-y-3">
            {pengajuan.map((p) => (
              <div key={p.id} className="rounded border border-[rgba(237,231,220,0.13)] bg-[#0A0C0E] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(237,231,220,0.1)] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link href={`/pengajuan/${p.id}`} className="font-mono text-sm font-bold text-[#E8913C] hover:underline">
                      {p.no_pengajuan}
                    </Link>
                    <span className="font-semibold text-[#EDE7DC]">{p.nama}</span>
                    <span className="font-mono text-[#6dc4ce]">NIK: {svc.viewNik(p)}</span>
                    <span className="text-[#6C7378]">· {p.program} · {p.kelurahan}, {p.kecamatan}</span>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[p.status]}`}>
                    {STATUS_LABEL[p.status]}
                  </span>
                </div>

                <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                  <form action={adminManipulatePengajuanAction} className="grid flex-1 gap-2 sm:grid-cols-6">
                    <input type="hidden" name="id" value={p.id} />
                    <div>
                      <label htmlFor={`st-${p.id}`}>Status</label>
                      <select id={`st-${p.id}`} name="status" defaultValue={p.status} className="py-1.5 text-xs">
                        {Object.keys(STATUS_LABEL).map((k) => (
                          <option key={k} value={k}>{k}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`nd-${p.id}`}>Diajukan (Rp)</label>
                      <input id={`nd-${p.id}`} name="nilaiDiajukan" type="number" min={1000} defaultValue={Number(p.nilai_diajukan)} className="py-1.5 text-xs" required />
                    </div>
                    <div>
                      <label htmlFor={`ns-${p.id}`}>Disetujui (Rp)</label>
                      <input id={`ns-${p.id}`} name="nilaiDisetujui" type="number" min={1000} defaultValue={p.nilai_disetujui ? Number(p.nilai_disetujui) : ""} placeholder="Opsional" className="py-1.5 text-xs" />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor={`al-${p.id}`}>Alasan Pengajuan</label>
                      <input id={`al-${p.id}`} name="alasan" defaultValue={p.alasan} minLength={10} className="py-1.5 text-xs" required />
                    </div>
                    <div className="flex items-end">
                      <button className="btn btn-ok w-full py-1.5">Simpan Perubahan</button>
                    </div>
                  </form>

                  <form action={adminDeletePengajuanAction}>
                    <input type="hidden" name="id" value={p.id} />
                    <button className="btn btn-danger py-1.5">Hapus</button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </ActorShell>
  );
}
