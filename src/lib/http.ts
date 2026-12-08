/**
 * Ekstraksi IP klien yang tahan terhadap pemalsuan header X-Forwarded-For.
 * - TRUST_PROXY_HOPS = 0 (default): abaikan X-Forwarded-For agar attacker tidak bisa
 *   memutar IP untuk melewati rate-limit; gunakan x-real-ip atau "local".
 * - TRUST_PROXY_HOPS = N (>=1): ambil hop ke-N dari kanan pada X-Forwarded-For
 *   (yang ditambahkan oleh reverse proxy tepercaya seperti Nginx/ALB/Cloudflare).
 */
export function extractClientIp(h: Headers): string {
  const hops = Math.max(0, Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "0", 10) || 0);
  if (hops > 0) {
    const cf = h.get("cf-connecting-ip")?.trim();
    if (cf) return sanitizeIp(cf);
    const xff = h.get("x-forwarded-for");
    if (xff) {
      const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) {
        const idx = Math.max(0, parts.length - hops);
        return sanitizeIp(parts[idx]);
      }
    }
  }
  const realIp = h.get("x-real-ip")?.trim();
  if (realIp) return sanitizeIp(realIp);
  return "local";
}

function sanitizeIp(ip: string): string {
  return ip.replace(/[^0-9a-fA-F:.,]/g, "").slice(0, 64) || "local";
}
