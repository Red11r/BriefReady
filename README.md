# BriefReady

Client brief clarity workspace that turns messy WhatsApp/email briefs into verified specs, blocker-ranked A/B/C questions, and clean exports.

**Team Unstable (NSUT):** Dev Manchanda (Leader, Backend) · Aarush Pandey (Frontend) · Agrim Garg (AI) · Sarthak Pal (Design)

---

## Core Guarantees

- **Zero silent assumptions:** Missing facts go to a dedicated `Missing / TBC` list — never invented.
- **Unverifiable quotes are never green:** Exact and normalized quote verification downgrades unverifiable quotes to `needs_review` (`Unverified`) and excludes them from Readiness confirmed counts.
- **Client-side PII masking before network calls:** Emails and strict phone formats are masked by default in the browser (`src/lib/pii.ts`) with offset-safe reversible placeholders. URL and salutation-name masking are opt-in.
- **Untrusted-input isolation:** Pasted briefs are escaped and fenced inside `<untrusted_client_brief>` tags. Phase B receives only verified structured gaps (zero raw chat text, zero spans, zero raw quotes).
- **Session-only, zero DB/auth:** No permanent server storage, no login, no brief text in URLs. State stays in React memory + `sessionStorage`.
- **Honest fallback labeling:** Built-in samples render with a visible `Demo fallback` badge; live failures return retryable errors.

---

## Prerequisites

- **Node.js** 20+
- **npm** 10+
- Optional `$0` API keys for live analysis (`/api/analyze`, `/api/questions`):
  - `GROQ_API_KEY` — [console.groq.com/keys](https://console.groq.com/keys)
  - `GEMINI_API_KEY` — [aistudio.google.com/apikey](https://aistudio.google.com/apikey)

*(Without API keys, the app and all offline tests run using the 4 built-in sample fixtures.)*

---

## Local Setup & Commands

```bash
# 1. Install dependencies
npm install

# 2. Configure local environment variables (never commit .env)
cp .env.example .env
# Edit .env and paste your GROQ_API_KEY and/or GEMINI_API_KEY

# 3. Start the dev server (http://localhost:3000)
npm run dev
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js 16 dev server (Turbopack) |
| `npm run build` | Production build (`next build`) |
| `npm run start` | Serve production build locally (`next start`) |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |
| `npm test` | Run Vitest unit & mocked pipeline suites (`vitest run`) |
| `npm run check` | Full pre-deploy gate: `tsc --noEmit && vitest run && next build` |

---

## Environment Variables

See [.env.example](.env.example). Keep real keys only in `.env` (git-ignored) or your hosting provider's secret settings.

| Variable | Default | Purpose |
| --- | --- | --- |
| `GROQ_API_KEY` | *(blank)* | Primary Phase A extractor (`openai/gpt-oss-120b`) and fallback |
| `GEMINI_API_KEY` | *(blank)* | Primary Phase B question generator (verified gaps only) and `≥8k`-char overflow |
| `OVERFLOW_CHARS` | `8000` | Character threshold to route Phase A to Gemini when `GEMINI_API_KEY` is set |
| `GROQ_PRIMARY_MODEL` | `openai/gpt-oss-120b` | Primary Groq model for Phase A (`reasoning_effort: 'low'`) |
| `GROQ_FALLBACK_MODEL` | `qwen/qwen3.8-27b` | Fallback Groq model (`openai/gpt-oss-20b` recommended for higher OTPM headroom) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model (`ThinkingLevel.MINIMAL`) |

> **Tip:** On Groq's free tier, `qwen/qwen3.8-27b` has a tight 1,000 OTPM cap for multi-question JSON output. Setting `GROQ_FALLBACK_MODEL=openai/gpt-oss-20b` gives noticeably more headroom (the adapter automatically uses `reasoning_effort: 'low'` for `gpt-oss` models and `'none'` for `qwen`).

---

## Architecture & Pipeline

- **Runtime:** Next.js `16.5.3` (App Router, Turbopack, Node.js runtime — no Edge runtime), `maxDuration = 60` on API routes.
- **Privacy-first `$0` LLM split (≤21s server budget inside 24s client abort):**
  1. **Phase A (`13s` cap):** Groq `openai/gpt-oss-120b` (`9s` primary, strict `json_schema`) → fallback Groq model → optional Gemini (`≥8,000`-char overflow or outage).
  2. **Deterministic Verify & Clash (`<50ms`, zero tokens):** Exact + UTF-16 normalized quote verifier (`src/lib/verifier.ts`) and 4 rule-based Scope-Clash checks (`src/lib/scope-clash.ts`).
  3. **Phase B (`7s` cap):** Gemini `gemini-3.5-flash-lite` receiving **verified structured gaps only** (no raw chat text, no spans, no raw quotes) → fallback Groq model. Skipped when `isProjectRequest: false`, zero gaps exist, or `<3s` remain. Returns partial success (`phaseBStatus: 'failed'`) if all Phase B providers fail so the UI can retry via `/api/questions`.

### Repo Structure

```text
src/
  app/
    api/analyze/route.ts       # POST /api/analyze (Node.js, maxDuration=60, rate limit)
    api/questions/route.ts     # POST /api/questions (Phase B retry; rejects rawText/spans)
    globals.css                # Tailwind v4 CSS-first tokens (@theme + @layer base)
    layout.tsx
    page.tsx                   # Landing → 3-pane workspace shell
  components/
    landing/                   # Landing view & sample selector
    workspace/                 # 3-pane desktop / tabbed mobile workspace
    ui/StatusBadge.tsx         # Color + Phosphor icon + label badge primitive
  lib/                         # Pure TypeScript (zero React, zero API keys, Vitest-covered)
    constants.ts               # Caps, timeouts, project types, badge metadata
    contracts.ts               # Zod v4 schemas + native z.toJSONSchema() strict helper
    pii.ts                     # Client masking + reversible UTF-16 offset remapping
    verifier.ts                # Exact/normalized verifier, downgrade rule, render runs
    scope-clash.ts             # 4 deterministic conflict rules
    readiness.ts               # Weighted Readiness % selector
    graph.ts                   # Flat brief.json serializer (zero dangling IDs)
    copy-templates.ts          # WhatsApp / Email follow-up formatters
    samples/                   # 4 frozen sample briefs & golden fixtures
    state/                     # Workspace reducer & SSR-safe sessionStorage helpers
  lib/server/                  # Server-only modules (never imported by client code)
    env.ts                     # Lazy env reader + LlmProviderError
    prompts.ts                 # Injection-isolated Phase A/B prompts + gap-only serializer
    llm-groq.ts                # Groq adapter (openai@7.x)
    llm-gemini.ts              # Optional Gemini adapter (@google/genai@3.12.0)
    pipeline.ts                # Timeout-budgeted Phase A → Verify/Clash → Phase B
    rate-limit.ts              # Per-IP sliding-window throttle
tests/                         # Offline Vitest unit & pipeline tests
docs/
  plan.md                      # Scope, architecture, and roadmap
  tasks.md                     # Active task checklist
```

---

## Deployment (Vercel)

1. Import the repository into Vercel (`vercel.json` sets `"framework": "nextjs"`).
2. Add the variables from `.env.example` in **Project Settings → Environment Variables**.
3. Ensure `npm run check` passes locally before deploying (runs `tsc --noEmit && vitest run && next build`).
4. Windows → Linux casing safety is enabled via `git config core.ignorecase false`.

---

## Transparency & Disclosure

- **Deterministic code (zero LLM):** Client PII masking (`pii.ts`), quote verification & downgrade (`verifier.ts`), Scope-Clash rules (`scope-clash.ts`), Readiness % (`readiness.ts`), state reducer (`state/`), flat `brief.json` export (`graph.ts`), and WhatsApp/Email copy templates (`copy-templates.ts`).
- **LLM inference:** Phase A extraction runs on Groq (`openai/gpt-oss-120b` no-training default; fallback Groq model). Phase B clarifying questions run on Google Gemini Free Tier (`gemini-3.5-flash-lite`) using **verified structured gaps only** (no raw chat text).
- **Gemini free-tier privacy caveat:** Google's free tier may use prompts for model review/training. Only verified structured gaps (plus oversized `≥8,000`-char briefs or Groq outages) are sent to Gemini; raw client chats stay on Groq by default.
- **Open-source stack:** Next.js `16.5.3`, React `19`, Tailwind CSS `4.3.5`, TypeScript `5`, Zod `4.6.7`, `@phosphor-icons/react` `2.1.10`, `openai` `7.82.1`, `@google/genai` `3.12.0`, Vitest `5.1.2`.
- **AI coding assistance:** Built with AI-assisted coding and verified with strict typechecking, offline unit/pipeline tests, production builds, and live API smoke tests.
