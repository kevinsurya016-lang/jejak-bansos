import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { nikHmac, validNik } from "@/lib/crypto";
import { extractClientIp } from "@/lib/http";

export const dynamic = "force-dynamic";

// Endpoint publik: nomor pengajuan + NIK lengkap dicocokkan via HMAC blind index.
// Dual rate-limit (per-IP & per-nomor) + respons 404 seragam agar tidak membocorkan keberadaan data.
export async function POST(req: Request) {
  const ip = extractClientIp(req.headers);
  const rlIp = await q<{ ok: boolean }>("SELECT api_rate_limit($1, 10, 300) AS ok", ["lacak-ip:" + ip]);
  if (!rlIp.rows[0].ok) {
    return NextResponse.json({ error: "Terlalu banyak percobaan. Coba lagi dalam beberapa menit." }, { status: 429 });
  }

  let body: { no?: string; nik?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 400 });
  }

  const no = String(body.no ?? "").trim().toUpperCase();
  const nik = String(body.nik ?? "").trim();
  if (!/^BNS-\d{4}-\d{6}$/.test(no) || !validNik(nik)) {
    return NextResponse.json({ error: "Nomor pengajuan atau NIK tidak sesuai format." }, { status: 400 });
  }

  const rlNo = await q<{ ok: boolean }>("SELECT api_rate_limit($1, 10, 300) AS ok", ["lacak-no:" + no]);
  if (!rlNo.rows[0].ok) {
    return NextResponse.json({ error: "Terlalu banyak percobaan untuk nomor pengajuan ini. Coba lagi nanti." }, { status: 429 });
  }

  const r = await q<{ d: unknown }>("SELECT api_lacak($1, $2) AS d", [no, nikHmac(nik)]);
  if (!r.rows[0].d) {
    return NextResponse.json({ error: "Data tidak ditemukan. Periksa kembali nomor pengajuan dan NIK Anda." }, { status: 404 });
  }
  return NextResponse.json(r.rows[0].d, { headers: { "Cache-Control": "no-store" } });
}
