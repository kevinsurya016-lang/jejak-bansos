import Link from "next/link";
import { Card, Flash, PageShell } from "@/components/chrome";
import { AccountDropdownLogin, type DemoAccountOption } from "@/components/pejabat-login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portal Pejabat & Operator" };

const PEJABAT_ACCOUNTS: DemoAccountOption[] = [
  {
    username: "operator_klojen",
    label: "Budi Santoso (operator_klojen)",
    roleLabel: "Operator Kecamatan",
    scope: "Kec. Klojen",
    group: "Pemerintah Kecamatan Klojen",
    summary: "Input warga baru, verifikasi lapangan, susun draft rekap.",
  },
  {
    username: "kasi_klojen",
    label: "Ratna Wulandari (kasi_klojen)",
    roleLabel: "Kasi Kecamatan / Pengawas",
    scope: "Kec. Klojen",
    group: "Pemerintah Kecamatan Klojen",
    summary: "Kirim rekap 4-mata ke Kemensos, catat laporan pengawas, ajukan reversal.",
  },
  {
    username: "operator_lowokwaru",
    label: "Agus Prasetyo (operator_lowokwaru)",
    roleLabel: "Operator Kecamatan",
    scope: "Kec. Lowokwaru",
    group: "Pemerintah Kecamatan Lowokwaru",
    summary: "Verifikasi lapangan & pengajuan wilayah Lowokwaru (RLS terisolasi).",
  },
  {
    username: "kasi_lowokwaru",
    label: "Dewi Lestari (kasi_lowokwaru)",
    roleLabel: "Kasi Kecamatan / Pengawas",
    scope: "Kec. Lowokwaru",
    group: "Pemerintah Kecamatan Lowokwaru",
    summary: "Kirim rekap Lowokwaru, catat laporan pengawas wilayah.",
  },
  {
    username: "verifikator_kemensos",
    label: "Hendra Wijaya (verifikator_kemensos)",
    roleLabel: "Verifikator Kemensos",
    scope: "Kemensos Pusat",
    group: "Kementerian Sosial (Pusat)",
    summary: "Verifikasi berkas masuk dari rekap kecamatan & tetapkan nilai bantuan.",
  },
  {
    username: "approver_kemensos",
    label: "Maya Anggraini (approver_kemensos)",
    roleLabel: "Approver 1 Kemensos",
    scope: "Kemensos Pusat",
    group: "Kementerian Sosial (Pusat)",
    summary: "Persetujuan bantuan tahap 1 dan keputusan reversal.",
  },
  {
    username: "approver_kemensos_2",
    label: "Rizky Pratama (approver_kemensos_2)",
    roleLabel: "Co-Approver Kemensos",
    scope: "Kemensos Pusat",
    group: "Kementerian Sosial (Pusat)",
    summary: "Co-approver wajib 4-mata untuk nilai di atas ambang Rp 10 juta.",
  },
  {
    username: "bendahara_kemensos",
    label: "Laras Setiawati (bendahara_kemensos)",
    roleLabel: "Bendahara Kemensos",
    scope: "Kemensos Pusat",
    group: "Kementerian Sosial (Pusat)",
    summary: "Eksekusi pencairan dana SP2D (idempotent, terpisah dari penyetuju).",
  },
];

export default async function PejabatLandingPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string; next?: string }>;
}) {
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";
  const demoPw = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";

  return (
    <PageShell
      badge="Portal 02 · Pejabat &amp; Operator"
      title="Portal Pejabat &amp; Pengurus Distribusi"
      subtitle="Akses terotorisasi untuk Operator Kecamatan, Kasi Kecamatan, Verifikator, Approver, dan Bendahara Kemensos. Pilih akun demo dari dropdown untuk uji cepat atau masukkan kredensial."
      actions={
        <>
          <Link href="/warga" className="btn btn-ghost">Portal Warga</Link>
          <Link href="/admin-login" className="btn btn-ghost">Portal Admin →</Link>
        </>
      }
    >
      <Flash msg={sp.msg} err={sp.err} />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <Card
            title="Masuk Pejabat / Operator"
            subtitle="Pilih peran dari dropdown untuk mengisi kredensial demo secara otomatis"
          >
            <AccountDropdownLogin
              accounts={PEJABAT_ACCOUNTS}
              demoEnabled={demo}
              demoPassword={demoPw}
              sourcePath="/pejabat"
              nextPath={sp.next}
              dropdownLabel="Dropdown Akun Demo Pejabat & Operator"
              submitLabel="Masuk ke Ruang Kerja"
            />
          </Card>
        </div>

        <div className="lg:col-span-6">
          <Card
            title="Matriks Wewenang &amp; Alur Kerja"
            subtitle="Setiap pejabat melihat NIK penerima penuh untuk keperluan verifikasi faktual"
          >
            <ol className="space-y-3 text-xs leading-relaxed text-[#9EA5A8]">
              <li className="border-b border-[rgba(237,231,220,0.1)] pb-2.5">
                <span className="eyebrow text-[#2E6B72]">01 · KECAMATAN</span>
                <p className="mt-1 text-[#EDE7DC]">Operator menginput &amp; memverifikasi warga di kelurahan kecamatannya; Kasi mengirim rekap 4-mata dan mencatat laporan pengawas lapangan.</p>
              </li>
              <li className="border-b border-[rgba(237,231,220,0.1)] pb-2.5">
                <span className="eyebrow text-[#E8913C]">02 · VERIFIKATOR &amp; APPROVER KEMENSOS</span>
                <p className="mt-1 text-[#EDE7DC]">Verifikator menetapkan nilai bantuan; Approver menyetujui (wajib 2 approver berbeda jika nilai melebihi ambang 4-mata).</p>
              </li>
              <li>
                <span className="eyebrow text-[#2E6B72]">03 · BENDAHARA &amp; HUMAN-IN-THE-LOOP</span>
                <p className="mt-1 text-[#EDE7DC]">Bendahara menerbitkan SP2D tanpa boleh merangkap approver. Jika ada kejanggalan, pengawas setempat mencatatnya secara manual di modul <code className="text-[#E8913C]">/pengawas</code>.</p>
              </li>
            </ol>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
