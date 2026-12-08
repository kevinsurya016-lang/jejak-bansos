import { NextResponse } from "next/server";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const start = Date.now();
  try {
    await q("SELECT 1");
    return NextResponse.json(
      { status: "ok", db: "up", latency_ms: Date.now() - start, version: "1.2.0" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "degraded", db: "down", latency_ms: Date.now() - start, version: "1.2.0" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
