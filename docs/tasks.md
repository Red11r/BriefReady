# BriefReady — Active Tasks

Open Round 2 items only. Completed Phase 0–4 build tasks are pruned; canonical architecture, routing, privacy caveats, edge-case criteria, and submission checklist live in [plan.md](plan.md).

## 0-to-100 Multi-Turn Pipeline Rebuild *(see [plan.md](plan.md#results-workspace-implementation-plan))*

Active work across `@core`, `@backend`, `@ui`, and `@docs`:

- [ ] **Contracts & pure core (`@core`)**
  - [ ] Update `contracts.ts`: drop `whyItMatters` & `option.impact` from `PhaseBQuestionsSchema`; add `SourceWarningSchema`, `questionTag`, `currencyConfirmed`, and state-aware `QuestionsRequestSchema` (forbids raw chat, spans/quotes, `rawClaims`).
  - [ ] Update `brief-merge.ts`, `readiness.ts`, `graph.ts`, `copy-templates.ts`, `workspace-reducer.ts`, `session-storage.ts` for `dismissedGapIds`, `isBriefEstimateReady()`, `"1B, 2A"` copied-snapshot resolution, `user_override` conflict protection, and `brief.json` optional metadata.
- [ ] **Server pipeline & `sarvam-prism` (`@backend`)**
  - [ ] Routing: `glm5.3-flash` primary (`low`, `temp: 0`) → `sarvam-105b` fallback (`none`, `temp: 0`) → `qwen4-35b-a3b` (Adaption), inside `30s` server / `34s` client budget (`401/402/403` short-circuits `sarvam-105b`).
  - [ ] Update `prompts.ts`: LLM-based Hinglish value normalization (`spans[].quote` verbatim vs `fields[].value` clean English/digits, zero regex wordlists), mandatory `(currency TBC)`, subtitle-free Phase B, state-aware structured brief context.
  - [ ] Extend `sarvam-prism.ts` decision matrix (`firm`, `correction`, `answers_question`, `currency_explicit`, `missed_info` max 1 retry if `≥8s` left else source warning, `ready_check` before Ready card).
  - [ ] Update `/api/analyze`, `/api/update`, and `/api/questions` (strictly forbidding raw chat, spans/quotes, and `rawClaims`).
- [ ] **Tri-pane UI & export drawer (`@ui`)**
  - [ ] Click-to-tag unified composer (`@Q# · X` atomic pills, retains chips + text on error, `Apply N selected answers now` fallback), subtitle-free question cards with 1 short deterministic gap chip, collapsed `Answered (N)` dropdown, inline next-step loader, **Brief Ready** card (composer stays open).
  - [ ] Dismissible `needs_review` warning card on flagged `SourceEntry` cards; `brief.json` **Masked / Original** export toggle in `BriefExportDrawer`; remove stale `"≥ 8,000 chars use Adaption overflow"` note in `WorkspaceRouteView.tsx`.
- [x] **Docs sync (`@docs`)** — Updated `AGENTS.md`, `docs/plan.md`, and `docs/tasks.md` to match the locked pipeline plan.

## Sarvam Token Factory (`glm5.3-flash` + `sarvam-105b` + `sarvam-prism`) *(see [plan.md](plan.md#sarvam-token-factory-glm53-flash--sarvam-105b--sarvam-prism))*

- [x] **Live contract smoke test** — Confirmed Bearer auth, `glm5.3-flash` (`reasoning_effort: 'low'`), `sarvam-105b` (`reasoning_effort: 'none'`), and `sarvam-prism` `/v2/systemone` (`answers` + `noul` + `choice.criteria`).
- [x] **Adapters, cleanup & pipeline cutover** — Removed Groq, Gemini, `@google/genai`, and `OVERFLOW_CHARS`; added `llm-sarvam.ts` & `sarvam-prism.ts` (`≤1.5s`, fail-safe); wired `glm5.3-flash` → `sarvam-105b` → `qwen4-35b-a3b` (`30s` server / `34s` client, `401/402/403` short-circuit).
- [x] **Temperature benchmark** — `temperature: 0` cut `glm5.3-flash` reasoning tokens to `0–5` (`3.7–5.1s` across short/medium/10k briefs).
- [ ] **Post-cutover check** — Confirm Sarvam opt-out/retention policy text and verify post-Dec 31, 2026 console pricing.

## Verification & Submission

- [x] **Prior baseline complete** — Mention-tag staging, `/api/update`, `pendingConflicts`, collision-free PII placeholders, one-step undo, per-project `AbortController` map, `ReadinessRing` analyzing state, Hinglish/hazaar `scope-clash.ts` patterns, `BriefExportDrawer` R3 preview tabs, desktop/mobile a11y pass, pixel pets.
- [ ] **Live multi-turn QA** — Verify English & Hinglish updates (`"aadha lakh"` → `50,000 (currency TBC)` → confirm INR), partial answers, corrections, and provider outages.
- [ ] **Pre-deploy & Vercel check** — Run `npx tsc --noEmit && npx vitest run && npx next build`, then Incognito cold-start smoke test on the live Vercel deployment.
- [ ] **Submission deliverables** — Add live URL to `README.md`; produce updated Round 2 PDF with real app screenshots and confirm team blurbs in [plan.md](plan.md).

## Optional Lean Items *(cut if tight on time)*

- [ ] *(Lean `<2h`)* Desktop-only active-item SVG Bezier connectors.
