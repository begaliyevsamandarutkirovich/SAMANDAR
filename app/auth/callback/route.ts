import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.nextUrl.searchParams.get("access_token");
  const refresh = request.nextUrl.searchParams.get("refresh_token");
  if (!url || !key || !token || !refresh) return NextResponse.redirect(new URL("/?auth=error", request.url));
  const supabase = createClient(url, key);
  const { error } = await supabase.auth.setSession({ access_token: token, refresh_token: refresh });
  return NextResponse.redirect(new URL(error ? "/?auth=error" : "/?auth=success", request.url));
}
