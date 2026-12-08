import { PageShell } from "@/components/chrome";
import { LacakForm } from "@/components/lacak-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lacak Pengajuan" };

export default function LacakPage() {
  const isDemo = process.env.DEMO_MODE === "true";
  return (
    <PageShell
      badge="Layanan Publik Tanpa Login"
      title="Lacak Pengajuan Bansos"
      subtitle="Masukkan nomor pengajuan dan 16 digit NIK untuk melihat status terkini dan riwayat proses yang tercatat pada jejak audit."
    >
      <LacakForm />
      {isDemo && (
        <p className="panel mt-6 rounded-md px-4 py-3 text-xs text-[#9EA5A8]">
          <b className="text-[#E8913C]">Petunjuk Demo:</b> Masuk sebagai <code className="text-[#EDE7DC]">warga_demo</code> untuk melihat nomor pengajuan contoh, lalu lacak di sini menggunakan NIK demo <code className="text-[#EDE7DC]">0000030000000001</code>.
        </p>
      )}
    </PageShell>
  );
}
