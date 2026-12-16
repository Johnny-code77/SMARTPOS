import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/register", "/forgot-password", "/reset-password", "/check-email", "/offline", "/auth", "/manifest.webmanifest", "/icons"];

/** Refreshes the Supabase session cookie on every request and gates private routes.
 *  Authorization is enforced again in the database (RLS) — this is only a first, cheap check. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return new NextResponse("Server is missing Supabase configuration (see docs/SETUP.md).", { status: 500 });
  const supabase = createServerClient(url, key, { cookies: {
    getAll: () => request.cookies.getAll(),
    setAll: (list) => {
      list.forEach(({ name, value }) => request.cookies.set(name, value));
      response = NextResponse.next({ request });
      list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
    },
  } });
  const { data: { user } } = await supabase.auth.getUser(); // validates the JWT with Supabase Auth
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p + "/"));
  if (!user && !isPublic) {
    const to = request.nextUrl.clone(); to.pathname = "/login"; to.search = ""; return NextResponse.redirect(to);
  }
  if (user && ["/login", "/register"].includes(path)) {
    const to = request.nextUrl.clone(); to.pathname = "/"; to.search = ""; return NextResponse.redirect(to);
  }
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "SAMEORIGIN"); // same-origin only: the app pre-loads its offline checkout in a hidden frame
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico|js|webmanifest)$).*)"] };
