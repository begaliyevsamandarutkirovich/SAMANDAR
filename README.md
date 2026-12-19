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
- AI plans explicitly mark external platform actions as not executable until a real adapter and worker are deployed.

## Not yet implemented

- Telegram QR-based MTProto account connection, status check, disconnect and encrypted session storage are implemented. Automated Telegram actions and persistent session worker are not yet deployed.
- Instagram, YouTube and other platform adapters.
- Persistent background worker, schedules and event triggers.
- Actual workflow execution, retries and automated monitoring ingestion.
- Admin-only overview of users, masked provider credentials, Telegram connection metadata, workflows and recent execution logs. Full credential values and Telegram session data are never included.

Do not treat a saved workflow or AI-generated plan as an active automation. The planner is currently advisory only.

## Architecture

- Next.js App Router on Vercel.
- Supabase Auth and Postgres with row-level security.
- User-specific encrypted provider credentials.
- Telegram MTProto is the first planned platform adapter.
- Recurring work requires a persistent worker or managed scheduler; Vercel serverless functions alone are not an always-on worker.

## Development

```bash
npm install
npm run dev
```

Never commit `.env` files, API keys, Telegram sessions or encryption keys.
