import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
export async function POST(request: NextRequest) {
  await (await createClient()).auth.signOut();
  const res = NextResponse.redirect(new URL("/login", request.url), 303);
  res.cookies.delete("active_business");
  return res;
}
