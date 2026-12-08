import { PageShell, Card } from "@/components/chrome";

export const metadata = { title: "Kebijakan Privasi" };

export default function Privasi() {
  const orgName = process.env.NEXT_PUBLIC_ORG_NAME ?? "Pengelola Portal Jejak Bansos (Lingkungan Demo Kota Malang)";
  const orgAddress = process.env.NEXT_PUBLIC_ORG_ADDRESS ?? "Kota Malang, Jawa Timur";
  const dpoEmail = process.env.NEXT_PUBLIC_DPO_EMAIL ?? "pdp-bansos@malangkota.example.go.id";
  const isDemo = process.env.DEMO_MODE === "true";

  return (
    <PageShell
      badge="Kepatuhan UU No. 27 Tahun 2022 (PDP)"
      title="Kebijakan Privasi"
      subtitle={
        isDemo
          ? "Ringkasan perlindungan data pribadi selaras prinsip UU PDP. Versi demonstrasi — seluruh data adalah fiktif dan naskah wajib ditinjau penasihat hukum sebelum operasional penuh."
          : "Ringkasan pemrosesan dan perlindungan data pribadi pada sistem Jejak Bansos."
      }
    >
      <div className="space-y-4">
        <Card title="1. Data yang Dikumpulkan">
          <p className="text-sm text-[#9EA5A8]">
            NIK, nama lengkap, kelurahan domisili, program bansos yang diajukan, alasan pengajuan, dan riwayat status penyaluran.
            {isDemo && <> Situs demo ini hanya memuat data <b className="text-[#EDE7DC]">fiktif</b>.</>}
          </p>
        </Card>
        <Card title="2. Tujuan &amp; Dasar Pemrosesan">
          <p className="text-sm text-[#9EA5A8]">
            Verifikasi kelayakan penerima, pencegahan penerimaan ganda lintas program, penyaluran dana SP2D, serta audit akuntabilitas penyaluran bantuan sosial oleh pengawas berwenang.
          </p>
        </Card>
        <Card title="3. Perlindungan Teknis &amp; Organisatoris">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-[#9EA5A8]">
            <li>NIK dienkripsi AES-256-GCM; pencarian memakai <i>blind index</i> HMAC-SHA256. Kunci kriptografi disimpan di luar basis data.</li>
            <li>Akses data dibatasi berdasarkan peran dan wilayah kecamatan melalui Row Level Security (RLS) PostgreSQL.</li>
            <li>Seluruh perubahan data dan aktivitas autentikasi tercatat pada jejak audit append-only berantai hash SHA-256.</li>
            <li>Halaman transparansi publik hanya menampilkan agregat statistik tanpa data pribadi (zero PII).</li>
            <li>Pelacakan publik mensyaratkan nomor pengajuan <i>dan</i> NIK lengkap serta dibatasi laju percobaan (dual rate-limit).</li>
          </ul>
        </Card>
        <Card title="4. Hak Subjek Data">
          <p className="text-sm text-[#9EA5A8]">
            Warga berhak mengakses, memperbaiki, dan mengajukan keberatan atas pemrosesan datanya melalui kantor kecamatan setempat. Jejak audit bersifat permanen demi akuntabilitas keuangan negara; koreksi atas keputusan yang telah disetujui dilakukan melalui mekanisme reversal 2-approver yang tercatat.
          </p>
        </Card>
        <Card title="5. Pengendali Data &amp; Pejabat Perlindungan Data Pribadi (DPO)">
          <dl className="space-y-1 text-sm text-[#9EA5A8]">
            <div><dt className="inline font-semibold text-[#EDE7DC]">Instansi: </dt><dd className="inline">{orgName}</dd></div>
            <div><dt className="inline font-semibold text-[#EDE7DC]">Alamat: </dt><dd className="inline">{orgAddress}</dd></div>
            <div><dt className="inline font-semibold text-[#EDE7DC]">Kontak DPO: </dt><dd className="inline font-mono text-xs text-[#E8913C]">{dpoEmail}</dd></div>
          </dl>
        </Card>
      </div>
    </PageShell>
  );
}
