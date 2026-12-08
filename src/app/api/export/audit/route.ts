import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listAuditForExport } from "@/lib/services";
import { sanitizeCsvCell } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Autentikasi diperlukan." }, { status: 401 });
  if (s.role !== "KOMDIGI_AUDITOR" && s.role !== "KOMDIGI_ADMIN") {
    return NextResponse.json({ error: "Hanya Auditor atau Admin Komdigi yang berhak mengunduh jejak audit." }, { status: 403 });
  }

  const rows = await listAuditForExport(s.userId, 5000);
  const header = ["id", "waktu_utc", "username", "nama", "peran", "tabel", "record_id", "aksi", "prev_hash", "row_hash"];
  const lines = [
    header.join(","),
    ...rows.map((r) => [
      r.id,
      new Date(r.at).toISOString(),
      r.username,
      r.nama,
      r.role,
      r.tabel,
      r.record_id,
      r.aksi,
      r.prev_hash,
      r.row_hash,
    ].map(sanitizeCsvCell).join(",")),
  ];

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(lines.join("\r\n") + "\r\n", {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="jejak-bansos-audit-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
