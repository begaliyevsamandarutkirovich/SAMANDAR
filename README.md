# SAMANDAR’S AI EMPIRE

Multi-platform AI automation workspace built with Next.js, TypeScript and Supabase.

## Implemented

- Supabase email/password sign-up and sign-in in the browser.
- Per-user AI credential storage for OpenAI, Gemini, Anthropic Claude and DeepSeek.
- Provider API-key validation against each provider's models endpoint before storage.
- AES-256-GCM encryption of provider API keys on the server; only a masked hint is returned to the client.
- Row-level security enforced by Supabase for each user's credentials and workflows.
- Save user-owned automation workflow drafts.
- AI-assisted natural-language planning using the connected provider's available model list.
- AI planning for natural-language automation instructions.
- Scheduled worker supports updating the signed-in user's Telegram profile name and sending a requested message to one explicit public `@username`, with time/date placeholders, at hourly or slower intervals.

## Not yet implemented

- Telegram QR-based MTProto account connection, status check, disconnect and encrypted session storage.
- Supabase Cron invokes the secured Vercel worker every minute. The worker is not a permanently connected Telegram session; it connects only while executing a due workflow. Telegram profile-name updates are limited to hourly or slower schedules.
- Instagram, YouTube and other platform adapters.
- Event-driven Telegram updates, auto-replies, avatar generation and other platform adapters.
- Workflow retries and automatic monitoring ingestion.
- Admin-only overview of users, masked provider credentials, Telegram connection metadata, workflows and recent execution logs. Full credential values and Telegram session data are never included.

Telegram message sends require one explicit `@username`; the app does not infer recipients or send to groups, channels or bulk lists. Other AI-generated steps are advisory and are not executed.

## Architecture

- Next.js App Router on Vercel.
- Supabase Auth and Postgres with row-level security.
- User-specific encrypted provider credentials.
- Telegram MTProto is the first platform adapter.
- Supabase Cron calls a secured Vercel worker for recurring jobs; Vercel serverless functions alone are not an always-on worker.

## Development

```bash
npm install
npm run dev
```

Never commit `.env` files, API keys, Telegram sessions or encryption keys.

