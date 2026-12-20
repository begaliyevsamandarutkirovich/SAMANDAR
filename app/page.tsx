"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { QRCodeSVG } from "qrcode.react";
import { supabase } from "../lib/supabase";

type Provider = "openai" | "gemini" | "claude" | "deepseek";
type Credential = { provider: Provider; key_hint: string; updated_at: string };
type Workflow = { id: string; name: string; description: string; trigger_type: string; enabled: boolean; created_at: string; schedule_interval_seconds?: number | null; next_run_at?: string | null; last_status?: string | null; last_error?: string | null };
type Plan = { summary: string; trigger: { type: string; description: string }; steps: { platform: string; action: string; parameters?: { first_name_template?: string; last_name_template?: string; chat_username?: string; message_template?: string }; description: string; status: string; reason: string }[]; unsupported: string[]; requires_persistent_worker: boolean };
const providers: { id: Provider; name: string; hint: string }[] = [
  { id: "openai", name: "OpenAI", hint: "platform.openai.com/api-keys" },
  { id: "gemini", name: "Google Gemini", hint: "aistudio.google.com/app/apikey" },
  { id: "claude", name: "Anthropic Claude", hint: "console.anthropic.com/settings/keys" },
  { id: "deepseek", name: "DeepSeek", hint: "platform.deepseek.com/api_keys" },
];

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<Provider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [workflowName, setWorkflowName] = useState("");
  const [instruction, setInstruction] = useState("");
  const [scheduleMinutes, setScheduleMinutes] = useState("0");
  const [planProvider, setPlanProvider] = useState<Provider>("openai");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [tgConnected, setTgConnected] = useState(false);
  const [tgUsername, setTgUsername] = useState("");
  const [tgQr, setTgQr] = useState("");
  const [tgNeedsPassword, setTgNeedsPassword] = useState(false);
  const [tgPassword, setTgPassword] = useState("");
  const [tgBusy, setTgBusy] = useState(false);
  const [adminOverview, setAdminOverview] = useState<any>(null);

  const loadWorkspace = useCallback(async (current: Session) => {
    const response = await fetch("/api/credentials", { headers: { Authorization: `Bearer ${current.access_token}` } });
    const payload = await response.json();
    if (response.ok) { const saved = payload.credentials || []; setCredentials(saved); if (saved.length) setPlanProvider(saved[0].provider); }
    const { data } = await supabase!.from("automation_workflows").select("id,name,description,trigger_type,enabled,created_at,schedule_interval_seconds,next_run_at,last_status,last_error").eq("user_id", current.user.id).order("created_at", { ascending: false });
    setWorkflows((data || []) as Workflow[]);
    const adminResponse = await fetch("/api/admin/overview", { headers: { Authorization: `Bearer ${current.access_token}` } });
    if (adminResponse.ok) { const adminData = await adminResponse.json(); setAdminOverview(adminData.overview); } else setAdminOverview(null);
  }, []);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) void loadWorkspace(data.session);
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) void loadWorkspace(next);
      else { setCredentials([]); setWorkflows([]); }
    });
    return () => listener.subscription.unsubscribe();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!session) return;
    fetch("/api/telegram", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: "status" }) })
      .then(r => r.json()).then(data => { setTgConnected(!!data.connected); setTgUsername(data.username || ""); }).catch(() => undefined);
  }, [session?.access_token]);

  async function startTelegramQr() {
    if (!session) return;
    setTgBusy(true); setTgQr(""); setTgNeedsPassword(false); setTgPassword(""); setMessage("");
    try {
      const response = await fetch("/api/telegram", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: "qr_start" }) });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Telegram QR ulanishi boshlanmadi."); }
      if (!response.body) throw new Error("QR oqimi topilmadi.");
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(String.fromCharCode(10)); buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "qr") setTgQr(event.url);
          if (event.type === "password_required") setTgNeedsPassword(true);
          if (event.type === "connected") { setTgConnected(true); setTgUsername(event.username || ""); setTgQr(""); setTgNeedsPassword(false); setMessage("Telegram akkauntingiz MTProto orqali ulandi."); }
          if (event.type === "error") setMessage(event.error || "Telegram ulanishida xatolik.");
        }
      }
      if (buffer.trim()) { const event = JSON.parse(buffer); if (event.type === "error") setMessage(event.error || "Telegram ulanishida xatolik."); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Telegram ulanishi amalga oshmadi."); }
    finally { setTgBusy(false); }
  }

  async function submitTelegramPassword(event: FormEvent) {
    event.preventDefault();
    if (!session || !tgPassword) return;
    setTgBusy(true);
    const response = await fetch("/api/telegram", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: "qr_password", password: tgPassword }) });
    const data = await response.json(); setTgBusy(false);
    if (!response.ok || !data.ok) setMessage(data.error || "2FA parolini yuborib bo‘lmadi.");
    else { setTgPassword(""); setMessage("2FA paroli tekshirilmoqda…"); }
  }

  async function disconnectTelegram() {
    if (!session) return;
    setTgBusy(true);
    const response = await fetch("/api/telegram", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: "disconnect" }) });
    const data = await response.json(); setTgBusy(false);
    if (!response.ok || !data.ok) setMessage(data.error || "Telegram uzilmadi.");
    else { setTgConnected(false); setTgUsername(""); setTgQr(""); setMessage("Telegram akkaunti uzildi."); }
  }

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setMessage("");
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email, password })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (result.error) setMessage(result.error.message);
    else if (mode === "signup" && !result.data.session) setMessage("Ro‘yxatdan o‘tish so‘rovi yuborildi. Emailingizni tasdiqlang, so‘ng tizimga kiring.");
    else setMessage("Kirish muvaffaqiyatli.");
  }

  async function saveCredential(event: FormEvent) {
    event.preventDefault();
    if (!session || !apiKey.trim()) return;
    setBusy(true); setMessage("");
    const response = await fetch("/api/credentials", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ provider: selectedProvider, apiKey }) });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) setMessage(result.error || "API kalitni saqlash amalga oshmadi.");
    else { setApiKey(""); setMessage(`${providers.find(p => p.id === selectedProvider)?.name} kaliti tekshirildi va shifrlangan holda saqlandi.`); await loadWorkspace(session); }
  }

  async function removeCredential(provider: Provider) {
    if (!session) return;
    setBusy(true);
    const response = await fetch("/api/credentials", { method: "DELETE", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ provider }) });
    const result = await response.json(); setBusy(false);
    setMessage(response.ok ? "API kalit o‘chirildi." : result.error || "O‘chirish amalga oshmadi.");
    await loadWorkspace(session);
  }

  async function analyzeWorkflow() {
    if (!session || !instruction.trim()) return;
    if (!credentials.some(c => c.provider === planProvider)) { setMessage("Avval tanlangan AI provayder API kalitini ulang."); return; }
    setBusy(true); setMessage(""); setPlan(null);
    const response = await fetch("/api/ai/plan", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ provider: planProvider, instruction }) });
    const result = await response.json(); setBusy(false);
    if (!response.ok) setMessage(result.error || "AI tahlili amalga oshmadi.");
    else { setPlan(result.plan); setMessage(`AI ko‘rsatmani ${result.model} modeli bilan tahlil qildi. Reja hali bajarilmaydi.`); }
  }

  async function saveWorkflow(event: FormEvent) {
    event.preventDefault();
    if (!session || !supabase || !workflowName.trim() || !instruction.trim()) return;
    setBusy(true); setMessage("");
    const intervalSeconds = Number(scheduleMinutes) * 60;
    const canRun = intervalSeconds >= 3600 && !!plan?.steps?.some(step => {
      if (step.platform !== "telegram" || step.status !== "supported") return false;
      if (step.action === "telegram.profile.update_name") {
        return !!(step.parameters?.first_name_template?.trim() || step.parameters?.last_name_template?.trim());
      }
      if (step.action === "telegram.message.send") {
        return /^@[A-Za-z0-9_]{5,32}$/.test(step.parameters?.chat_username?.trim() || "") && !!step.parameters?.message_template?.trim();
      }
      return false;
    });
    const { error } = await supabase.from("automation_workflows").insert({
      user_id: session.user.id,
      name: workflowName.trim(),
      description: plan?.summary || instruction.trim(),
      trigger_type: intervalSeconds > 0 ? "schedule" : "manual",
      schedule_interval_seconds: intervalSeconds > 0 ? intervalSeconds : null,
      next_run_at: canRun ? new Date(Date.now() + intervalSeconds * 1000).toISOString() : null,
      nodes: plan ? { ...plan, provider: planProvider } : { instruction: instruction.trim(), provider: planProvider, steps: [] },
      enabled: canRun,
    });
    setBusy(false);
    if (error) setMessage(error.message);
    else {
      const savedMessage = canRun
        ? "Ish oqimi saqlandi va jadvalga qo‘yildi. Birinchi ishga tushish belgilangan intervaldan keyin."
        : intervalSeconds > 0
          ? "Ish oqimi saqlandi, ammo unda hozircha avtomatik bajariladigan qo‘llab-quvvatlangan Telegram amali yo‘q."
          : "Ish oqimi qo‘lda bajarish uchun saqlandi; avtomatik jadval yoqilmagan.";
      setWorkflowName(""); setInstruction(""); setPlan(null); setScheduleMinutes("0"); setMessage(savedMessage); await loadWorkspace(session);
    }
  }

  if (loading) return <main className="loading">SAMANDAR’S AI EMPIRE <span>Yuklanmoqda…</span></main>;
  if (!session) return (
    <main className="auth-shell">
      <div className="auth-brand"><a className="brand" href="/">SA<span>✦</span>ME</a><span className="top-label">AI AUTOMATION WORKSPACE</span></div>
      <section className="auth-card">
        <p className="eyebrow">SAMANDAR’S AI EMPIRE</p>
        <h1>{mode === "signup" ? "O‘z AI markazingizni yarating." : "Xush kelibsiz."}</h1>
        <p className="muted">Platformalararo avtomatlashtirish uchun shaxsiy ish maydoni.</p>
        {!supabase && <p className="notice">Supabase ulanish sozlamalari topilmadi.</p>}
        <form onSubmit={authenticate} className="stack">
          <label>Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></label>
          <label>Parol<input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required value={password} onChange={e => setPassword(e.target.value)} placeholder="Kamida 8 belgi"/></label>
          <button className="primary full" disabled={busy || !supabase}>{busy ? "Kuting…" : mode === "signup" ? "Hisob yaratish" : "Kirish"}</button>
        </form>
        <p className="switch">{mode === "signup" ? "Hisobingiz bormi?" : "Yangi foydalanuvchimisiz?"} <button className="text-button" onClick={() => {setMode(mode === "signup" ? "login" : "signup"); setMessage("");}}>{mode === "signup" ? "Kirish" : "Ro‘yxatdan o‘tish"}</button></p>
        {message && <p className="notice">{message}</p>}
      </section>
      <footer><span>SAMANDAR’S AI EMPIRE</span><span>Private workspace · Encrypted credentials</span></footer>
    </main>
  );

  return (
    <main className="workspace">
      <header className="topbar"><a className="brand" href="/">SA<span>✦</span>ME</a><div className="account"><span>{session.user.email}</span><button className="ghost" onClick={() => supabase?.auth.signOut()}>Chiqish</button></div></header>
      <section className="welcome"><p className="eyebrow">BOSHQARUV MARKAZI</p><h1>AI ish maydoni<span>.</span></h1><p className="muted">AI provayderlaringizni ulang va avtomatlashtirish qoidalarini yarating.</p></section>
      {message && <div className="notice global-notice">{message}</div>}
      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">01 / AI PROVIDERLAR</p><h2>API kalitlari</h2></div><span className="counter">{credentials.length} / 4 ULANGAN</span></div>
        <div className="provider-grid">{providers.map(p => { const saved = credentials.find(c => c.provider === p.id); return <article className="provider" key={p.id}><div className="provider-head"><h3>{p.name}</h3><span className={saved ? "connected" : "disconnected"}>{saved ? "Ulangan" : "Ulanmagan"}</span></div><p>{saved ? saved.key_hint : p.hint}</p>{saved && <button className="remove" disabled={busy} onClick={() => void removeCredential(p.id)}>Kalitni o‘chirish</button>}</article>; })}</div>
        <form className="key-form" onSubmit={saveCredential}><label>Provayder<select value={selectedProvider} onChange={e => setSelectedProvider(e.target.value as Provider)}>{providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="key-input">API kalit<input type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="API kalitni kiriting" required/></label><button className="primary" disabled={busy || !apiKey.trim()}>{busy ? "Tekshirilmoqda…" : "Tekshirish va saqlash"}</button></form>
        <p className="fine">Kalit serverda tekshiriladi va AES-256-GCM bilan shifrlanadi. To‘liq kalit qayta ko‘rsatilmaydi; admin panel ham uni o‘qiy olmaydi.</p>
      </section>
      <section className="panel telegram-panel">
        <div className="panel-head"><div><p className="eyebrow">02 / TELEGRAM MTProto</p><h2>Shaxsiy akkaunt</h2></div><span className={tgConnected ? "connected" : "disconnected"}>{tgConnected ? "Ulangan" : "Ulanmagan"}</span></div>
        {tgConnected ? <div className="telegram-connected"><div><b>{tgUsername ? "@" + tgUsername : "Telegram akkaunti ulangan"}</b><p className="fine">Sessiya shifrlangan holda Supabase’da saqlanadi. Bot token talab qilinmaydi.</p></div><button className="remove" disabled={tgBusy} onClick={() => void disconnectTelegram()}>Telegramdan uzish</button></div> :
          <div className="telegram-connect"><div><p>Telegram mobil ilovasida <b>Settings → Devices → Link Desktop Device</b> bo‘limini ochib QR kodni skanerlang.</p><button type="button" className="secondary" disabled={tgBusy} onClick={() => void startTelegramQr()}>{tgBusy ? "Ulanish jarayoni…" : tgQr ? "QR kodni yangilash" : "QR orqali Telegramni ulash"}</button></div>
          {tgQr && <div className="qr-wrap"><QRCodeSVG value={tgQr} size={180} bgColor="#ffffff" fgColor="#07111f" level="M"/><small>Telegram ichida skanerlang</small></div>}</div>}
        {tgNeedsPassword && <form className="twofa-form" onSubmit={submitTelegramPassword}><label>Telegram ikki bosqichli himoya paroli<input type="password" autoComplete="off" value={tgPassword} onChange={e => setTgPassword(e.target.value)} required/></label><button className="primary" disabled={tgBusy || !tgPassword}>Parolni tasdiqlash</button></form>}
        <p className="fine">Faqat shaxsiy akkauntingiz uchun ruxsatli MTProto ulanishi. Sessiya kaliti serverda shifrlanadi; ulanish fon workeriga ulanmaguncha avtomatlashtirish ishlamaydi.</p>
      </section>
      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">03 / AVTOMATLASHTIRISH</p><h2>Yangi ish oqimi</h2></div><span className="counter">{workflows.length} TA SAQLANGAN</span></div>
        <form className="workflow-form" onSubmit={saveWorkflow}><label>Ish oqimi nomi<input value={workflowName} onChange={e => setWorkflowName(e.target.value)} placeholder="Masalan: Telegram xabarlariga javob" required maxLength={100}/></label><label>AI uchun shart va ko‘rsatma<textarea value={instruction} onChange={e => {setInstruction(e.target.value); setPlan(null);}} placeholder="Qachon ishga tushishi va nima qilishi kerakligini yozing…" rows={4} required/></label><div className="plan-actions"><label>Takrorlanish<select value={scheduleMinutes} onChange={e => setScheduleMinutes(e.target.value)}><option value="0">Qo‘lda · jadval yo‘q</option><option value="60">Har soatda</option><option value="360">Har 6 soatda</option><option value="1440">Har kuni</option></select></label><label>AI provayder<select value={planProvider} onChange={e => setPlanProvider(e.target.value as Provider)}>{providers.map(p => <option key={p.id} value={p.id} disabled={!credentials.some(c => c.provider === p.id)}>{p.name}{credentials.some(c => c.provider === p.id) ? "" : " · kalit ulanmagan"}</option>)}</select></label><button type="button" className="secondary" disabled={busy || !instruction.trim()} onClick={() => void analyzeWorkflow()}>{busy ? "Tahlil qilinmoqda…" : "AI bilan tahlil qilish"}</button><button className="primary" disabled={busy || !workflowName.trim() || !instruction.trim()}>Ish oqimini saqlash</button></div></form>
        {plan && <div className="plan-result"><div className="plan-title"><b>AI tahlil natijasi</b><span className="pill">Tahlil qilingan · saqlanmagan</span></div><p>{plan.summary}</p><p className="fine">Trigger: {plan.trigger?.type} — {plan.trigger?.description}</p>{plan.steps?.map((step,i) => <div className="plan-step" key={i}><b>{i+1}. {step.platform} / {step.action}</b><span>{step.description}</span><small>{step.status}: {step.reason}</small></div>)}{plan.unsupported?.length > 0 && <div className="unsupported"><b>Qo‘llab-quvvatlanmaydigan qismlar</b>{plan.unsupported.map((item,i)=><p key={i}>{item}</p>)}</div>}<p className="fine">{plan.steps?.some(step => step.platform === "telegram" && step.status === "supported" && ["telegram.profile.update_name", "telegram.message.send"].includes(step.action)) ? "Qo‘llab-quvvatlanadigan Telegram amallari rejalashtirilgan worker orqali kamida soatiga bir marta bajariladi." : "Bu reja hozircha avtomatik bajarilmaydi; qo‘llab-quvvatlanmagan amallar alohida ko‘rsatilgan."}</p></div>}
        <div className="workflow-list">{workflows.length === 0 ? <p className="empty">Hozircha ish oqimlari yo‘q.</p> : workflows.map(w => <article className="workflow-row" key={w.id}><div><h3>{w.name}</h3><p>{w.description}</p>{w.next_run_at && <small className="workflow-meta">Keyingi ishga tushish: {new Date(w.next_run_at).toLocaleString("uz-UZ")}</small>}{w.last_error && <small className="workflow-error">{w.last_error}</small>}</div><span className="pill">{w.enabled ? `Faol · har ${Math.round((w.schedule_interval_seconds || 3600) / 60)} daqiqa` : `Saqlangan · ${w.last_status || "o‘chiq"}`}</span></article>)}</div>
      </section>
      {adminOverview && <section className="panel admin-panel">
        <div className="panel-head"><div><p className="eyebrow">ADMIN / PLATFORM CONTROL</p><h2>Administrator paneli</h2></div><span className="connected">Ruxsat tasdiqlandi</span></div>
        <div className="admin-metrics"><div><strong>{adminOverview.users_total || 0}</strong><span>Foydalanuvchilar</span></div><div><strong>{adminOverview.credentials?.length || 0}</strong><span>Ulangan API kalitlari</span></div><div><strong>{adminOverview.workflows?.length || 0}</strong><span>Ish oqimlari</span></div><div><strong>{adminOverview.telegram_accounts?.length || 0}</strong><span>Telegram ulanishlari</span></div><div><strong>{adminOverview.recent_logs?.length || 0}</strong><span>So‘nggi jurnallar</span></div></div>
        <div className="admin-grid">
          <div><h3>Foydalanuvchilar</h3>{(adminOverview.users || []).map((u:any)=><div className="admin-row" key={u.id}><span>{u.email || u.id}</span><small>{new Date(u.created_at).toLocaleDateString("uz-UZ")}</small></div>)}</div>
          <div><h3>AI provayder kalitlari</h3>{(adminOverview.credentials || []).map((x:any,i:number)=><div className="admin-row" key={i}><span>{x.provider} · {x.key_hint}</span><small>{x.user_id.slice(0,8)}…</small></div>)}</div>
          <div><h3>Telegram akkauntlari</h3>{(adminOverview.telegram_accounts || []).map((x:any)=><div className="admin-row" key={x.user_id}><span>{x.telegram_username ? "@" + x.telegram_username : x.telegram_user_id}</span><small>{x.user_id.slice(0,8)}…</small></div>)}</div>
          <div><h3>Ish oqimlari</h3>{(adminOverview.workflows || []).map((x:any)=><div className="admin-row" key={x.id}><span>{x.name}</span><small>{x.enabled ? "Faol" : "O‘chiq"}</small></div>)}</div>
          <div className="admin-wide"><h3>So‘nggi bajarilish jurnallari</h3>{(adminOverview.recent_logs || []).length === 0 ? <p className="empty">Hali bajarilish jurnali yo‘q.</p> : (adminOverview.recent_logs || []).map((x:any)=><div className="admin-row" key={x.id}><span>{x.status} · {x.provider || "platform"} · {x.summary || "—"}</span><small>{new Date(x.created_at).toLocaleString("uz-UZ")}</small></div>)}</div>
        </div>
        <p className="fine">API kalitlarining to‘liq qiymatlari va Telegram sessiya ma’lumotlari bu panelga chiqarilmaydi.</p>
      </section>}
      <section className="panel roadmap"><p className="eyebrow">04 / KEYINGI MODULLAR</p><div className="roadmap-grid"><div><b>Telegram MTProto</b><span>QR ulanishi, profil nomi va aniq @username’ga xabar</span></div><div><b>AI rejalashtirish</b><span>Tabiiy tildagi shartlarni tahlil qilish</span></div><div><b>Rejalashtiruvchi worker</b><span>Supabase Cron har daqiqada tekshiradi</span></div><div><b>Admin monitoring</b><span>Foydalanuvchilar, ish oqimlari va jurnallar</span></div></div><p className="fine">Telegram xabarlari faqat ko‘rsatmada aniq bitta @username berilganda yuboriladi. Avatarlar, auto-reply va boshqa platforma amallari hali ulanmagan.</p></section>
      <footer><span>SAMANDAR’S AI EMPIRE</span><span>Secure by design · Modular by default</span></footer>
    </main>
  );
}

