import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { sanitizeCsvCell } from "@/lib/format";

export const dynamic = "force-dynamic";

type PublicStats = {
  total_pengajuan: number;
  total_disalurkan: number;
  total_disetujui_terkini: number;
  jumlah_penyaluran: number;
  total_reversal_diterapkan: number;
  threshold_4eyes: number;
  audit_entries: number;
  audit_head_hash: string | null;
  dibuat: string;
  per_program: { program: string; jumlah: number; nilai_disalurkan: number; nilai_disetujui_terkini: number }[];
  per_kecamatan: { kecamatan: string; jumlah: number }[];
};

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const fmt = searchParams.get("format") ?? "json";
  const r = await q<{ s: PublicStats }>("SELECT api_stats_public() AS s");
  const stats = r.rows[0].s;
  const stamp = new Date().toISOString().slice(0, 10);

  if (fmt === "csv") {
    const lines = [
      ["kategori", "nama", "jumlah_pengajuan", "nilai_disalurkan_sp2d", "nilai_disetujui_terkini"].join(","),
      ...stats.per_program.map((p) => ["PROGRAM", p.program, p.jumlah, p.nilai_disalurkan, p.nilai_disetujui_terkini].map(sanitizeCsvCell).join(",")),
      ...stats.per_kecamatan.map((k) => ["KECAMATAN", k.kecamatan, k.jumlah, "", ""].map(sanitizeCsvCell).join(",")),
      ["RINGKASAN", "TOTAL_SP2D", stats.jumlah_penyaluran, stats.total_disalurkan, stats.total_disetujui_terkini].map(sanitizeCsvCell).join(","),
    ];
    return new NextResponse(lines.join("\r\n") + "\r\n", {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="transparansi-bansos-${stamp}.csv"`,
        "Cache-Control": "public, max-age=30",
      },
    });
  }

  return NextResponse.json(stats, {
    headers: {
      "Content-Disposition": `attachment; filename="transparansi-bansos-${stamp}.json"`,
      "Cache-Control": "public, max-age=30",
    },
  });
}
