import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const checks = {
    supabase: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    aiCredentialEncryption: /^[a-f0-9]{64}$/i.test(process.env.AI_KEYS_ENCRYPTION_KEY || ""),
    telegramApi: Number.isInteger(Number(process.env.TELEGRAM_API_ID)) && Number(process.env.TELEGRAM_API_ID) > 0 && Boolean(process.env.TELEGRAM_API_HASH),
    telegramSessionEncryption: /^[a-f0-9]{64}$/i.test(process.env.TELEGRAM_SESSION_ENCRYPTION_KEY || ""),
    scheduledWorker: (process.env.WORKER_SECRET || "").length >= 64,
  };
  const ready = Object.values(checks).every(Boolean);
  return NextResponse.json({ status: ready ? "ready" : "configuration_required", checks }, { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
