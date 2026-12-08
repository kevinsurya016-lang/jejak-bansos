import { PageShell, Card } from "@/components/chrome";

export const metadata = { title: "Syarat Layanan" };

export default function Syarat() {
  const isDemo = process.env.DEMO_MODE === "true";
  return (
    <PageShell
      badge="Ketentuan Penggunaan"
      title="Syarat Layanan"
      subtitle={isDemo ? "Versi demonstrasi — wajib ditinjau penasihat hukum sebelum operasional penuh." : "Ketentuan penggunaan sistem Jejak Bansos."}
    >
      <Card>
        <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[#9EA5A8]">
          {isDemo && (
            <li>Situs ini berjalan dalam <b className="text-[#EDE7DC]">mode demonstrasi</b>. Seluruh akun, NIK, dan penyaluran bersifat fiktif; tidak ada dana yang disalurkan.</li>
          )}
          <li>Dilarang mencoba mengakses data di luar kewenangan peran, melakukan pengujian kerentanan tanpa izin tertulis, atau membebani layanan secara otomatis.</li>
          <li>Seluruh aktivitas mutasi data, percobaan login, verifikasi MFA, dan perubahan konfigurasi tercatat permanen pada jejak audit berantai hash.</li>
          <li>Pemegang akun petugas wajib menjaga kerahasiaan kata sandi serta mengaktifkan MFA (TOTP) untuk peran berwenang tinggi.</li>
          <li>Penyelenggara berhak mencabut sesi atau menonaktifkan akun apabila terdeteksi penyalahgunaan atau pelanggaran keamanan.</li>
        </ol>
      </Card>
    </PageShell>
  );
}
