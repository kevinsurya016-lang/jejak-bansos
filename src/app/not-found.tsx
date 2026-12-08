import Link from "next/link";
import { PageShell } from "@/components/chrome";

export default function NotFound() {
  return (
    <PageShell badge="404" title="Halaman Tidak Ditemukan" subtitle="Tautan yang Anda buka tidak tersedia atau Anda tidak memiliki akses ke sumber daya tersebut.">
      <div className="flex gap-3">
        <Link href="/" className="btn">Kembali ke Beranda</Link>
        <Link href="/lacak" className="btn btn-ghost">Lacak Pengajuan</Link>
      </div>
    </PageShell>
  );
}
