// Mengisi akun demo + data contoh publik LEWAT ALUR NYATA (service -> trigger -> audit log),
// sehingga audit trail & hash-chain terisi seperti operasi sungguhan.
// Pemakaian: npm run db:seed   (setelah db:setup)
import { createHash } from "node:crypto";
import { Client } from "pg";
import { loadEnv } from "./_env";

loadEnv();
const DEMO_PW = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";

async function main() {
  const { hashPassword, nikEncrypt, nikHmac } = await import("../src/lib/crypto");
  const svc = await import("../src/lib/services");
  const { pool, withUser } = await import("../src/lib/db");

  const adminUrl = new URL(process.env.ADMIN_DATABASE_URL ?? "postgres://postgres@localhost:5433/postgres");
  adminUrl.username = "jb_owner";
  adminUrl.password = process.env.JB_OWNER_PASSWORD ?? "";
  adminUrl.pathname = `/${encodeURIComponent(process.env.DB_NAME ?? "jejak_bansos")}`;
  const owner = new Client({ connectionString: adminUrl.toString() });
  await owner.connect();
  const already = await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM app_user WHERE role <> 'SYSTEM'");
  if (already.rows[0].n > 0) { console.log("Akun sudah ada — seed dilewati (RESET=1 pada db-setup untuk mengulang)."); await owner.end(); await pool().end(); return; }

  const kec = Object.fromEntries((await owner.query<{ id: number; nama: string }>("SELECT id, nama FROM kecamatan")).rows.map((r) => [r.nama, r.id]));
  const hash = hashPassword(DEMO_PW);
  const users: [string, string, string, string | null][] = [
    ["warga_demo", "Siti Rahayu (Warga Demo)", "MASYARAKAT", null],
    ["operator_klojen", "Budi Santoso (Operator Klojen)", "KEC_OPERATOR", "Klojen"],
    ["kasi_klojen", "Ratna Wulandari (Kasi Klojen)", "KEC_KASI", "Klojen"],
    ["operator_lowokwaru", "Agus Prasetyo (Operator Lowokwaru)", "KEC_OPERATOR", "Lowokwaru"],
    ["kasi_lowokwaru", "Dewi Lestari (Kasi Lowokwaru)", "KEC_KASI", "Lowokwaru"],
    ["verifikator_kemensos", "Hendra Wijaya (Verifikator)", "KEMOS_VERIFIKATOR", null],
    ["approver_kemensos", "Maya Anggraini (Approver 1)", "KEMOS_APPROVER", null],
    ["approver_kemensos_2", "Rizky Pratama (Approver 2)", "KEMOS_APPROVER", null],
    ["bendahara_kemensos", "Laras Setiawati (Bendahara)", "KEMOS_BENDAHARA", null],
    ["auditor_komdigi", "Andi Nugroho (Auditor)", "KOMDIGI_AUDITOR", null],
    ["admin_komdigi", "Fitri Handayani (Admin 1)", "KOMDIGI_ADMIN", null],
    ["admin_komdigi_2", "Wahyu Pratama (Admin 2)", "KOMDIGI_ADMIN", null],
  ];
  const id: Record<string, string> = {};
  for (const [u, nama, role, k] of users) {
    const r = await owner.query<{ id: string }>("INSERT INTO app_user(username, password_hash, nama, role, kecamatan_id) VALUES ($1,$2,$3,$4,$5) RETURNING id", [u, hash, nama, role, k ? kec[k] : null]);
    id[u] = r.rows[0].id;
  }
  await owner.end();

  const progs = Object.fromEntries((await svc.listProgram(id.admin_komdigi)).map((p: { id: number; kode: string; nama: string; nilai_default: string }) => [p.kode, p]));
  const kelId = async (uid: string, kn: number, nama: string) => (await svc.listKelurahan(uid, kn)).find((k: { id: number; nama: string }) => k.nama === nama)!.id;

  const demoNik = "0000030000000001";
  const kelKlojen = await kelId(id.operator_klojen, kec.Klojen, "Klojen");
  await withUser(id.warga_demo, async (c) => {
    await c.query("INSERT INTO warga(user_id, nik_enc, nik_hmac, nik_last4, nama, kelurahan_id) VALUES ($1,$2,$3,$4,$5,$6)",
      [id.warga_demo, nikEncrypt(demoNik), nikHmac(demoNik), demoNik.slice(-4), "Siti Rahayu", kelKlojen]);
  });

  let seq = 1;
  const nikOf = (kk: number) => `0000${String(kk).padStart(2, "0")}${String(900000 + seq++).padStart(10, "0")}`;
  const op = { Klojen: id.operator_klojen, Lowokwaru: id.operator_lowokwaru };
  const ks = { Klojen: id.kasi_klojen, Lowokwaru: id.kasi_lowokwaru };
  const NAMA = ["Slamet Riyadi", "Sri Wahyuni", "Joko Susilo", "Endang Purwati", "Bambang Hartono", "Wiwik Sulistyowati", "Hadi Kurniawan", "Tri Handayani", "Mulyono", "Sumiati", "Yuli Astuti", "Darmawan", "Nurul Hidayah", "Samsul Arifin", "Lilik Setyowati", "Supriyadi", "Kartini", "Eko Prabowo", "Rina Marlina", "Ahmad Fauzi", "Siska Amelia", "Teguh Wibowo", "Ani Yudhoyono", "Dimas Aryo"];
  let ni = 0;
  type Item = { id: string; no: string };
  const mk = async (kecN: "Klojen" | "Lowokwaru", kelNama: string, prog: string, alasan: string, nilai?: number): Promise<Item> => {
    const r = await svc.inputPengajuanOperator(op[kecN], {
      nik: nikOf(kecN === "Klojen" ? 3 : 5), nama: NAMA[ni++ % NAMA.length], kelurahanId: await kelId(op[kecN], kec[kecN], kelNama),
      programId: progs[prog].id, alasan, nilai: nilai ?? Number(progs[prog].nilai_default),
    });
    return { id: r.id, no: r.no_pengajuan };
  };
  const vk = (k: "Klojen" | "Lowokwaru", it: Item) => svc.verifikasiKecamatan(op[k], it.id);
  const batchOf = async (k: "Klojen" | "Lowokwaru", items: Item[]) => {
    await svc.buatBatch(op[k], kec[k]);
    const b = (await svc.listBatch(op[k])).find((x: { id: string; status: string }) => x.status === "DRAFT")!;
    for (const it of items) await svc.masukkanKeBatch(op[k], it.id, b.id);
    await svc.submitBatch(ks[k], b.id);
  };
  const ver = (it: Item, nilai?: number, price?: number) => svc.verifikasiKemensos(id.verifikator_kemensos, it.id, nilai ?? price!);
  const SA = "Kepala keluarga kehilangan pekerjaan dan tidak memiliki penghasilan tetap.";
  const SB = "Keluarga dengan lansia dan penyandang disabilitas, perlu bantuan kebutuhan pokok.";
  const SC = "Terdampak bencana banjir, kehilangan tempat tinggal sementara.";

  // ---- Klojen ----
  await mk("Klojen", "Oro-oro Dowo", "PKH", SA);
  const k2 = await mk("Klojen", "Samaan", "BPNT", SB);
  const k3 = await mk("Klojen", "Bareng", "BPNT", SA);
  const k4 = await mk("Klojen", "Kauman", "PKH", SB);
  const k5 = await mk("Klojen", "Sukoharjo", "BLT-KEL", SC);
  const k6 = await mk("Klojen", "Kasin", "PKH", SA);
  const k7 = await mk("Klojen", "Penanggungan", "ATENSI", "Rehabilitasi sosial penyandang disabilitas berat (terapi dan alat bantu).");
  const k8 = await mk("Klojen", "Rampal Celaket", "ATENSI", "Rehabilitasi sosial korban bencana, pemulihan tempat tinggal.");
  const k9 = await mk("Klojen", "Gadingasri", "BPNT", SB);
  const k10 = await mk("Klojen", "Kidul Dalem", "BPNT", "Pengajuan dengan data tidak lengkap.");
  await mk("Klojen", "Klojen", "BLT-KEL", SA);
  await svc.tolak(op.Klojen, k10.id, "Data kependudukan tidak sesuai hasil verifikasi lapangan.");
  await vk("Klojen", k2); await vk("Klojen", k3); await vk("Klojen", k4); await vk("Klojen", k5);
  await vk("Klojen", k6); await vk("Klojen", k7); await vk("Klojen", k8); await vk("Klojen", k9);
  await batchOf("Klojen", [k2, k3, k4, k5, k6, k7, k8]);
  // Kemensos
  await ver(k4, undefined, 3000000);
  await ver(k5, undefined, 3000000);
  await ver(k6, undefined, 3000000);
  await ver(k7, undefined, 12000000);
  await ver(k8, undefined, 12000000);
  await svc.tolak(id.verifikator_kemensos, k3.id, "Tidak lolos pencocokan DTSEN; desil kesejahteraan di luar sasaran.");
  await svc.approve(id.approver_kemensos, k4.id);
  await svc.approve(id.approver_kemensos, k6.id);
  await svc.approve(id.approver_kemensos, k7.id);
  await svc.approve(id.approver_kemensos, k8.id);
  await svc.approve(id.approver_kemensos_2, k8.id);
  await svc.salurkan(id.bendahara_kemensos, k6.id, "TRANSFER_BANK", "seed-" + k6.id);
  await svc.salurkan(id.bendahara_kemensos, k8.id, "TRANSFER_BANK", "seed-" + k8.id);
  await svc.konfirmasiDiterima(op.Klojen, k6.id);

  // Contoh lampiran dokumen + SHA-256 (QC A3)
  await withUser(op.Klojen, async (c) => {
    await c.query(
      `INSERT INTO pengajuan_dokumen(pengajuan_id, jenis_dokumen, file_path, file_hash, mime_type, size_bytes, uploaded_by)
       VALUES ($1, 'KK', '/uploads/demo/kk-klojen.pdf', $2, 'application/pdf', 182044, $3),
              ($1, 'SLIP', '/uploads/demo/slip-klojen.jpg', $4, 'image/jpeg', 94120, $3)`,
      [
        k6.id,
        createHash("sha256").update("demo-kk-k6").digest("hex"),
        op.Klojen,
        createHash("sha256").update("demo-slip-k6").digest("hex"),
      ],
    );
  });

  // ---- Lowokwaru ----
  await mk("Lowokwaru", "Dinoyo", "PKH", SA);
  const l2 = await mk("Lowokwaru", "Merjosari", "BPNT", SB);
  const l3 = await mk("Lowokwaru", "Mojolangu", "BPNT", SC);
  const l4 = await mk("Lowokwaru", "Tlogomas", "PKH", SA);
  const l5 = await mk("Lowokwaru", "Sumbersari", "BLT-KEL", SB);
  const l6 = await mk("Lowokwaru", "Tunggulwulung", "BPNT", SA);
  await mk("Lowokwaru", "Jatimulyo", "PKH", SC);
  await svc.verifikasiKecamatan(op.Lowokwaru, l2.id); await svc.verifikasiKecamatan(op.Lowokwaru, l3.id);
  await svc.verifikasiKecamatan(op.Lowokwaru, l4.id); await svc.verifikasiKecamatan(op.Lowokwaru, l5.id);
  await svc.verifikasiKecamatan(op.Lowokwaru, l6.id);
  await batchOf("Lowokwaru", [l2, l3, l4, l5]);
  await ver(l2, undefined, 2400000); await ver(l3, undefined, 2400000); await ver(l4, undefined, 3000000);
  await svc.approve(id.approver_kemensos, l2.id); await svc.approve(id.approver_kemensos_2, l3.id);
  await svc.approve(id.approver_kemensos, l4.id);
  await svc.salurkan(id.bendahara_kemensos, l2.id, "KANTOR_POS", "seed-" + l2.id);
  await svc.salurkan(id.bendahara_kemensos, l3.id, "E_WALLET", "seed-" + l3.id);
  await svc.konfirmasiDiterima(op.Lowokwaru, l2.id);

  // ---- Reversal ----
  await svc.requestReversal(id.approver_kemensos, { pengajuanId: l3.id, jenis: "KOREKSI_NILAI", nilaiBaru: 2200000, alasan: "Koreksi nilai akibat selisih hasil verifikasi ulang data penerima." });
  const rv = (await svc.listReversal(id.admin_komdigi))[0];
  await svc.decideReversal(id.approver_kemensos_2, rv.id, true);
  await svc.decideReversal(id.admin_komdigi, rv.id, true);
  await svc.applyReversal(id.admin_komdigi, rv.id);
  await svc.requestReversal(id.admin_komdigi, { pengajuanId: k4.id, jenis: "PEMBATALAN", nilaiBaru: null, alasan: "Penerima diketahui telah pindah domisili ke luar kota sebelum penyaluran." });

  // Duplikat lintas program yang diizinkan -> anomali
  await svc.inputPengajuanOperator(op.Klojen, { nik: "0000030000000001", nama: "Siti Rahayu", kelurahanId: kelKlojen, programId: progs.PKH.id, alasan: SA, nilai: 3000000 });
  await svc.inputPengajuanOperator(op.Klojen, { nik: "0000030000000001", nama: "Siti Rahayu", kelurahanId: kelKlojen, programId: progs.BPNT.id, alasan: SB, nilai: 2400000 });

  console.log("Seed demo selesai: 12 akun, data contoh melalui alur penuh. Password demo:", DEMO_PW);
  await pool().end();
}

main().catch((e) => { console.error("seed-demo GAGAL:", e); process.exit(1); });
