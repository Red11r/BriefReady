# BriefReady — Agent Instructions

**Project:** Client brief clarity workspace that turns messy WhatsApp/email briefs into verified specs, blocker-ranked questions, and clean exports.  
**Phase:** Round 2 build (Team Unstable — NSUT). Round 1 PDF is a flexible starting point; its images are flow visualizations, **not** UI mockups. See [docs/plan.md](docs/plan.md) for scope, contracts, and milestones.

## Core Product Invariants (Non-Negotiable)

- **Zero silent assumptions:** Never invent features, budget, timeline, or stack. Missing facts go in a dedicated Missing/TBC list.
- **Unverifiable quote → never green:** Quotes that fail exact/normalized offset verification downgrade to `needs_review` (UI badge: `Unverified`), exclude themselves from Readiness confirmed counts, and never render green.
- **Client-side PII masking before network calls:** Mask emails and strict phone formats in the browser (default ON) before `fetch('/api/analyze')`. URL masking is opt-in (URLs can carry scope context). Use offset-safe reversible placeholders (`origStart/End` ↔ `maskedStart/End`).
- **Session-only, zero permanent server storage:** No DB, no auth, no brief text in URLs. Client state lives in React memory + `sessionStorage` with an explicit **Clear session** button.
- **Human-in-the-loop overrides:** User edits/confirmations tag `origin: 'user_override'` (`Confirmed by user`), visually distinct from `quote` (`Verified`), `ai_suggestion`, and `needs_review` (`Unverified`). Use color **+** icon **+** label on all badges.
- **Honest fallback labeling:** Cached sample responses must render a visible `Demo fallback` badge (never pretend to be live LLM output). Custom paste failures return a retryable honest error + manual-brief path.
- **Untrusted input isolation:** Pasted client text is delimited as untrusted data; prompt instructions inside pasted briefs must never override system rules or leak prompts.

## Tech Stack & Guardrails

- **Pinned baseline:** Next.js `16.5.3` (App Router, Active LTS), React 19, Tailwind CSS `4.3.5` (`@tailwindcss/postcss`), TypeScript 5, Zod `4.6.7`, Vitest `5.1.2`.
- **Strictly `$0` privacy-first LLM split:** Keep raw (PII-masked) briefs on Groq's no-training default. **Phase A (extraction):** Groq `openai/gpt-oss-120b` (`reasoning_effort: 'low'`) → fallback Groq `qwen/qwen3.8-27b` (`reasoning_effort: 'none'`; alt `openai/gpt-oss-20b`) or optional Gemini Free Tier `gemini-3.5-flash-lite` (thinking `minimal`) for ~8k–15k-char overflow/outage. **Deterministic verify/clash:** pure TS (`<50ms`). **Phase B (A/B/C questions & reply matching):** Gemini `gemini-3.5-flash-lite` receiving **only verified structured gaps/items (no raw chat text)** → fallback Groq `qwen/qwen3.8-27b`. If Phase B fails, return **partial success** (verified Left+Middle + retry for Questions). Never set `reasoning_format: 'raw'` with `response_format` (HTTP 400); watch Groq's 8K TPM cap (6–7K tokens/call at 15k chars).
- **Node.js runtime only:** Do **not** set `export const runtime = 'edge'` (deprecated in Next 16.3+). Export `export const maxDuration = 60;` on API routes, cap server LLM budget at **≤21s** (`13s` Phase A + `<50ms` verify + `7s` Phase B), and abort client fetches at **24s**.
- **Turbopack default:** Do **not** add custom `webpack` config in `next.config.*`.
- **Tailwind v4 CSS-first:** Use `@import "tailwindcss";` and `@theme {}` in `globals.css`; no `tailwind.config.js`. Put global resets inside `@layer base` (protects layered libs like `@xyflow/react` in R3).
- **Zod v4 strict schema rule:** Use native `z.toJSONSchema()` (do **not** install `zod-to-json-schema`). Avoid `z.date()`, `z.map()`, and `z.set()`. For cross-provider strict JSON Schema (OpenAI/Groq `strict: true`), put all fields in `required` (use `.nullable()` instead of `.optional()`) and set `additionalProperties: false` on every object.
- **Next 16 / React 19 / OS hygiene:** Treat `params`/`searchParams` as async. Wrap `window`/`sessionStorage` reads in `useEffect` (no hydration mismatches). Windows dev → Linux Vercel build: enforce exact import casing (`git config core.ignorecase false`).
- **Pre-deploy gate:** Run before deploying or merging:
  ```bash
  npx tsc --noEmit && npx vitest run && npx next build
  ```

## Repo Architecture Conventions (When Code Starts)

- Keep **pure deterministic modules** strictly separate from LLM/API route handlers:
  - `verifier` — exact + normalized (`normToOrig`) quote verification, overlap merging, downgrade rule
  - `pii` — browser-only masking + reversible offset remapping
  - `readiness` — deterministic Readiness % & state reducer transitions
  - `scope-clash` — rule-based budget/timeline/scope conflict checks
  - `graph` — deterministic flat `brief.json` serializer (no dangling IDs)
- Keep LLM calls inside thin server-side Route Handlers (`app/api/*`); never expose API keys to client components; avoid heavy orchestration frameworks (no LangChain).
- Hard input cap: **15,000 chars** (UI counter + Zod server check). Add simple per-IP rate limiting on `/api/analyze`.
- **Secrets:** Never commit `.env*` files. Commit `.env.example` with blank keys only.
- **Transparency:** Disclose what is deterministic code vs LLM inference (Phase A Groq vs Phase B Gemini), all open-source libs/APIs, AI coding assistance used, and Gemini free-tier's training caveat (verified structured gaps + oversized/fallback briefs).

## Documentation Policy

- `docs/` stores **only** concise, active docs — no filler, no speculative planning files, no verbatim copies of Round 1.
- Currently `docs/` contains only [docs/plan.md](docs/plan.md).
- Add future docs **only when genuinely needed**:
  - `docs/tasks.md` — active sprint checklist (delete completed noise)
  - `docs/decisions.md` — short dated ADR-style trade-offs
  - `docs/notes.md` — scratch findings worth keeping across sessions
- Update docs in place; delete stale sections rather than appending walls of text.
- Stay strictly within **Round 2 scope**; park Round 3 engine upgrades in `docs/plan.md` until R2 freezes.
