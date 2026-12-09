import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// CSP: Next.js menyuntikkan skrip inline sehingga 'unsafe-inline' dibutuhkan tanpa nonce.
// Hardening lanjutan (nonce via proxy.ts) tercatat di GO_LIVE_CHECKLIST.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  ...(process.env.NEXT_STANDALONE === "true" ? { output: "standalone" as const } : {}),
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const h = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    ];
    if (isProd) {
      h.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
      h.push({ key: "Content-Security-Policy", value: csp });
    }
    return [{ source: "/(.*)", headers: h }];
  },
};

export default nextConfig;
