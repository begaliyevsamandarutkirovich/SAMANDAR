# SAMANDAR’S AI EMPIRE

Multi-platform AI automation workspace built with Next.js, TypeScript and Supabase.

## Repository status

The initial Next.js application shell is committed. This is a clean foundation, not yet the migrated production application. Provider-key management, Telegram MTProto automation, background scheduling, and execution monitoring must be implemented and tested before being described as operational.

## Planned architecture

- Next.js App Router for the web application.
- Supabase Auth and Postgres with row-level security.
- Encrypted, user-owned credentials for OpenAI, Gemini, Claude and DeepSeek.
- Provider-neutral automation workflows, action registry and execution logs.
- Telegram MTProto adapter first, with additional platform adapters later.
- A persistent worker or managed scheduler for recurring jobs; Vercel serverless functions alone are not an always-on worker.

## Development

```bash
npm install
npm run dev
```

Never commit `.env` files, API keys, Telegram sessions or encryption keys.
