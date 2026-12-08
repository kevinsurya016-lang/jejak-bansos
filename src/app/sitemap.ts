import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "hourly", priority: 1 },
    { url: `${base}/transparansi`, lastModified: now, changeFrequency: "hourly", priority: 0.95 },
    { url: `${base}/lacak`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/privasi`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/syarat`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
  ];
}
