import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createCipheriv, randomBytes } from "node:crypto";

export const runtime = "nodejs";
const providers = ["openai", "gemini", "claude", "deepseek"] as const;
type Provider = (typeof providers)[number];

function encrypt(value: string) {
  const secret = process.env.AI_KEYS_ENCRYPTION_KEY;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error("Credential encryption is not configured.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", new Uint8Array(Buffer.from(secret, "hex")), new Uint8Array(iv));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${iv.toString("hex")}.${cipher.getAuthTag().toString("hex")}.${encrypted.toString("hex")}`;
}

function getClient(request: NextRequest) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !key) return null;
  return { token, db: createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } }) };
}

async function verifyProviderKey(provider: Provider, apiKey: string) {
  let url = "";
  let headers: Record<string, string> = {};
  if (provider === "openai") { url = "https://api.openai.com/v1/models"; headers = { Authorization: `Bearer ${apiKey}` }; }
  if (provider === "deepseek") { url = "https://api.deepseek.com/models"; headers = { Authorization: `Bearer ${apiKey}` }; }
  if (provider === "claude") { url = "https://api.anthropic.com/v1/models"; headers = { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }; }
  if (provider === "gemini") { url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`; }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12000), cache: "no-store" });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "API kalit rad etildi. Kalitni tekshiring." : `Provider tekshiruvi muvaffaqiyatsiz (HTTP ${response.status}).`);
}

export async function GET(request: NextRequest) {
  const ctx = getClient(request);
  if (!ctx) return NextResponse.json({ error: "Kirish sessiyasi topilmadi." }, { status: 401 });
  const { data: userData, error: authError } = await ctx.db.auth.getUser(ctx.token);
  if (authError || !userData.user) return NextResponse.json({ error: "Sessiya yaroqsiz." }, { status: 401 });
  const { data, error } = await ctx.db.from("ai_provider_credentials").select("provider,key_hint,updated_at").eq("user_id", userData.user.id);
  if (error) return NextResponse.json({ error: "Saqlangan kalitlarni yuklab bo‘lmadi." }, { status: 500 });
  return NextResponse.json({ credentials: data || [] });
}

export async function POST(request: NextRequest) {
  const ctx = getClient(request);
  if (!ctx) return NextResponse.json({ error: "Kirish sessiyasi topilmadi." }, { status: 401 });
  const { data: userData, error: authError } = await ctx.db.auth.getUser(ctx.token);
  if (authError || !userData.user) return NextResponse.json({ error: "Sessiya yaroqsiz." }, { status: 401 });
  const body = await request.json().catch(() => null);
  const provider = body?.provider as Provider;
  const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
  if (!providers.includes(provider) || apiKey.length < 12 || apiKey.length > 4096) return NextResponse.json({ error: "Provider yoki API kalit formati noto‘g‘ri." }, { status: 400 });
  try {
    await verifyProviderKey(provider, apiKey);
    const encrypted_api_key = encrypt(apiKey);
    const key_hint = `••••••••${apiKey.slice(-4)}`;
    const { error } = await ctx.db.from("ai_provider_credentials").upsert(
      { user_id: userData.user.id, provider, encrypted_api_key, key_hint, updated_at: new Date().toISOString() },
      { onConflict: "user_id,provider" }
    );
    if (error) throw new Error("Kalitni xavfsiz saqlash muvaffaqiyatsiz.");
    return NextResponse.json({ success: true, provider, key_hint });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kalitni tekshirishda xatolik.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const ctx = getClient(request);
  if (!ctx) return NextResponse.json({ error: "Kirish sessiyasi topilmadi." }, { status: 401 });
  const { data: userData, error: authError } = await ctx.db.auth.getUser(ctx.token);
  if (authError || !userData.user) return NextResponse.json({ error: "Sessiya yaroqsiz." }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!providers.includes(body?.provider)) return NextResponse.json({ error: "Provider noto‘g‘ri." }, { status: 400 });
  const { error } = await ctx.db.from("ai_provider_credentials").delete().eq("user_id", userData.user.id).eq("provider", body.provider);
  if (error) return NextResponse.json({ error: "Kalitni o‘chirish amalga oshmadi." }, { status: 500 });
  return NextResponse.json({ success: true });
}
