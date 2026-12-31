# BriefReady

Client brief clarity workspace that turns messy WhatsApp/email briefs into verified specs, blocker-ranked A/B/C questions, and clean exports.

**Team Unstable (NSUT):** Dev Manchanda · Aarush Pandey · Agrim Garg · Sarthak Pal

## 30-Second Smoke Test

1. Open the app (no login, zero DB). Optionally toggle **PII Mask** (ON by default; URL masking opt-in) or **AI Disclosure**.
2. Choose a sample, then click **Analyze brief**.
3. Inspect the 3 panes: **Source** (verified/ambiguous highlights + Missing/TBC tray), **Brief** (Readiness %, Scope-Clash, editable fields/checklist), **Questions** (blocker-ranked A/B/C).
4. Select A/B/C answers (they appear as removable `@Q1 · B` tags in the input), add any context text, or both, then press **Update brief**. Resolve any inline conflict with **Keep current** / **Use new**. **Undo last update** restores the previous brief and draft until another edit or reload.
5. Click **Copy for Client** (WhatsApp/Email) or open **Export `brief.json`**.

## Local Setup

Requires **Node.js 20+** and **npm 10+**.

```bash
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npm run dev            # http://localhost:3000
```

Configure optional keys in `.env` (never commit `.env`): `SARVAM_API_KEY` and/or `ADAPTION_API_KEY`. Defaults live in [.env.example](.env.example). Without keys, the app and offline test suite run on the 4 frozen sample fixtures.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js 16 dev server (Turbopack) |
| `npm run build` | Production build (`next build`) |
| `npm run start` | Serve production build locally (`next start`) |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |
| `npm test` | Offline Vitest unit & mocked pipeline suite (`vitest run`) |
| `npm run check` | Pre-deploy gate: `tsc --noEmit && vitest run && next build` |

## Repo Structure

```text
src/
  app/                         # App Router shell, globals.css, /api/analyze, /api/update, /api/questions
  components/
    header/                    # AppHeader, PII toggles, settings popover
    landing/                   # LandingView (15k char cap, 4 sample chips)
    workspace/                 # WorkspaceShell, ErrorBanner, NonProjectState, StagedLoader
    source-pane/               # Offset-safe highlighter & Missing/TBC tray
    brief-pane/                # Readiness %, Scope-Clash, editable fields & checklist
    questions-pane/            # A/B/C Q&A & WhatsApp/Email copy controls
    export/                    # BriefExportDrawer (native <dialog> brief.json preview)
    ui/StatusBadge.tsx         # Color + icon + label badge primitive
  lib/                         # Pure TS: constants, contracts, pii, verifier, scope-clash,
                               # readiness, graph, copy-templates, samples/, state/
  lib/server/                  # Server-only: env, prompts, llm-shared, llm-sarvam,
                               # sarvam-prism, llm-adaption, pipeline, update, rate-limit
tests/                         # Offline Vitest unit & mocked adapter/pipeline tests
docs/
  plan.md                      # Canonical scope, LLM routing, privacy caveats & R3 plan
  tasks.md                     # Open Round 2 checklist
```

## Architecture & Transparency

- **Deterministic code (zero LLM):** Client PII masking, exact/normalized quote verification (`needs_review` downgrade), 4 Scope-Clash rules, Readiness %, reducer/exports (`brief.json`), and WhatsApp/Email templates.
- **Session-only, zero storage:** React memory + `sessionStorage` with **Clear session**; no brief text in URLs.
- **LLM routing & privacy caveats:** BriefReady uses a 2-provider OpenAI-compatible split (Sarvam Token Factory primary + Adaption Labs fallback, plus `sarvam-prism` post-verification checks on `/api/update`) inside a `≤30s` server budget (`34s` client abort; Vercel `maxDuration = 60`). Phase B sends verified structured gaps only (retries re-mask outgoing gap text client-side). See [docs/plan.md](docs/plan.md) and `/privacy` for routing order, model defaults, and provider caveats.
- **Stack:** Next.js `16.5.3` (Node.js runtime, Turbopack), React `19`, Tailwind CSS `4.3.5`, TypeScript `5`, Zod `4.6.7`, `@phosphor-icons/react` `2.1.10`, `openai` `7.82.1`, Vitest `5.1.2`.
- **AI coding assistance:** Built with AI-assisted coding and verified via strict typecheck, offline tests, production builds, and manual smoke QA.
