import { NextResponse } from "next/server";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const r = await q<{ s: unknown }>("SELECT api_stats_public() AS s");
    return NextResponse.json(r.rows[0].s, { headers: { "Cache-Control": "public, max-age=30" } });
  } catch {
    return NextResponse.json({ error: "layanan tidak tersedia" }, { status: 503 });
  }
}
