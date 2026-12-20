import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { TelegramClient } from "teleproto";
import { StringSession } from "teleproto/sessions";

export const runtime = "nodejs";
export const maxDuration = 60;

const apiId = Number(process.env.TELEGRAM_API_ID);
const apiHash = process.env.TELEGRAM_API_HASH || "";
const encryptionKey = process.env.TELEGRAM_SESSION_ENCRYPTION_KEY || "";

function seal(value: unknown) {
  if (!/^[a-f0-9]{64}$/i.test(encryptionKey)) throw new Error("Telegram session encryption is not configured.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", new Uint8Array(Buffer.from(encryptionKey, "hex")), new Uint8Array(iv));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return JSON.stringify({ iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") });
}

function open<T>(value: string): T {
  if (!/^[a-f0-9]{64}$/i.test(encryptionKey)) throw new Error("Telegram session encryption is not configured.");
  const payload = JSON.parse(value);
  const decipher = createDecipheriv("aes-256-gcm", new Uint8Array(Buffer.from(encryptionKey, "hex")), new Uint8Array(Buffer.from(payload.iv, "base64")));
  decipher.setAuthTag(new Uint8Array(Buffer.from(payload.tag, "base64")));
  return JSON.parse(Buffer.concat([decipher.update(new Uint8Array(Buffer.from(payload.data, "base64"))), decipher.final()]).toString("utf8")) as T;
}

function createTelegram(session = "") {
  if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash) throw new Error("Telegram API credentials are not configured.");
  return { session: new StringSession(session), client: null as TelegramClient | null };
}

async function getContext(request: NextRequest) {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !publishable) return null;
  const db = createClient(url, publishable, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  return { db, user: data.user };
}

function jsonLine(controller: ReadableStreamDefaultController<Uint8Array>, encoder: TextEncoder, data: unknown) {
  controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
}

export async function POST(request: NextRequest) {
  const context = await getContext(request);
  if (!context) return NextResponse.json({ ok: false, error: "Qayta tizimga kiring." }, { status: 401 });
  const body = await request.json().catch(() => null);
  const action = body?.action;
  const { db, user } = context;

  if (action === "qr_password") {
    const password = typeof body?.password === "string" ? body.password : "";
    if (password.length < 1 || password.length > 512) return NextResponse.json({ ok: false, error: "2FA paroli noto‘g‘ri." }, { status: 400 });
    try {
      const { error } = await db.from("telegram_account_sessions").upsert({ user_id: user.id, qr_password_cipher: seal(password), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw error;
      return NextResponse.json({ ok: true });
    } catch {
      return NextResponse.json({ ok: false, error: "2FA parolini xavfsiz yuborib bo‘lmadi." }, { status: 500 });
    }
  }

  if (action === "status") {
    const { data, error } = await db.from("telegram_account_sessions").select("session_cipher,telegram_username,telegram_user_id").eq("user_id", user.id).maybeSingle();
    if (error || !data?.session_cipher) return NextResponse.json({ ok: true, connected: false });
    let tg: TelegramClient | null = null;
    try {
      const sessionString = open<string>(data.session_cipher);
      const session = new StringSession(sessionString);
      tg = new TelegramClient(session, apiId, apiHash, { connectionRetries: 2 });
      await tg.connect();
      const authorized = await tg.checkAuthorization();
      if (!authorized) return NextResponse.json({ ok: true, connected: false });
      const me: any = await tg.getMe();
      return NextResponse.json({ ok: true, connected: true, username: me.username || me.firstName || data.telegram_username || "", telegramUserId: me.id?.toString?.() || data.telegram_user_id || "" });
    } catch {
      return NextResponse.json({ ok: true, connected: false, error: "Telegram sessiyasini tekshirib bo‘lmadi." });
    } finally {
      if (tg) await tg.disconnect().catch(() => undefined);
    }
  }

  if (action === "disconnect") {
    const { data } = await db.from("telegram_account_sessions").select("session_cipher").eq("user_id", user.id).maybeSingle();
    if (data?.session_cipher) {
      let tg: TelegramClient | null = null;
      try {
        tg = new TelegramClient(new StringSession(open<string>(data.session_cipher)), apiId, apiHash, { connectionRetries: 2 });
        await tg.connect();
        if (await tg.checkAuthorization()) await tg.logOut();
      } catch {
        if (tg) await tg.disconnect().catch(() => undefined);
      }
    }
    const { error } = await db.from("telegram_account_sessions").delete().eq("user_id", user.id);
    if (error) return NextResponse.json({ ok: false, error: "Telegram sessiyasini o‘chirish amalga oshmadi." }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action !== "qr_start") return NextResponse.json({ ok: false, error: "Noma’lum Telegram amali." }, { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        let tg: TelegramClient | null = null;
        try {
          const session = new StringSession("");
          tg = new TelegramClient(session, apiId, apiHash, { connectionRetries: 2 });
          await tg.connect();
          const me: any = await tg.signInUserWithQrCode(
            { apiId, apiHash },
            {
              qrCode: async (code: any) => {
                const token = code.token.toString("base64url");
                jsonLine(controller, encoder, { type: "qr", url: `tg://login?token=${token}` });
              },
              password: async (hint?: string) => {
                jsonLine(controller, encoder, { type: "password_required", hint: hint || "" });
                const started = Date.now();
                while (Date.now() - started < 48000) {
                  const { data } = await db.from("telegram_account_sessions").select("qr_password_cipher").eq("user_id", user.id).maybeSingle();
                  if (data?.qr_password_cipher) {
                    const password = open<string>(data.qr_password_cipher);
                    await db.from("telegram_account_sessions").update({ qr_password_cipher: null, updated_at: new Date().toISOString() }).eq("user_id", user.id);
                    return password;
                  }
                  await new Promise(resolve => setTimeout(resolve, 800));
                }
                throw new Error("2FA paroli kiritish muddati tugadi. QR ulanishni qayta boshlang.");
              },
              onError: async (error: Error) => {
                jsonLine(controller, encoder, { type: "error", error: error.message });
                return true;
              },
            }
          );
          const saved = seal(session.save());
          const { error } = await db.from("telegram_account_sessions").upsert({
            user_id: user.id,
            session_cipher: saved,
            pending_cipher: null,
            qr_password_cipher: null,
            telegram_user_id: me.id?.toString?.() || null,
            telegram_username: me.username || me.firstName || null,
            connected_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }, { onConflict: "user_id" });
          if (error) throw new Error("Telegram sessiyasini xavfsiz saqlash amalga oshmadi.");
          jsonLine(controller, encoder, { type: "connected", username: me.username || me.firstName || "" });
        } catch (error) {
          jsonLine(controller, encoder, { type: "error", error: error instanceof Error ? error.message : "Telegram QR ulanishi amalga oshmadi." });
        } finally {
          if (tg) await tg.disconnect().catch(() => undefined);
          controller.close();
        }
      })();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}
