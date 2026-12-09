import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/transparansi", "/lacak", "/privasi", "/syarat"],
        disallow: ["/masyarakat", "/kecamatan", "/kemensos", "/komdigi", "/admin", "/pengawas", "/pengajuan", "/api", "/login", "/warga", "/pejabat", "/admin-login"],
      },
    ],
  };
}
