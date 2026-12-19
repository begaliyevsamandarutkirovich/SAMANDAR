import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !publishable) return NextResponse.json({ error: "Kirish sessiyasi topilmadi." }, { status: 401 });
  const db = createClient(url, publishable, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return NextResponse.json({ error: "Sessiya yaroqsiz." }, { status: 401 });
  const { data, error } = await db.rpc("admin_overview");
  if (error) return NextResponse.json({ error: "Admin ruxsati yo‘q yoki boshqaruv ma’lumotlarini olish amalga oshmadi." }, { status: 403 });
  return NextResponse.json({ overview: data });
}
