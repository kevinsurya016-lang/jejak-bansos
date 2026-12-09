import { NextResponse, type NextRequest } from "next/server";

// Gerbang kasar: halaman area berperan wajib punya cookie sesi. Validasi sesi & peran
// yang sebenarnya dilakukan ulang di setiap halaman/aksi (requireRole).
export function proxy(req: NextRequest) {
  if (!req.cookies.get("jb_session")?.value) {
    const p = req.nextUrl.pathname;
    const target = p.startsWith("/admin")
      ? "/admin-login"
      : p.startsWith("/masyarakat")
        ? "/warga"
        : "/pejabat";
    const url = new URL(target, req.url);
    url.searchParams.set("next", p);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/masyarakat/:path*",
    "/kecamatan/:path*",
    "/kemensos/:path*",
    "/komdigi/:path*",
    "/admin/:path*",
    "/pengawas/:path*",
    "/pengajuan/:path*",
  ],
};
