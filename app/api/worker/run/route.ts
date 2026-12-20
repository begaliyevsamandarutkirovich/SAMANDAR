import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createDecipheriv, timingSafeEqual } from "node:crypto";
import { TelegramClient } from "teleproto";
import { StringSession } from "teleproto/sessions";

export const runtime = "nodejs";
export const maxDuration = 60;

type Step = { platform?: string; action?: string; parameters?: Record<string, unknown>; status?: string; reason?: string; description?: string };
type Job = { workflow_id: string; user_id: string; name: string; description: string; nodes: any; telegram_session_cipher: string | null; schedule_interval_seconds: number | null };

const apiId = Number(process.env.TELEGRAM_API_ID);
const apiHash = process.env.TELEGRAM_API_HASH || "";
const sessionKey = process.env.TELEGRAM_SESSION_ENCRYPTION_KEY || "";

function authorized(request: NextRequest) {
  const expected = process.env.WORKER_SECRET || "";
  const supplied = request.headers.get("x-worker-secret") || "";
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

function decryptSession(value: string) {
  if (!/^[a-f0-9]{64}$/i.test(sessionKey)) throw new Error("Telegram session encryption key is not configured.");
  const payload = JSON.parse(value);
  const decipher = createDecipheriv("aes-256-gcm", new Uint8Array(Buffer.from(sessionKey, "hex")), new Uint8Array(Buffer.from(payload.iv, "base64")));
  decipher.setAuthTag(new Uint8Array(Buffer.from(payload.tag, "base64")));
  return JSON.parse(Buffer.concat([decipher.update(new Uint8Array(Buffer.from(payload.data, "base64"))), decipher.final()]).toString("utf8")) as string;
}

function renderTemplate(template: string, now: Date) {
  const date = new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
  const time = new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  const datetime = new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  const weekday = new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", weekday: "long" }).format(now);
  return template.replaceAll("{time}", time).replaceAll("{date}", date).replaceAll("{datetime}", datetime).replaceAll("{weekday}", weekday).trim();
}

async function finish(db: any, secret: string, job: Job, status: "success" | "error" | "unsupported", summary: string, details: Record<string, unknown>) {
  const { error } = await db.rpc("finish_automation_workflow", {
    p_secret: secret,
    p_workflow_id: job.workflow_id,
    p_user_id: job.user_id,
    p_status: status,
    p_summary: summary,
    p_details: details,
  });
  if (error) throw new Error("Execution log could not be saved.");
}

async function executeJob(db: any, secret: string, job: Job) {
  const plan = job.nodes && typeof job.nodes === "object" ? job.nodes : {};
  const steps: Step[] = Array.isArray(plan.steps) ? plan.steps : [];
  const isSupported = (step: Step) =>
    step.platform === "telegram" &&
    (step.action === "telegram.profile.update_name" || step.action === "telegram.message.send");
  const supported = steps.filter(isSupported);
  const unsupported = steps.filter(step => !isSupported(step));
  if (supported.length === 0) {
    await finish(db, secret, job, "unsupported", "Ushbu ish oqimida worker bajara oladigan Telegram amali yo‘q.", { unsupported: unsupported.map(x => x.action || x.description || "unknown") });
    return "unsupported";
  }
  if ((job.schedule_interval_seconds || 0) < 3600) {
    await finish(db, secret, job, "unsupported", "Telegram amallari kamida 1 soat oralig‘ida bajarilishi kerak.", { minimum_interval_seconds: 3600 });
    return "unsupported";
  }
  if (!job.telegram_session_cipher) {
    await finish(db, secret, job, "error", "Telegram akkaunti ulanmagan.", {});
    return "error";
  }
  if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash) {
    await finish(db, secret, job, "error", "Telegram API sozlamalari topilmadi.", {});
    return "error";
  }

  let client: TelegramClient | null = null;
  try {
    const session = new StringSession(decryptSession(job.telegram_session_cipher));
    client = new TelegramClient(session, apiId, apiHash, { connectionRetries: 2 });
    await client.connect();
    if (!(await client.checkAuthorization())) throw new Error("Telegram sessiyasi endi avtorizatsiyadan o‘tmagan.");
    const me = await client.getMe();
    const executed: Array<Record<string, unknown>> = [];
    let currentFirstName = me.firstName || "";
    let currentLastName = me.lastName || "";
    for (const step of supported) {
      const now = new Date();
      if (step.action === "telegram.profile.update_name") {
        const first = step.parameters?.first_name_template;
        const last = step.parameters?.last_name_template;
        if (!(typeof first === "string" && first.trim()) && !(typeof last === "string" && last.trim())) {
          throw new Error("AI rejasida Telegram profil nomi uchun shablon topilmadi.");
        }
        const firstName = typeof first === "string" && first.trim() ? renderTemplate(first, now) : currentFirstName;
        const lastName = typeof last === "string" && last.trim() ? renderTemplate(last, now) : currentLastName;
        if (!firstName || firstName.length > 64 || lastName.length > 64) {
          throw new Error("Telegram ism maydoni 1–64 belgi oralig‘ida bo‘lishi kerak.");
        }
        await client.updateProfile({ firstName, lastName: lastName || undefined });
        currentFirstName = firstName;
        currentLastName = lastName;
        executed.push({ action: step.action, first_name: firstName, last_name: lastName });
        continue;
      }
      if (step.action === "telegram.message.send") {
        const rawTarget = step.parameters?.chat_username;
        const rawMessage = step.parameters?.message_template;
        if (typeof rawTarget !== "string" || !/^@[A-Za-z0-9_]{5,32}$/.test(rawTarget.trim())) {
          throw new Error("Xabar yuborish uchun aniq @username (5–32 belgi) ko‘rsatilishi kerak.");
        }
        if (typeof rawMessage !== "string" || !rawMessage.trim()) {
          throw new Error("Telegram xabari uchun message_template bo‘sh bo‘lmasligi kerak.");
        }
        const message = renderTemplate(rawMessage, now);
        if (message.length > 4096) throw new Error("Telegram xabari 4096 belgidan oshmasligi kerak.");
        await client.sendMessage(rawTarget.trim(), { message });
        executed.push({ action: step.action, chat_username: rawTarget.trim(), message_length: message.length });
      }
    }
    const summary = unsupported.length
      ? "Qo‘llab-quvvatlanadigan Telegram amallari bajarildi, ammo rejaning ayrim qadamlari bajarilmadi."
      : executed.some(item => item.action === "telegram.profile.update_name")
        ? "Telegram profil nomi muvaffaqiyatli yangilandi."
        : `Telegram xabari ${executed.length} ta manzilga yuborildi.`;
    const finalStatus = unsupported.length ? "unsupported" : "success";
    await finish(db, secret, job, finalStatus, summary, { executed, model: plan.model || null, unsupported: unsupported.map(x => x.action || x.description || "unknown") });
    return finalStatus;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Telegram amali bajarilmadi.";
    await finish(db, secret, job, "error", message, { actions: supported.map(step => step.action || "unknown") });
    return "error";
  } finally {
    if (client) await client.disconnect().catch(() => undefined);
  }
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.WORKER_SECRET || "";
  if (!url || !key || !secret) return NextResponse.json({ error: "Worker configuration is incomplete." }, { status: 503 });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await (db as any).rpc("claim_due_automation_workflows", { p_secret: secret });
  if (error) return NextResponse.json({ error: "Could not claim scheduled workflows." }, { status: 500 });
  const jobs = (data || []) as Job[];
  const counts = { claimed: jobs.length, success: 0, error: 0, unsupported: 0 };
  for (const job of jobs) {
    const result = await executeJob(db, secret, job);
    counts[result as "success" | "error" | "unsupported"] += 1;
  }
  return NextResponse.json({ ok: true, ...counts });
}

