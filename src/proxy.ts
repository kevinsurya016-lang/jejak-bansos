import { NextResponse, type NextRequest } from "next/server";

// Gerbang kasar: halaman area berperan wajib punya cookie sesi. Validasi sesi & peran
// yang sebenarnya dilakukan ulang di setiap halaman/aksi (requireRole).
export function proxy(req: NextRequest) {
  if (!req.cookies.get("jb_session")?.value) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", req.nextUrl.pathname);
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
    "/keamanan/:path*",
    "/pengajuan/:path*",
  ],
};
