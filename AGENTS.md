# BriefReady — Agent Instructions

Client brief clarity workspace (Team Unstable — NSUT, Round 2). See [docs/plan.md](docs/plan.md) for scope, routing, timeouts and privacy. Track submission and open work in [docs/tasks.md](docs/tasks.md).

## Non-Negotiable Invariants

- **Zero silent assumptions:** Missing facts go in Missing/TBC — never invent features, budget, timeline, or stack.
- **Unverifiable quote → never green:** Failed exact/normalized verification downgrades to `needs_review` (`Unverified`), excluded from Readiness confirmed counts.
- **Client-side PII masking before network calls:** Mask emails/strict phones in the browser (default ON; URL masking opt-in) with offset-safe reversible placeholders (`origStart/End` ↔ `maskedStart/End`). Re-mask outgoing dynamic text before Phase B calls.
- **Session-only:** No DB, no auth, no brief text in URLs. Memory + `sessionStorage` with **Clear session**.
- **Human overrides:** Edits/confirmations tag `origin: 'user_override'` (`Confirmed by user`), visually distinct from `quote` / `ai_suggestion` / `needs_review`. Every badge uses color + icon + label.
- **Honest fallback labeling:** Samples are prompt-only. Label any cached results `Demo fallback`. Keep live failures retryable and provide a manual-brief recovery path.
- **Untrusted input isolation:** Fence client text as untrusted data; Phase B receives **PII-masked structured brief state** (field values and origins, checklist, clashes, active gaps, `dismissedGapIds`) — still **no raw chat text, no spans/verbatim quotes, no raw conflict claims, no unmasked PII**. Re-mask outgoing dynamic text before Phase B calls.

## Stack & Guardrails

- **Pinned baseline:** Next.js `16.5.3` (App Router), React `19`, Tailwind CSS `4.3.5` (`@tailwindcss/postcss`), TS `5`, Zod `4.6.7`, Vitest `5.1.2`.
- **LLM guardrails:** Keep `reasoning_effort: 'low'` + higher `max_tokens` for `glm5.3-flash` (primary; does not accept `'none'`) and `'none'` for `sarvam-105b` (fallback); keep `max_tokens` for Adaption vLLM; short-circuit `sarvam-105b` on `401/402/403` from `glm5.3-flash`. Full routing order, model defaults, and privacy caveats → [docs/plan.md](docs/plan.md).
- **Node.js runtime only:** Do **not** set `export const runtime = 'edge'`. Export `maxDuration = 60` on API routes; keep each server request within `30s` and the client abort at `34s`. Initial analysis shares its deadline across extraction, verification, Prism and questions. See [routing budgets](docs/plan.md#privacy-and-routing).
- **Turbopack & Tailwind v4:** No custom `webpack` config. Use `@import "tailwindcss";`, `@theme {}`, and `@layer base` resets in `globals.css` (no `tailwind.config.js`).
- **Zod v4 strict model output schemas:** Use native `z.toJSONSchema()` (no `zod-to-json-schema`). Avoid `z.date()`, `z.map()`, `z.set()`. All object fields `required` (`.nullable()`, not `.optional()`) with `additionalProperties: false`.
- **Next 16 / React 19 / OS hygiene:** Treat `params`/`searchParams` as async. Read `window`/`sessionStorage` inside `useEffect`. Keep `git config core.ignorecase false` for Windows → Linux casing safety.
- **Pre-deploy gate:** `npx tsc --noEmit && npx vitest run && npx next build`

## Repo Rules

- Keep pure deterministic modules (`pii`, `verifier`, `scope-clash`, `readiness`, `graph`, `copy-templates`) free of React/LLM calls.
- Keep LLM calls inside thin server Route Handlers (`src/app/api/*`); never expose API keys to client components; no LangChain.
- Hard original brief and follow-up cap: **15,000 chars** (UI + Zod); allow only bounded PII-placeholder expansion on the analysis and update wire payloads, with per-IP rate limiting and 128 KB body guards on API routes.
- Never commit `.env*`; only blank `.env.example`.
- `docs/` holds active concise docs only: [docs/plan.md](docs/plan.md) and [docs/tasks.md](docs/tasks.md). Stay strictly in Round 2 scope and update docs in place instead of appending walls of text.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
