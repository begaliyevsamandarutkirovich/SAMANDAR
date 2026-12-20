import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createDecipheriv } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 60;
type Provider = "openai" | "gemini" | "claude" | "deepseek";

function decrypt(value: string) {
  const secret = process.env.AI_KEYS_ENCRYPTION_KEY;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error("Server encryption key is not configured.");
  const [version, iv, tag, cipherText] = value.split(".");
  if (version !== "v1" || !iv || !tag || !cipherText) throw new Error("Saved credential format is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", new Uint8Array(Buffer.from(secret, "hex")), new Uint8Array(Buffer.from(iv, "hex")));
  decipher.setAuthTag(new Uint8Array(Buffer.from(tag, "hex")));
  return Buffer.concat([decipher.update(new Uint8Array(Buffer.from(cipherText, "hex"))), decipher.final()]).toString("utf8");
}

function parseJson(text: string) {
  const cleaned = text.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI javobi JSON formatida emas.");
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function requestJson(url: string, headers: Record<string,string>) {
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Provider model ro‘yxatini olishda HTTP ${response.status} xatosi.`);
  return response.json();
}

function chooseModel(provider: Provider, ids: string[]) {
  const usable = ids.filter(id => !/(embedding|whisper|tts|audio|realtime|moderation|image|vision-preview)/i.test(id));
  const priorities: Record<Provider,string[]> = {
    openai: ["gpt-4.1-mini","gpt-4o-mini","gpt-4.1","gpt-4o"],
    deepseek: ["deepseek-chat","deepseek-reasoner"],
    claude: ["claude-sonnet","claude-haiku","claude-opus"],
    gemini: ["gemini-2.5-flash","gemini-2.0-flash","gemini-2.5-pro","gemini-2.0-pro"]
  };
  for (const preferred of priorities[provider]) {
    const match = usable.find(id => id.toLowerCase().includes(preferred));
    if (match) return match;
  }
  return usable[0] || ids[0] || "";
}

const systemPrompt = `You are an automation workflow analyst. Convert the user's natural-language request into a safe, structured plan. Return JSON only with this exact shape: {"summary":string,"trigger":{"type":"manual|schedule|telegram_message|webhook","description":string},"steps":[{"platform":"telegram|unknown","action":string,"parameters":{"first_name_template":string,"last_name_template":string},"description":string,"status":"supported|unsupported","reason":string}],"unsupported":[string],"requires_persistent_worker":boolean}. The currently executable Telegram actions are: (1) "telegram.profile.update_name": changes the signed-in user's own first/last name using first_name_template and optional last_name_template; (2) "telegram.message.send": sends a user-requested outbound message to one explicit public Telegram @username using chat_username (including the leading @) and message_template. Both actions support placeholders {time}, {date}, {datetime}, and {weekday}. Mark either action supported only when all required parameters are present and valid. For message.send, only allow one explicit @username target (5–32 letters, digits or underscores); never infer a recipient, never send to phone numbers, groups, channels, or broad recipient lists. Never create unsolicited bulk messages. Scheduled actions run no more often than hourly. All other actions (including avatar generation, auto-replies, group/channel administration, Instagram, YouTube, etc.) must be unsupported with an accurate explanation. Flag Telegram rate limits, permissions and security-sensitive operations. Do not invent platform capabilities. Keep steps concrete and concise.`;

async function runModel(provider: Provider, key: string, instruction: string) {
  let model = "";
  if (provider === "openai" || provider === "deepseek") {
    const base = provider === "openai" ? "https://api.openai.com/v1" : "https://api.deepseek.com";
    const listed = await requestJson(`${base}/models`, { Authorization: `Bearer ${key}` });
    model = chooseModel(provider, (listed.data || []).map((x: any) => String(x.id)));
    const response = await fetch(`${base}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, temperature: 0.2, response_format: { type: "json_object" }, messages: [{ role: "system", content: systemPrompt }, { role: "user", content: instruction }] }), signal: AbortSignal.timeout(45000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `AI provider HTTP ${response.status}`);
    return { model, plan: parseJson(data.choices?.[0]?.message?.content || "") };
  }
  if (provider === "claude") {
    const listed = await requestJson("https://api.anthropic.com/v1/models?limit=100", { "x-api-key": key, "anthropic-version": "2023-06-01" });
    model = chooseModel(provider, (listed.data || []).map((x: any) => String(x.id)));
    const response = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" }, body: JSON.stringify({ model, max_tokens: 1800, temperature: 0.2, system: systemPrompt, messages: [{ role: "user", content: instruction }] }), signal: AbortSignal.timeout(45000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `Anthropic HTTP ${response.status}`);
    return { model, plan: parseJson((data.content || []).map((x: any) => x.text || "").join("\n")) };
  }
  const listed = await requestJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, {});
  const models = (listed.models || []).filter((x: any) => (x.supportedGenerationMethods || []).includes("generateContent")).map((x: any) => String(x.name).replace(/^models\//, ""));
  model = chooseModel(provider, models);
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt }] }, contents: [{ role: "user", parts: [{ text: instruction }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }), signal: AbortSignal.timeout(45000) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Gemini HTTP ${response.status}`);
  return { model, plan: parseJson((data.candidates?.[0]?.content?.parts || []).map((x: any) => x.text || "").join("\n")) };
}

export async function POST(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !publishable) return NextResponse.json({ error: "Kirish sessiyasi topilmadi." }, { status: 401 });
  const db = createClient(url, publishable, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return NextResponse.json({ error: "Sessiya yaroqsiz." }, { status: 401 });
  const body = await request.json().catch(() => null);
  const provider = body?.provider as Provider;
  const instruction = typeof body?.instruction === "string" ? body.instruction.trim() : "";
  if (!["openai","gemini","claude","deepseek"].includes(provider) || instruction.length < 5 || instruction.length > 8000) return NextResponse.json({ error: "Provider yoki ko‘rsatma formati noto‘g‘ri." }, { status: 400 });
  const { data: credential, error } = await db.from("ai_provider_credentials").select("encrypted_api_key").eq("user_id", auth.user.id).eq("provider", provider).maybeSingle();
  if (error || !credential?.encrypted_api_key) return NextResponse.json({ error: "Tanlangan AI provayder uchun API kalit ulanmagan." }, { status: 404 });
  try {
    const key = decrypt(credential.encrypted_api_key);
    const result = await runModel(provider, key, instruction);
    return NextResponse.json({ success: true, provider, model: result.model, plan: result.plan });
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI tahlili amalga oshmadi.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
