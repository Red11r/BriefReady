# BriefReady — Active Tasks

Open Round 2 items only. Completed Phase 0–4 build tasks are pruned; canonical architecture, routing, privacy caveats, edge-case criteria, and submission checklist live in [plan.md](plan.md).

## Results workspace

The [shared update workflow](plan.md#results-workspace-implementation-plan) supersedes the older per-question inputs described below.

- [x] Mention-tag answer staging (`@Q1 · B`), masked message updates (`/api/update` with single server-side verification & dedicated `updateRateLimiter`), `pendingConflicts` inline resolution (replacing synthetic `review` questions), collision-free PII placeholders across updates, labeled source sections, legacy action cleanup, session migration, and one-step undo.
- [x] Offline tests and desktop/mobile Chromium checks with simulated provider responses, including project switching, cancellation and recovery.
- [ ] Check live update extraction on English and Hinglish messages before deployment. Include partial answers, corrections and provider outages.

## Sarvam Token Factory (`sarvam-105b` + `glm5.3-flash` + `sarvam-prism`) *(see [plan.md](plan.md#sarvam-token-factory-integration-sarvam-105b--glm53-flash--sarvam-prism))*

- [x] **Live contract smoke test** — Confirmed Bearer auth, `sarvam-105b` (`reasoning_effort: 'none'`), `glm5.3-flash` (`reasoning_effort: 'low'`), and `sarvam-prism` `/v2/systemone` (`answers` + `noul` + `choice.criteria`).
- [x] **Adapters, cleanup & pipeline cutover** — Removed Groq, Gemini, `@google/genai`, and `OVERFLOW_CHARS`; added `llm-sarvam.ts` & `sarvam-prism.ts` (`≤1.5s`, fail-safe); wired `sarvam-105b` → `glm5.3-flash` → Adaption (`401/402/403` short-circuit) and `evaluateUpdateWithPrism()` strictly after `verifyUpdateChanges()`.
- [x] **Tests, docs & privacy page** — Updated `llm-adapters`, `sarvam-prism`, `server-pipeline`, `brief-updates`, `.env.example`, `/privacy`, `README.md`, `AGENTS.md`, `PRODUCT.md`, and `docs/plan.md`.
- [x] **Glm5.3-flash timeout & temperature tuning** — Benchmarked short/medium/10k briefs: `temperature: 0` cut `glm5.3-flash` reasoning tokens to `0–5` (`3.7–5.1s` across all sizes); bumped Phase A caps to `5.5s` / `5.5s` inside `14s` (`14s + 7s = 21s`).
- [ ] **Post-cutover check** — Confirm Sarvam opt-out/retention policy text and verify post-Dec 31, 2026 console pricing.

## Open Polish & Verification

- [x] **Live prompt tuning**
  - [x] Run live Phase A + B against all 4 sample briefs, prompt-injection text, and non-project junk text (also fixed Gemini `<10s` `X-Server-Timeout` HTTP 400 and tightened Phase A prompt for TBD/placeholder/PII quotes).
  - [x] Check `qwen/qwen3.8-27b` Hinglish fallback quality → swapped default `GROQ_FALLBACK_MODEL` to `openai/gpt-oss-20b` (Groq enforces 1,000 OTPM on `qwen/qwen3.8-27b`).
- [x] **Visual & a11y pass**
  - [x] Verify contrast, keyboard navigation, focus rings, and zero layout shift across 1280px desktop and mobile viewports.
  - [x] Resolved deferred minor items (desktop independent pane scroll with `html`/`body` lock and no 4th outer scrollbar, `role="tabpanel"` scoped to mobile `< lg`, single sticky `Demo fallback` badge).
- [x] **Core pipeline & Round 2 feature expansion** *(spec & audit in [plan.md](plan.md); implemented & verified via `npm run check`)*
  - [x] **Contracts & pure modules for question editing + client responses**
    - [x] Extend `ClarifyingQuestion` (`contracts.ts`) with additive fields for edit origin (`ai_suggestion` / `user_override`), `isCustom`, `clientResponse`, `responseStatus` (`open` / `answered_option` / `answered_custom` / `needs_confirmation`), `respondedAt`, and `dismissed` tracking. Keep `session-storage.ts` & frozen samples backward-compatible.
    - [x] Add shared pure `isQuestionResolved()` helper and wire into `graph.ts` (stop nulling custom `resolvedValue` when `selectedOptionId` is null), `readiness.ts` (only confirmed answers reduce penalties), and `copy-templates.ts` (exclude resolved & dismissed questions cleanly).
    - [x] Extend `workspace-reducer.ts` with `EDIT_QUESTION`, `ADD_QUESTION`, `TOGGLE_DISMISS_QUESTION`, `SET_CLIENT_RESPONSE`, `CONFIRM_CLIENT_RESPONSE`, and explicit `APPLY_RESPONSE_TO_FIELD` (`origin: 'user_override'`); guard `MERGE_PHASE_B` so retries never overwrite edited/dismissed/answered questions or duplicate same-gap questions.
  - [x] **Pipeline reliability & boundary hardening**
    - [x] Key `isAnalyzing`, `loaderState`, `analyzeError`, `lastSubmittedText`, `activeMaskedCount`, `abortRef`, `stageTimersRef`, `abortTimerRef`, `analyzeRunIdRef`, and Phase B retry state by `projectId` (`WorkspaceProvider.tsx`) so switching projects, creating a new project, or navigating between `/` · `/workspace` · `/privacy` never cancels an in-flight analysis (cancel only on explicit **Cancel**, **Delete**, or **Clear session**).
    - [x] Add `{ kind: 'analyzing' }` to `ReadinessRing` (`ProjectsSidebar.tsx`) with identical geometry (`30×30`, `viewBox="0 0 32 32"`, `cx=16`, `cy=16`, `r=13.25`, `strokeWidth=2.75`) and smooth rotating arc (`motion-reduce` safe), reusing the same slot/subtitle (`Extracting…` / `Verifying…` / `Questions…`) with zero layout shift into the final score ring.
    - [x] Rebalance Phase A/B candidate timeout caps (`constants.ts`, `pipeline.ts`) so slow primary timeouts (`7.5s` / `4s`) don't starve downstream `gemini` / `groq-fallback` candidates.
    - [x] Tighten `QuestionsRequestSchema` (`contracts.ts`) to forbid raw `value` and `rawClaims` on direct `/api/questions` calls (matching `PhaseBPayload`; optional boolean `hasValue`).
    - [x] Add unit-tested Hinglish/hazaar patterns & multi-pair Rule 4 support (capped at 3) in `scope-clash.ts`.
    - [x] Harden `normalizePhaseBQuestions` case-insensitive gap-ID matching (`pipeline.ts`) and `SourcePane.tsx` `maskWithEntries` word boundaries when `maskNames: true`.
  - [x] **Questions UI + Round 3 preview placeholders**
    - [x] Build UI for editing/adding/soft-dismissing clarifying questions, pasting/typing per-question client responses (default `needs_confirmation` → explicit **Confirm answer**), and optional **Apply to `<field>`** button.
    - [x] Add **Knowledge Graph (`Round 3 Preview`)** schematic graphic tab and disabled `PRD.md` / `SPEC.md` / `GitHub Issues` preview tabs in `BriefExportDrawer` (real live node/edge counts, zero fake interactive DAG or fake downloads; keep main 3 panes clean).
- [ ] **UI / Workspace polish**
  - [x] Review and refine sidebar project **rename**, **deletion**, and **add project** flows.
  - [ ] Work on the **workspace top bar** layout, states, and polish.
  - [ ] Work on the **result page** layout, hierarchy, and polish.
- [x] **Interactive pixel pets** *(implemented & verified at 1280px/390px light+dark; default `Mochi`, explicit `'off'` persisted in `briefready.pet`, route-scoped moods, `-1.4°→0°` tilted card tracking, continuous bottom bar + sidebar perches, instant scroll detach/glide, arrival hop)*
- [ ] **Manual browser & edge-case QA**
  - [x] Walk through P0 scenarios #1–#6 and #8–#10 locally in headless Chromium (including Network PII check on both `/api/analyze` and `/api/questions`) and pass `npm run check`.
  - [ ] Incognito cold-start smoke test on the live Vercel deployment, then re-run `npm run check`.
- [ ] **Submission deliverables**
  - [ ] Add live URL to `README.md`.
  - [ ] Produce updated Round 2 PDF with real app screenshots and confirm the 2-line team blurbs in [plan.md](plan.md).

## Optional Lean Items *(cut if tight on time)*

- [ ] *(Lean `<2h`)* Desktop-only active-item SVG Bezier connectors.
