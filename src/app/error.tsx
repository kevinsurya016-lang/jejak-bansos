"use client";

import Link from "next/link";

export default function ErrorBoundary({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-4 text-center">
      <span className="eyebrow text-rose-400">Gangguan Sementara</span>
      <h1 className="font-display mt-3 text-2xl font-bold text-[#EDE7DC]">Terjadi Kendala Saat Memproses Permintaan</h1>
      <p className="mt-2 text-sm text-[#9EA5A8]">
        Sistem tidak menampilkan rincian teknis demi keamanan. Silakan coba muat ulang atau kembali ke halaman utama.
      </p>
      <div className="mt-6 flex gap-3">
        <button type="button" onClick={reset} className="btn">Coba Lagi</button>
        <Link href="/" className="btn btn-ghost">Kembali ke Beranda</Link>
      </div>
    </main>
  );
}
