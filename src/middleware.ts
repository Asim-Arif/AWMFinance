import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth, isLocalAuthBypassed } from "@/auth";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  if (isLocalAuthBypassed()) {
    return NextResponse.next();
  }

  const session = await auth();
  const allowedEmail = (process.env.ALLOWED_EMAIL || "").trim().toLowerCase();
  const userEmail = (session?.user?.email || "").trim().toLowerCase();

  if (!session || !allowedEmail || userEmail !== allowedEmail) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
