# BriefReady — Active Tasks

Open Round 2 items only. Completed Phase 0–4 build tasks are pruned; canonical architecture, routing, privacy caveats, edge-case criteria, and submission checklist live in [plan.md](plan.md).

## Results workspace · next implementation

Follow the [results plan](plan.md#results-workspace-implementation-plan) in order. The completed per-question response work below describes the current baseline.

- [ ] **State and migration** — Add per-project drafts, source IDs, answer evidence and per-gap resolution. Test old sessions, all four fixtures and agreement between Readiness, export, copy and active gaps.
- [ ] **Selections** — Stage, clear and submit choices together. Test local field and checklist changes, exclusions, ambiguous option mappings and multi-gap clashes without a provider.
- [ ] **Shared updates** — Replace individual reply boxes with one form. Add bounded masked update extraction, quote verification and a single merged commit. Test English and Hinglish, conflicting inputs, partial answers, new requirements, injection and PII offsets.
- [ ] **Question refresh and recovery** — Generate only for uncovered gaps. Test retries, duplicate submissions, stale responses, project switching, Clear session and one-step undo. Check masking on both network paths.
- [ ] **Results integration** — Verify the [acceptance scenarios](plan.md#acceptance-scenarios), keyboard and mobile behavior, evidence navigation and unchanged initial analysis. Align product and privacy copy with what ships. Run `npm run check`.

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
  - [ ] Review and refine sidebar project **rename**, **deletion**, and **add project** flows.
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
