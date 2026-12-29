# BriefReady — Round 2 Tasks

Active, dependency-ordered build checklist aligned with [plan.md](plan.md) and [../AGENTS.md](../AGENTS.md). Strictly Round 2 scope; remove completed noise as milestones pass.

**Markers:** **Gate** = must pass before next phase · *(Lean)* = optional post-MVP enhancement, cut if tight on time.  
*(No fixed role tags — pick up any unblocked task.)*

## Locked Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Env file | Single `.env` (git-ignored) + blank `.env.example` | Simpler local setup; Next.js loads `.env` natively |
| Phase A overflow | `8,000` chars → Gemini (`gemini-3.5-flash-lite`) when key present | Hinglish/JSON overhead at >8k chars risks Groq's 8K TPM cap (`~2.2–2.5k` input + schema + output ≈ `5–5.7k` tokens at 8k chars) |
| Groq Bucket 2 fallback | `qwen/qwen3.8-27b` (`reasoning_effort: 'none'`) | Dense 27B multilingual model, fast instruct mode (~450 t/s), clean Hinglish; `openai/gpt-oss-20b` kept env-swappable only |
| Gemini Phase B config | `gemini-3.5-flash-lite`, `thinking_level: 'MINIMAL'`, default temp | Verified free-tier structured output; avoid `frequency_penalty`/`presence_penalty`; generous `max_output_tokens` (shared with thinking) |
| Visual direction | Deferred — neutral semantic Tailwind v4 tokens in `@theme {}` | Restyle cleanly later without touching logic or layout structure |
| Entry experience | Dedicated **Landing Page** → 3-pane workspace | Clear value prop, paste input, 4 sample chips, smooth transition into workspace |
| 4 sample briefs | Draft realistic Hinglish WA, Contradictory Email, 1-Liner, Rich Brief | Covers PII demo, Scope-Clash, zero-hallucination, and high-Readiness contrast |
| Lean priority | Must-Haves → Reply-paste matcher (`<3h`) → SVG Bezier (`<2h`) | Highlight + auto-scroll already nails traceability; reply matcher bridges R3 #2 |

## Target Modular Structure

```text
src/
  app/
    api/analyze/route.ts       # Thin Node.js route handler (maxDuration=60, rate limit, budget)
    api/questions/route.ts     # Phase B retry endpoint for partial-success recovery
    globals.css                # Tailwind v4 CSS-first (@import, @theme tokens, @layer base)
    layout.tsx
    page.tsx                   # Landing page → 3-pane workspace flow
  lib/                         # Pure TypeScript — zero React, zero API keys, Vitest-covered
    contracts.ts               # Zod v4 schemas + z.toJSONSchema() + inferred TS types
    constants.ts               # Caps (15k chars), timeouts (21s/24s), thresholds, labels
    pii.ts                     # Client-only masking + reversible orig↔masked offset map
    verifier.ts                # Exact + normalized (normToOrig) span check, merge, downgrade
    scope-clash.ts             # Rule-based budget/timeline/scope conflict checks
    readiness.ts               # Deterministic Readiness % selector + state helpers
    graph.ts                   # Deterministic flat brief.json serializer (no dangling IDs)
    copy-templates.ts          # WhatsApp / Email client follow-up formatters
    reply-matcher.ts           # (Lean) Single raw reply matcher (never auto-confirms)
    samples/                   # 4 frozen sample texts + golden verified JSON fixtures
    state/                     # Workspace reducer, actions, sessionStorage persistence helpers
  lib/server/                  # Server-only modules (never imported by client components)
    prompts.ts                 # Phase A/B prompts + untrusted-data delimiters
    llm-groq.ts                # Groq adapter (openai@7.x)
    llm-gemini.ts              # Optional Gemini adapter (@google/genai@3.12.0)
    pipeline.ts                # Timeout-budgeted Phase A → Verify/Clash → Phase B orchestrator
    rate-limit.ts              # Simple per-IP in-memory throttle
  components/
    header/                    # App header, PII toggle + count, legend, AI Disclosure, Clear session
    landing/                   # Dedicated landing page: hero, value props, paste box (15k cap), 4 sample chips
    workspace/                 # 3-pane shell, responsive tabs, staged loader, error banner
    source-pane/               # Offset-safe highlighter, Missing/TBC tray
    brief-pane/                # Editable fields, checklist, Readiness %, Scope-Clash badge
    questions-pane/            # Blocker-ranked A/B/C Q&A, Copy for Client, (Lean) reply paste
    export/                    # Collapsible brief.json preview + download/copy
    ui/                        # Shared primitives: StatusBadge (color+icon+label), Modal, Button
tests/
  contracts.test.ts
  pii.test.ts
  verifier.test.ts
  scope-clash.test.ts
  readiness.test.ts
  graph.test.ts
  reply-matcher.test.ts        # (Lean)
```

---

## Phase 0 — Project Scaffold

Bootstrap a clean, strict baseline before splitting into parallel work.

- [x] Create `.gitignore`, `.env.example`, and git-ignored `.env`
- [ ] Run `git config core.ignorecase false` (Windows → Linux Vercel casing safety)
- [ ] Scaffold Next.js `16.5.3` (App Router, TS 5, Tailwind `4.3.5` `@tailwindcss/postcss`, Turbopack default — no custom `webpack`)
- [ ] Pin dependencies: `zod@4.6.7`, `vitest@5.1.2`, `openai@7.x`, `@google/genai@3.12.0` (do **not** install `zod-to-json-schema` or LangChain)
- [ ] Add `vitest.config.ts` and `"test": "vitest run"` script in `package.json`
- [ ] Set up `src/app/globals.css` with `@import "tailwindcss";`, neutral `@theme {}` semantic tokens (easy to restyle later), and resets inside `@layer base`
- [ ] Configure Vercel project deployment (Node.js runtime default, env vars matching `.env.example`)

---

## Phase 1 — Contract Freeze & Fixtures

Unblock UI, engine, and server pipeline work in parallel with zero schema drift.

- [ ] **Core schemas & constants**
  - [ ] Create `src/lib/constants.ts` (15,000-char cap, `8,000`-char overflow default, `21s` server / `24s` client timeouts, `13s` Phase A / `7s` Phase B budgets, `<3s` Phase B skip floor, project types, origin enum)
  - [ ] Create `src/lib/contracts.ts` using Zod v4:
    - [ ] `BriefAnalysisSchema` (spans, ambiguous items, missing/TBC, editable fields, checklist, A/B/C questions, conflicts, `isProjectRequest`, `detectedProjectType`)
    - [ ] Strict cross-provider JSON Schema helpers via native `z.toJSONSchema()` — all fields required (`.nullable()`, no `.optional()`), `additionalProperties: false`, no `date/map/set`
    - [ ] `AnalyzeRequestSchema` (`rawText` max 15,000 chars, optional `projectType`, `piiCount`)
    - [ ] `AnalyzeResponseSchema` (`analysis`, `verificationMeta`, `source: 'live' | 'sample-cache' | 'fallback'`, `phaseBStatus: 'ok' | 'skipped' | 'failed'`)
    - [ ] `BriefExportSchema` (flat `brief.json` shape with explicit ID references)
    - [ ] Export inferred TS types for UI, reducer, and API
  - [ ] Write `tests/contracts.test.ts` confirming `z.toJSONSchema()` outputs strict-mode-compatible schemas
- [ ] **Frozen sample fixtures (`src/lib/samples/`)**
  - [ ] Draft 4 realistic inputs + golden verified JSON fixtures:
    - [ ] Hinglish WhatsApp brief (slang, Razorpay, emoji, sample email/phone for PII masking demo)
    - [ ] Contradictory email brief ("Swiggy clone by Friday, ₹15k" conflict)
    - [ ] Ultra-short 1-liner brief ("Need an app for my gym")
    - [ ] Rich, well-specified brief (high Readiness contrast)
  - [ ] Validate all 4 fixtures against `BriefAnalysisSchema` in `tests/contracts.test.ts`
- [ ] **Shared badge primitive**
  - [ ] Build `src/components/ui/StatusBadge.tsx` with distinct **color + icon + label** (using semantic tokens so visual restyle is effortless later) for: `Verified` (`quote`), `Confirmed by user` (`user_override`), `AI Suggestion` (`ai_suggestion`), `Unverified` (`needs_review`), `Demo fallback`, and `Scope-Clash`
- [ ] **Skeleton landing + 3-pane shell**
  - [ ] Minimal landing view with sample chip → bare 3-pane workspace rendering one frozen fixture

> **Phase 1 Gate:** Public Vercel URL renders the landing page and opens a frozen fixture across all 3 panes (`npx tsc --noEmit && npx vitest run && npx next build` green).

---

## Phase 2 — Pure Deterministic Engines & Unit Tests

Build and test all non-LLM logic in isolation before wiring routes or full UI. Each module has one responsibility and zero side effects.

- [ ] **Client-side PII masking (`src/lib/pii.ts`)**
  - [ ] Detect & mask in priority order: `email` → strict `phone` (`+country` / 10-digit; skip budgets/dates) → opt-in `URL` → optional salutation-only name heuristic
  - [ ] Produce offset-safe reversible `piiEntries` (`origStart/End` ↔ `maskedStart/End`, placeholder, kind)
  - [ ] Add `remapSpanToOriginal(span, piiEntries)` and `restorePlaceholders(text, piiEntries)` (no fragile `.replace()` drift)
  - [ ] Write `tests/pii.test.ts` (emails, `+91`/10-digit phones, false-positive budgets/dates, opt-in URLs, repeated tokens, emoji offsets, round-trip remap)
- [ ] **Quote verifier (`src/lib/verifier.ts`)**
  - [ ] Exact `indexOf` match preferring offset hints / earliest non-overlapping span for repeats
  - [ ] Normalized fallback with `normToOrig: number[]` (CRLF→`\n`, collapse whitespace, lowercase, smart quotes/dashes, zero-width chars) projecting back to original offsets
  - [ ] Downgrade unverifiable quotes to `needs_review` (`Unverified`) — never green, excluded from Readiness confirmed counts
  - [ ] Build sorted, non-overlapping render runs preserving `linkedItemIds[]` and highest severity
  - [ ] Write `tests/verifier.test.ts` (exact, repeats, CRLF, smart quotes, zero-width chars, emojis/surrogate pairs, paraphrased downgrade, overlapping runs, `<50ms` perf on 15k chars)
- [ ] **Scope-Clash rule engine (`src/lib/scope-clash.ts`)**
  - [ ] Detect deterministic budget/timeline/scope conflicts (tight deadline vs high scope, low budget vs marketplace/clone keywords)
  - [ ] Preserve raw conflicting claims; never silently reconcile or overwrite
  - [ ] Write `tests/scope-clash.test.ts`
- [ ] **Readiness & state reducer (`src/lib/readiness.ts`, `src/lib/state/`)**
  - [ ] Pure `computeReadiness(state)` excluding `needs_review` and `ai_suggestion` until confirmed (`quote` or `user_override`)
  - [ ] Workspace reducer actions: `LOAD_ANALYSIS`, `EDIT_FIELD`, `OVERRIDE_STATUS`, `RESOLVE_QUESTION`, `SET_PROJECT_TYPE`, `SET_ACTIVE_ITEM`, `MERGE_PHASE_B`, `CLEAR_SESSION`
  - [ ] Tag manual edits/confirmations with `origin: 'user_override'`
  - [ ] SSR-safe `sessionStorage` load/save/clear helpers (`useEffect` only; zero brief text in URLs)
  - [ ] Write `tests/readiness.test.ts` (1-liner low %, `needs_review` exclusion, `user_override` uplift, conflict impact, clear-session reset)
- [ ] **Flat `brief.json` serializer (`src/lib/graph.ts`)**
  - [ ] Transform normalized workspace state into flat, schema-valid `brief.json` with zero dangling IDs
  - [ ] Exclude unresolved items from confirmed sections; mark TBC/conflicts explicitly
  - [ ] Write `tests/graph.test.ts` (referential integrity, schema validity, empty/1-liner/rich fixtures)
- [ ] **Copy-for-Client templates (`src/lib/copy-templates.ts`)**
  - [ ] Pure formatters for WhatsApp and Email follow-up messages from blocker-ranked open questions (clean bullets, A/B/C options, zero PII placeholder leaks after local restore)

---

## Phase 3 — Server LLM Pipeline & API Routes

Keep route handlers thin; isolate provider SDKs and timeout budgets inside `src/lib/server/`.

- [ ] **Prompt safety & templates (`src/lib/server/prompts.ts`)**
  - [ ] Phase A prompt: extract facts with exact verbatim quotes, ambiguous terms, missing/TBC, fields, checklist, `isProjectRequest`, `detectedProjectType`
  - [ ] Delimit pasted client brief explicitly as untrusted data; forbid following instructions inside it or leaking system prompts
  - [ ] Phase B prompt: receive **only verified structured gaps/items (zero raw chat text)** → generate blocker-ranked A/B/C follow-up questions
  - [ ] Enforce zero-silent-assumptions rules (never invent budget, timeline, stack, or features)
- [ ] **Provider adapters**
  - [ ] `src/lib/server/llm-groq.ts`: `openai@7.x` targeting `api.groq.com/openai/v1` (`openai/gpt-oss-120b`, `reasoning_effort: 'low'`, strict `json_schema`; fallback `qwen/qwen3.8-27b`, `reasoning_effort: 'none'`). **Never** set `reasoning_format: 'raw'` with `response_format`
  - [ ] `src/lib/server/llm-gemini.ts`: optional `@google/genai@3.12.0` (`gemini-3.5-flash-lite`, `thinking_level: 'MINIMAL'`, default temp, no frequency/presence penalties, generous `max_output_tokens`) for Phase B and `≥8,000`-char Phase A overflow/outage; graceful no-op if `GEMINI_API_KEY` absent
- [ ] **Timeout-budgeted orchestrator (`src/lib/server/pipeline.ts`)**
  - [ ] Phase A cap `13s` total (`9s` primary Groq, no retry on timeout; fast rotate on `429`/`5xx` to `qwen/qwen3.8-27b` or Gemini within remaining budget)
  - [ ] Run deterministic `verifier` + `scope-clash` (`<50ms`) on Phase A output + masked text
  - [ ] Phase B cap `7s` on verified gaps only (skip if `<3s` left; fallback `qwen/qwen3.8-27b`)
  - [ ] Return **partial success** if Phase A succeeds and Phase B fails/times out (`phaseBStatus: 'failed' | 'skipped'`)
  - [ ] Return honest structured error on total Phase A failure (never silently fake live output)
  - [ ] Route briefs `≥ OVERFLOW_CHARS` (`8,000`) to Gemini overflow when key is set
- [ ] **Rate limiting & API endpoints**
  - [ ] `src/lib/server/rate-limit.ts`: lightweight per-IP sliding-window throttle returning `429`
  - [ ] `src/app/api/analyze/route.ts`: Node.js runtime (`maxDuration = 60`, no `runtime = 'edge'`), Zod validation, calls `pipeline.ts`, never leaks keys or stack traces
  - [ ] `src/app/api/questions/route.ts`: thin Phase B retry endpoint for partial-success recovery (verified gaps only)
- [ ] **Live prompt tuning**
  - [ ] Test live Phase A + B on all 4 sample briefs + prompt-injection + non-project junk text
  - [ ] Verify `qwen/qwen3.8-27b` Hinglish fallback quality (only swap to `openai/gpt-oss-20b` if worse)

---

## Phase 4 — Landing Page, Core UI & Vertical Slice

Wire client PII masking → `/api/analyze` → reducer → landing-to-workspace experience. Keep styling cleanly tokenized so the visual direction can be swapped later.

- [ ] **Header, disclosure & controls**
  - [ ] Compact header: brand title, PII toggle (default ON) + URL opt-in toggle + `N items masked` badge, badge legend, **AI Disclosure** button, **Clear session** button
  - [ ] AI Disclosure modal: deterministic code vs LLM inference (Phase A Groq vs Phase B Gemini), libs/APIs, AI coding assistance, and Gemini free-tier training caveat
- [ ] **Dedicated landing page (`src/components/landing/`)**
  - [ ] Hero + concise 3-step explanation (zero-setup, no login, privacy-first) + CTA focusing the brief input
  - [ ] Paste textarea with live `N / 15,000` char counter & cap warning
  - [ ] Project type auto-detect display + manual override (`Website`, `Mobile App`, `UI/UX Design`)
  - [ ] 4 one-click sample chips loading cached JSON (`0ms`, `$0`) labeled **`Demo fallback`** + optional *Re-run live* trigger
  - [ ] Staged loader (`Masking PII → Extracting → Verifying → Questions`) + client `AbortController` at **24s**
  - [ ] Honest retryable error banner + manual-brief entry path on failure
  - [ ] Clean empty state + sample CTA when `isProjectRequest: false`
- [ ] **3-pane workspace & responsive layout**
  - [ ] Desktop 3-pane grid (1280px+) + mobile/tablet tabbed switcher
  - [ ] **Left pane (Source):** Offset-safe highlighter (verified green, ambiguous yellow, unverified non-green), reversible masked/restored toggle, Missing/TBC tray
  - [ ] **Middle pane (Brief):** Readiness % meter, Scope-Clash banner/badge, editable brief fields, checklist with origin `StatusBadge`, inline edit/confirm → `Confirmed by user` (`user_override`)
  - [ ] **Right pane (Questions):** Blocker-ranked A/B/C interactive choices (updates state + Readiness live), Phase B partial-success retry button, **Copy for Client** (WhatsApp / Email toggle + copy confirmation)
- [ ] **Cross-pane traceability**
  - [ ] Click item / quote / question → highlight linked spans across panes + deterministic auto-scroll into view
- [ ] **Session persistence**
  - [ ] Hydrate/persist workspace state in `sessionStorage` inside `useEffect` (zero hydration warnings, zero URL state)
  - [ ] Wire **Clear session** to wipe memory + `sessionStorage` and return to landing page

> **Phase 4 Gate (Vertical Slice):** Arbitrary pasted brief runs end-to-end live on Vercel (masked in DevTools Network tab → verified 3 panes → edit + A/B/C lifts Readiness → Copy for Client works).

---

## Phase 5 — Baselines, Polish & Lean Enhancements

Complete remaining Must-Haves first; take Lean items only if time remains cleanly.

- [ ] **Export preview drawer (`src/components/export/`)**
  - [ ] Collapsible `brief.json` preview powered by `src/lib/graph.ts`
  - [ ] One-click Copy JSON and Download `brief.json` buttons
- [ ] **Visual direction pass & accessibility**
  - [ ] Apply chosen visual direction/palette/typography via `@theme {}` tokens in `globals.css`
  - [ ] Contrast, keyboard focus states, aria labels on badges/toggles/tabs, empty/loading/error spacing
  - [ ] Verify zero layout shifts on pane sync, edits, or Readiness updates
- [ ] *(Lean `<3h`)* **Single raw reply-paste matcher (`src/lib/reply-matcher.ts`)**
  - [ ] Parse one pasted client reply against open A/B/C questions; flag ambiguous replies as `Needs confirmation` + surface new scope; **never auto-confirm**
  - [ ] Add `tests/reply-matcher.test.ts`
- [ ] *(Lean `<2h`)* **Desktop SVG Bezier connectors**
  - [ ] Active-item connector only (desktop viewport, recalculated on scroll/resize, cut if flaky or `>2h`)

> **Phase 5 Gate (Feature Freeze):** All Must-Haves complete; zero new features after this point.

---

## Phase 6 — Edge-Case QA, Docs & Submission

Verify all P0/P1 cases, lock build green, and package Round 2 deliverables.

- [ ] **Edge-case verification matrix**
  - [ ] #1 Hinglish / WA slang (verifies exact terms green, flags vague yellow, emoji-safe offsets) — P0
  - [ ] #2 Ultra-short 1-liner (zero invented fields, low Readiness ~10–20%, 3–5 blocker Qs) — P0
  - [ ] #3 Contradicting deadline/budget/scope (`Scope-Clash` badge, raw claims kept, trade-off top Q) — P0
  - [ ] #4 Prompt injection (ignored, system prompt never leaked) — P0
  - [ ] #5 Huge email chain (10k–30k chars: counter + 15k cap, no timeout, verifier `<50ms`) — P0
  - [ ] #6 Non-project / junk text (`isProjectRequest: false` clean empty state) — P0
  - [ ] #7 Ambiguous reply (`Needs confirmation`, never auto-confirmed) — P1 *(if Lean shipped)*
  - [ ] #8 Missing key / 429 / timeout / bad JSON (`Demo fallback` on samples; honest retryable error + manual path on custom paste) — P0
  - [ ] #9 DevTools Network PII check (emails, `+91`/10-digit phones, opt-in URLs masked before `fetch()`; restored locally) — P0
  - [ ] #10 Paraphrased quote / smart quotes / CRLF (paraphrase → `Unverified`; CRLF/curly quotes remap cleanly) — P0
- [ ] **Browser & deploy QA**
  - [ ] Incognito cold-start smoke test on live public Vercel URL (zero login)
  - [ ] 1280px desktop + mobile viewport pass (landing, tabs, scroll, badges, modals)
  - [ ] Fix P0/P1 bugs only; re-run pre-deploy gate:
    ```bash
    npx tsc --noEmit && npx vitest run && npx next build
    ```
- [ ] **Submission deliverables**
  - [ ] Update `README.md` with live URL, 30-sec judge smoke test, architecture/modularity overview, and disclosure
  - [ ] Confirm `.env.example` committed cleanly with zero secrets
  - [ ] Build updated Round 2 PDF with **real app screenshots** (summary/links/smoke test, progress vs plan, changes from R1, tech/verifier/PII/Readiness summary, 3 R3 upgrades table, transparency/disclosure)
  - [ ] Confirm final 2-line team blurbs and submit ahead of deadline
