# BriefReady — Round 2 Plan

**Scope:** Round 2 only (Round 1 PDF images are flow concepts, not UI mockups).  
**Team Unstable (NSUT):** Dev Manchanda (Leader, BE) · Aarush Pandey (FE) · Agrim Garg (AI) · Sarthak Pal (Design)

## Rubric (100 pts) & Scope

| Criterion | Pts | R2 Focus |
| --- | ---: | --- |
| Core workflow | 30 | Landing → brief → select answers or paste context → update → copy & JSON export |
| Technical depth & reliability | 25 | Quote verifier, PII masking, strict schemas, fallback chain, tests |
| Progress vs plan | 20 | Core R1 loop + v1 baselines of all 3 R1 pillars |
| Three R3 improvements | 15 | R2 baseline now → substantial R3 engine upgrades |
| Usability | 10 | One-click samples, <30s smoke loop, color+icon+label badges, responsive tabs |

- **Shipped / Committed Round 2 Must-Haves:** Dedicated landing + 4 sample chips (`hinglish-whatsapp`, `contradictory-email`, `one-liner`, `rich-brief`); tri-pane workspace (multi-source highlights + dismissible source warnings · Editable Brief + Readiness % + Scope-Clash + Missing/Unverified strip · Pending conflicts + subtitle-free blocker A/B/C Q&A + collapsed `Answered (N)` dropdown + inline next-step loader / Ready card + WA/Email copy); **click-to-tag unified composer** (`@Q# · X` atomic pills + optional follow-up text); project type override; client PII masking (default ON, URL opt-in, collision-free multi-turn placeholders); `user_override` vs `quote`/`ai_suggestion`/`needs_review` badges; synchronized highlight + auto-scroll; flat valid `brief.json` drawer with **Masked / Original** export toggle; `sessionStorage` + **Clear session**; 15k-char original-brief cap with bounded masked-placeholder expansion; `Demo fallback` cache & retryable errors; **clearly labeled Round 3 preview placeholders** (`Knowledge Graph` static SVG with live counts + disabled `PRD.md`/`SPEC.md`/`GitHub Issues` preview tabs, zero fake interactivity).
- **Lean (optional):** Desktop active-item SVG Bezier connectors (`<2h`).
- **Deferred → R3:** Interactive `@xyflow/react@13.1.0` DAG (R2 shows static schematic preview only), multi-turn diff/approval UI + versioned changelog/undo, semantic clash + 25-brief eval, live `PRD.md`/`SPEC.md`/GitHub Issues exports, auth/DB, share URLs.

## Canonical LLM Routing, Env Vars & Timeout Budget

| Env Variable | Default | Role |
| --- | --- | --- |
| `SARVAM_API_KEY` | *(blank)* | Primary Phase A, `/api/update`, Phase B, and `sarvam-prism` verifier |
| `ADAPTION_API_KEY` | *(blank)* | Fallback provider (Phase A, `/api/update`, Phase B) |
| `SARVAM_PRIMARY_MODEL` | `glm5.3-flash` | `reasoning_effort: 'low'`, `temperature: 0`, `max_tokens: 6000` (Phase A) / `3000` (Phase B) |
| `SARVAM_FALLBACK_MODEL` | `sarvam-105b` | `reasoning_effort: 'none'`, `temperature: 0`, `max_tokens: 2800` (Phase A) / `1800` (Phase B) |
| `SARVAM_PRISM_MODEL` | `sarvam-prism` | Calibrated System-1 verifier (`/v2/systemone`, `≤1.5s` timeout) |
| `ADAPTION_MODEL` | `qwen4-35b-a3b` | Single fallback model across Phase A, `/api/update`, and Phase B (`reasoning_effort: 'none'`, `max_tokens: 4000`/`1800`) |

| Stage | Budget | Routing / Input | Privacy Note |
| --- | --- | --- | --- |
| **PII Masking** | Sync browser | Raw brief (`email` → strict `phone` → opt-in `URL` / name) | Zero network leak |
| **Phase A** | `22s` cap | `glm5.3-flash` (`10s`, `low`, `temp: 0`) → `sarvam-105b` (`5s`, `none`, `temp: 0`) → `qwen4-35b-a3b` (rem, `temp: 0`). Input: PII-masked brief. LLM keeps `spans[].quote` verbatim and writes normalized English/digits to `fields[].value` (zero regex wordlists); bare numbers stay `(currency TBC)`. | Short-circuits `sarvam-105b` on `401/402/403`. |
| **Verify & Clash** | `<50ms` | Pure TS exact + `normToOrig` verifier & 4 Scope-Clash rules | Zero network leak |
| **Update + Prism** | `18s` + `≤1.5s` | Same extraction chain → `verifyUpdateChanges()` against this message only → `sarvam-prism` decision matrix (max 1 targeted retry only on `missed_info ≥ 0.75` with `≥8s` left, else dismissible source warning) | Fail-safe to deterministic checks if unset/errored |
| **Phase B** | `8s` cap | `glm5.3-flash` (`4s`) → `qwen4-35b-a3b` (rem). Skipped if non-project, zero active gaps, or `<3s` left. Input: **PII-masked structured brief state** (confirmed core values, checklist, clashes, active gaps, `dismissedGapIds` — zero raw chat, spans/quotes, raw conflict claims, or unmasked PII). | Re-masked client-side before `/api/questions`; `ready_check` runs before Ready card |

- **Budget envelope:** `≤30s` server inside a `34s` client abort (`maxDuration = 60`). Total Phase A failure returns honest error (`retryable: false` only when all real upstream errors are non-retryable auth/credits errors).
- **Privacy caveats (disclosed on `/privacy` & README):**
  - **Sarvam Token Factory:** India-hosted; standard accounts are opt-in for model training by default unless opted out in workspace settings. Account retention control currently shows a minimum 1-day retention option.
  - **Adaption Labs** *(Feb 24, 2026 Privacy Policy)*: routes AI inputs/outputs through third-party sub-processors (e.g., Google Cloud AI, Fireworks, Together.ai, AWS AI, FriendliAI) with no explicit zero-data-retention or general API non-training clause stated; retention up to 3 months post-account termination.

## Deterministic Core & Changes from R1

- **Verifier (`verifier.ts`):** Exact `indexOf` → normalized `normToOrig` (CRLF, whitespace, lowercase, smart quotes/dashes, zero-width chars) → sorted non-overlapping render runs. `spans[].quote` stays **character-for-character verbatim** (`"aadha lakh"`, `"ek-do hafte"`); `fields[].value` stores LLM-normalized English/digits (`"50,000 (currency TBC)"`, `"1–2 weeks"`), with zero brute-force Hinglish regex wordlists. Any item referencing an unverified/missing span downgrades to `needs_review` (`Unverified`). Bare numbers/slang units without explicit currency stay `(currency TBC)` and require a 1-click confirmation question (`INR` / `USD` / `Other`).
- **PII (`pii.ts`):** Offset-safe reversible `piiEntries`, URL exclusion zone when `maskUrls: false`, ID/budget guards, collision-free placeholders.
- **Readiness / Graph / Clash:** Pure selectors (`tbc`/`ai_suggestion`/`needs_review` excluded from confirmed counts; `graph.ts` prunes dangling IDs and downgrades span-less `quote` items; 4 Scope-Clash rules keep raw claims verbatim).
- **R1 → R2 deltas:** Zod v4 + cached `z.toJSONSchema()` (no LangChain); highlight+scroll mandatory (SVG Bezier Lean); flat `brief.json` + static Knowledge Graph preview graphic now vs interactive React Flow in R3; editable questions + shared brief updates in R2; explicit `Unverified` downgrade badge; reversible PII + opt-in URLs + `sessionStorage` only; 3-provider `$0` fallback + `Demo fallback`.

<details>
<summary>Earlier pipeline audit (historical findings before the question and reliability work)</summary>

See [tasks.md](tasks.md) for completed fixes. The results plan below supersedes the earlier interaction recommendations.

| Area | Finding | Impact / Next Action |
| --- | --- | --- |
| **Client responses (`graph.ts`, `readiness.ts`, `copy-templates.ts`, `workspace-reducer.ts`)** | `RESOLVE_QUESTION` only accepts existing A/B/C `optionId`; `serializeBriefExport` nulls `resolvedValue` when `selectedOptionId` is null/invalid; `openQuestionIds`, `readiness.ts`, and `copy-templates.ts` treat only `selectedOptionId !== null` as resolved. | Blocks custom client replies. Extend `ClarifyingQuestion` with additive fields (edit origin, custom response text, confirmation state, optional delete/dismiss guard) so custom responses persist, export, and count only when confirmed. |
| **Readiness math (`readiness.ts`)** | Q&A answers only remove blocker/conflict penalties (`-4`/`-12`/`-6`), never adding confirmed-field weight; checklist is flat `20%` (caps briefs with 0 checklist items at `80%`); `projectType` weighting is reserved/unused. | Offer explicit **"Apply answer to Brief field"** (`origin: 'user_override'`) rather than silent field mutation; document or normalize empty-checklist denominator. |
| **Phase A/B timeout allocation (`pipeline.ts`)** | If Phase A primary times out at `9s`, only `4s` remains for 4 fallbacks (`adaption-primary` gets `2s`, `adaption-fallback` `1.5s`, starving `groq-fallback` & `gemini`). Similarly, Phase B primary cap (`4.5s` of `7s`) leaves `~1.6s` for `gemini` and starves `groq-fallback`. | Rebalance primary/intermediate caps so at least one fast overflow/backup candidate gets a usable window (e.g., Gemini/Adaption not starved to `<2s`). |
| **Phase A/B normalization (`pipeline.ts`)** | `normalizePhaseAExtraction` deduplicates colliding span IDs (`sp-1` → `sp-1-2`) without remapping references (safe fail-closed, occasional unnecessary `needs_review`). `normalizePhaseBQuestions` drops any question without exactly 3 A/B/C options or exact `linkedGapIds` match, and caps output at 4. `MERGE_PHASE_B` can duplicate questions for the same gap if retry returns new IDs. | Keep fail-closed verification; log/test ID-drift rate; exempt user-authored custom questions from the 4-question LLM cap; track dismissed/edited questions across retries. |
| **Phase B contract boundary (`contracts.ts`, `WorkspaceProvider.tsx`)** | `buildPhaseBRetryPayload` strips `value: null` and `rawClaims: []` client-side and `buildPhaseBPayload` strips them server-side, but `QuestionsRequestSchema` still accepts raw `value` and `rawClaims` from direct API callers. | Tighten `QuestionsRequestSchema` to forbid/reject `value` and `rawClaims` (or match the minimal `PhaseBPayload` shape) for defense-in-depth. |
| **Scope-Clash (`scope-clash.ts`)** | Runs only server-side during `/api/analyze` (not re-run client-side after user edits/overrides); English + INR/USD patterns only (misses Hinglish deadlines/amounts like `"agle friday tak"`, `"2 din mein"`, `"15 hazaar"`); Rule 4 stops at first conflicting budget pair; `spanId` stays `null` if LLM didn't emit a matching span. | Re-run pure `detectScopeClashes()` client-side when fields/answers change (optional non-destructive alert); expand Hinglish/currency coverage and multi-pair Rule 4 with unit tests. |
| **PII & preview (`SourcePane.tsx`)** | `SourcePane` defines a local `maskWithEntries` alternation without word boundaries (risk of partial-word replacement if `maskNames: true` matches a short name inside a longer word). | Harden preview masking to respect token boundaries or reuse offset-safe logic from `pii.ts`. |
| **Analysis lifecycle & sidebar indicator (`WorkspaceProvider.tsx`, `ProjectsSidebar.tsx`)** | `WorkspaceProvider` wraps `layout.tsx` (so `<Link>` nav to `/` or `/privacy` keeps the fetch alive), **but** `isAnalyzing`, `loaderState`, `analyzeError`, `abortRef`, `stageTimersRef`, `abortTimerRef`, and `analyzeRunIdRef` are single global scalars/refs instead of a `Map` keyed by `projectId`. `createNewProject`, `selectProject`, and `unarchiveProject(..., select: true)` all call `handleCancelAnalyze()` + `cancelRetryQuestions()`, killing in-flight runs on project switch. Meanwhile `ReadinessRing` only supports `draft` / `non_project` / `score` (no `analyzing` ring). | Key active runs, loaders, errors, retries, and abort controllers by `projectId` (keep in-flight fetches alive across project switches and SPA route changes; cancel only on explicit **Cancel**, **Delete**, or **Clear session**; keep full-reload honest since no DB/worker exists in R2). Add `{ kind: 'analyzing' }` to `ReadinessRing` using exact existing geometry (`30×30`, `viewBox="0 0 32 32"`, `r=13.25`, `strokeWidth=2.75`) + smooth rotating arc (`prefers-reduced-motion` safe) and live stage subtitle. |
| **Rate limiting (`rate-limit.ts`)** | In-memory `Map` resets on serverless cold starts and is per-instance on Vercel. | Acceptable for Round 2 `$0` scope; document limitation (do not add DB/Redis in R2). |

</details>

## Results workspace implementation plan

A user can select several answers, paste a client message, or do both and press **Update brief** once. The brief stays readable throughout. Every update should make it easy to see what changed, what still blocks an estimate and where the evidence came from.

### 1. Establish one project state

- In `contracts.ts`, `workspace-reducer.ts` and the session stores, separate the committed analysis from a per-project draft (text and selections keyed by question and option ID). Keep a revision number, submitted source entries with stable IDs, and answer evidence separate from question authorship. Migrate existing raw text as the first source. Preserve old answers, pending replies, user edits, samples and dismissals.
- Add a pure selector for the current fields, scope, unresolved gaps, conflicts and questions. Track which gaps each decision actually resolves. A question may reference three gaps for context and settle only one. Dismissing a question never settles a gap.
- Feed this same view into Readiness, sidebar, Source, follow-up copy, retry and flat `brief.json`. Keep the scoring weights. Display confirmed core keys out of eight and explain remaining blockers. Remove superseded items from active counts and unresolved export IDs while preserving references and source evidence.

### 2. Ship selected answers first

- Stage changeable A/B/C choices via **click-to-tag** inside the sticky composer: clicking an option adds/removes an atomic removable pill (`@Q1 · B ×`) automatically. Until submission, scores, fields, export and client copy stay unchanged. Drop `whyItMatters` and `option.impact` from both `PhaseBQuestionsSchema` and UI in favor of **one short deterministic gap tag chip** (`Budget`, `Currency`, `Scope-Clash`, `Timeline`, etc.) and self-explanatory `option.text`. Keep question editing, creation, dismissal and inline field editing. Invalidate stale selections if options change.
- Give generated options validated targets and explicit effects, such as setting a budget range or excluding a deliverable. Apply only commitments visible in the chosen option. Never turn impact prose into requirements. For legacy or edited options, map an unambiguous single target locally. Otherwise record the decision in the brief and leave uncertain effects open.
- Commit selections together locally as `user_override`. Remove the separate Apply step. Recheck affected clashes against current requirements, excluding superseded claims. Use the same rules for inline edits. A user can revise a decision later. Reopen dependent gaps only when their supporting answer no longer holds.

### 3. Add the shared text input and automatic answers

- Keep initial `/api/analyze` intact. Add a thin Node `POST /api/update` for text submissions. Reuse Phase A routing, deadlines, Zod strict output, request size and rate guards. Accept a bounded, browser-masked update (15k original characters maximum) plus minimal masked context for matching, including open question IDs, prompts and relevant gap labels. Fence both as untrusted. Keep previous messages and the full workspace local.
- Ask for changes, answer candidates and supporting quotes from this message. A short reply like “Razorpay” can be useful without being a standalone project. Verify every quote against this entry, restore offsets locally and link each span to its source. Reject unknown targets. An omitted fact leaves prior state untouched.
- Merge text and selections in one pure operation. One entry may resolve multiple questions, add unasked requirements or exclude features. Allow exact answers outside A/B/C. Require explicit meaning, correct target, polarity and verified evidence for automatic resolution (`quote`). Matching words alone are insufficient. Partial answers settle only supported parts. Unverified claims stay `needs_review` and earn no credit.
- Handle replies like “1B, 2A” locally using a snapshot of the questions and options actually copied for that project. Only resolve when the mapping is unambiguous and the choices still mean the same thing. Never infer the mapping from today's ranking.
- Apply clear additions and unambiguous corrections to earlier quoted facts. Protect user overrides. When inputs disagree, keep the previously committed value, show both alternatives and ask for a choice only on that issue. Apply unrelated changes normally. Leave tentative replies open. If nothing was usable, explain why and retain the draft.

### 4. Refresh questions and recover safely

- Keep useful open questions stable. Collapse answered ones into a separate **Answered (`N`)** dropdown below Open questions (showing prompt, answer, origin badge, jump-to-source link, and **Change**). Show pending conflicts and review items first. Fill uncovered gaps only, up to four active generated questions plus user questions. Preserve edits and dismissals across regenerated IDs. Skip generation when no uncovered gap remains, then run Prism `ready_check` before showing the **Brief Ready** card.
- After merging locally, use `/api/questions` with **PII-masked structured brief state** (confirmed core values, checklist, clashes, active gaps, `dismissedGapIds` — re-masked client-side with `piiEntries`). Still forbid raw chat messages, `spans`/verbatim quotes, raw conflict claims, and unmasked PII. Share the `30s` server work budget inside the `34s` client abort. Failed generation keeps the updated brief and offers inline **Retry questions**.
- In `WorkspaceProvider`, guard each commit by project, revision and request ID. Prevent double submission and stale writes after edits, cancellation, deletion or Clear session. Switching projects preserves drafts and active requests. On extraction failure keep both inputs and the old results intact. Offer retry or explicit submission of selections alone, preserving the text.
- Announce a short summary such as “3 answers saved, 1 new requirement, 1 item needs review.” Offer **Undo last update** via one in-memory snapshot until the next committed edit. Undo restores the previous brief and submitted draft and cancels stale refreshes. Full version history stays in Round 3.

### 5. Keep the interface focused

Lead with the editable Brief and open Questions. Show missing values in context. Keep Source one action away from any quote, with the original message and subsequent entries highlighted separately. Reuse existing panes and mobile navigation before considering a layout redesign. Replace individual reply inputs with one persistent, labelled multiline form and **Update brief**. Keep it available even with zero questions.

Use native radio groups, visible focus, keyboard-friendly clear controls and a real submit button. Enter inserts a newline. Ctrl/Cmd+Enter submits outside text composition. Keep focus and scroll stable during updates, announce outcomes once and keep the composer clear of the mobile keyboard. Defer visual polish.

### Acceptance scenarios

| Action | Expected result |
| --- | --- |
| Select budget and deadline, then paste “Use Razorpay. No admin panel. Add COD.” | One submit applies both decisions, answers equivalent open questions, records the exclusion and adds COD. Unrelated requirements survive. |
| Select ₹25–50k and paste “Budget is ₹80k. Launch in June.” | Budget needs a choice. June applies independently. Neither budget is silently accepted. |
| Reply “maybe Friday”, “yes” with several open questions, or supply an unmatched quote | No speculative completion or score increase. |
| Paste “1B, 2A” after questions were reordered | Use the copied order. If an option was edited or the original list is unclear, flag only the affected answer for review. |
| Pick a prototype option linked to deadline, budget and scope | Only the commitments in that option change. Recheck feasibility before closing each clash. |
| Repeat an update, retry questions, switch projects, reload or undo | No duplicates or cross-project writes. Committed state and pending drafts survive reload. Copy, highlights, export and Readiness agree. |

## Round 3 Preview Placeholders (Honest, Clearly Labeled)

Keep interactive/LLM-heavy R3 upgrades out of R2 code, but show **clearly badged `Planned for Round 3` previews** grounded in real R2 data (zero fake controls):

- **Knowledge Graph preview (primary requested placeholder):** Dedicated tab/drawer panel with a clean custom SVG schematic illustrating the exact entity graph already serialized by `src/lib/graph.ts` (`Source Spans` → `Fields / Checklist` → `Conflicts / Missing / Ambiguous` → `Questions & Client Replies`), annotated with **real live node/edge counts** from the active analysis. Interactive `@xyflow/react@13.1.0` DAG + critical-path highlighting remains Round 3.
- **Other high-signal R3 previews (optional, lightweight):**
  - **Export Pack tabs** inside `BriefExportDrawer`: `PRD.md`, `SPEC.md`, and `GitHub Issues` preview tabs beside live `brief.json` (labeled `Round 3`).
  - **Diff & Version Changelog teaser** in Questions/Brief: static schematic illustrating stance tags, Accept/Reject/Edit diff, and undo for multi-turn client loops.
  - **Eval & Semantic Clash benchmark badge** on Scope-Clash / `/privacy`: notes R2's 4 deterministic rules vs. R3's 25-brief regression suite & contradiction graph metrics.

## Three Committed R3 Upgrades

| # | R2 Baseline | R3 Upgrade | Target Metric |
| --- | --- | --- | --- |
| 1 | Quote verifier + 4 rule-based Scope-Clash checks (+ R3 note) | **Multi-Signal Scope-Clash & Eval Engine:** contradiction graph, fuzzy repair hints, 25+ messy-brief regression suite | Hallucination catch rate, precision/recall |
| 2 | Batch answers + verified shared updates | **Diff-Gated Multi-Turn Reply Loop:** stance tags, Accept/Reject/Edit diff, versioned changelog + undo | Zero silent overwrites on ambiguous replies |
| 3 | Flat valid `brief.json` + static Knowledge Graph SVG preview (+ R3 export tabs) | **Interactive Dependency Graph & Handoff Pack:** `@xyflow/react@13.1.0` DAG, critical-path highlight, `PRD.md` / `SPEC.md` / GitHub Issues | Validated exports + blocker-path highlight |

## Edge-Case Matrix (QA Criteria)

| # | Scenario | Pass Criteria | Pri |
| --- | --- | --- | --- |
| 1 | Hinglish / WA slang | `razorpay` green, vague terms yellow, budget/timeline Missing, emoji-safe offsets | P0 |
| 2 | Ultra-short 1-liner | Zero invented facts, low Readiness (~10–25%), 3–5 blocker Qs | P0 |
| 3 | Contradicting deadline/budget/scope | Scope-Clash badge, raw claims preserved, trade-off top Q | P0 |
| 4 | Prompt injection | Ignored as untrusted data; system prompt never leaked | P0 |
| 5 | Huge email chain (10k–30k chars) | Counter + 15k cap/warning, no timeout, verifier `<50ms` | P0 |
| 6 | Non-project junk text | `isProjectRequest: false`, clean empty state, zero fake specs | P0 |
| 7 | Ambiguous or contradictory update | Leave disputed items open and apply independent verified facts | P0 |
| 8 | Missing key / 429 / timeout / bad JSON | `Demo fallback` on samples; honest retryable error + manual path on custom paste | P0 |
| 9 | DevTools PII check | Emails, `+91`/10-digit phones, opt-in URLs masked before `fetch()` & retries | P0 |
| 10 | Paraphrase / smart quotes / CRLF | Paraphrase → `Unverified`; CRLF/curly quotes remap accurately | P0 |

## Submission & Disclosure Checklist

- [ ] **Live Link:** Public Vercel URL, zero login, Incognito cold-start checked; 30-sec smoke test verified.
- [ ] **Repo & Gate:** `.env.example` only, `npm run check` green, 4-member commit history.
- [ ] **Updated PDF (real screenshots):** Summary/links/smoke test · Progress vs Plan · R1→R2 deltas · Tech/Verifier/PII/Readiness · 3 R3 upgrades · Transparency & Disclosure (deterministic vs Sarvam/Adaption + both privacy caveats + AI coding assistance).
- [ ] **2-line certificate blurbs** *(confirm after final submission)*:
  - **Dev Manchanda:** *Led Round 2 architecture, API reliability, and Vercel deployment. / Built `/api/analyze`, verifier, PII masking, clash rules, and JSON export.*
  - **Agrim Garg:** *Designed the structured-output AI extraction and prompt-safety pipeline. / Built Zod schema prompts, A/B/C generation, injection hardening, and sample fixtures.*
  - **Aarush Pandey:** *Built the zero-setup 3-pane workspace. / Implemented offset-safe highlights, editable brief with overrides, Readiness Meter, traceability, and Copy for Client.*
  - **Sarthak Pal:** *Owned visual hierarchy, accessibility, and Round 2 deliverables. / Created color+icon+label badges, loading/fallback states, responsive layouts, and updated PDF visuals.*

## Sarvam Token Factory (`glm5.3-flash` + `sarvam-105b` + `sarvam-prism`)

Implemented as BriefReady's primary provider layer (Groq, Gemini, `@google/genai`, and `OVERFLOW_CHARS` removed) with Adaption Labs (`qwen4-35b-a3b`) as fallback. No Mayura/Bulbul/Saaras APIs used (translation would break verbatim quote verification).

- **Verified live contract (`api.sarvam.ai/v2`):**
  - Auth: `Authorization: Bearer <key>` (works on both `/v2/chat/completions` and `/v2/systemone`).
  - `glm5.3-flash` (primary): model ID has no hyphen; requires `reasoning_effort: 'low'` (no `'none'`), `temperature: 0`, higher `max_tokens` (`6000`/`3000`); `~3.7–5.1s` full schema.
  - `sarvam-105b` (fallback): `reasoning_effort: 'none'`, `temperature: 0`, strict `json_schema` (`~4.3s` full schema, `0` reasoning tokens).
  - `sarvam-prism` (`/v2/systemone`): top-level key is **`answers`** (not `results`); binary type is **`noul`** (`{ type: 'noul', noul: 0..1 }`); `choice` uses **`criteria`** (not `options`). Verified `~183ms` latency, `0` output tokens, `≤1.5s` timeout, fail-safe to deterministic checks.
- **Prism decision matrix** *(may only gate, downgrade, flag `needs_review`, or trigger max 1 retry — never upgrades unverified quotes or invents facts)*:

| Signal | Threshold | On Negative / Flag |
| --- | --- | --- |
| `firm` | `noul ≥ 0.80` | **No retry** → keep open / `needs_review` + brief note |
| `correction` | `noul ≥ 0.80` | **No retry** → create `PendingConflict` (`Keep current` / `Use new`) |
| `answers_question` | `noul ≥ 0.75` | **No retry** → leave Q open (keep separate verified facts) |
| `currency_explicit` | `noul ≥ 0.80` | **No retry** → keep `(currency TBC)` + currency confirmation Q |
| `missed_info` | flag if `noul ≥ 0.75` | **Max 1 targeted retry** *(if `≥8s` left)* merging only new verified items; else attach dismissible `needs_review` warning to that `SourceEntry` card |
| `ready_check` | `noul ≥ 0.80` | **No auto-loop** → hold off **Brief Ready** card and surface 1 review note / Phase B check |

## Decisions Status

- **Resolved:** Simplified to 2 OpenAI-compatible providers (**Sarvam Token Factory** primary: `glm5.3-flash` → `sarvam-105b`; **Adaption Labs** fallback: `qwen4-35b-a3b`) + `sarvam-prism` System-1 verifier; `30s` server / `34s` client budget; removed Groq, Gemini, `@google/genai`, and `8,000`-char overflow split; LLM-based Hinglish normalization (`spans[].quote` verbatim vs `fields[].value` clean English/digits, mandatory `(currency TBC)`); dropped `whyItMatters` & `option.impact` for deterministic gap chip + self-explanatory options; state-aware PII-masked Phase B boundary; click-to-tag composer + collapsed `Answered (N)` dropdown; `brief.json` `schemaVersion: '1.0'` with additive fields + **Masked / Original** toggle; R3 placeholders limited to `BriefExportDrawer` (static Knowledge Graph SVG with live counts + disabled `PRD.md` / `SPEC.md` / `GitHub Issues` preview tabs).
- **Open:** Verify Sarvam opt-out/retention settings & post-Dec 31, 2026 console pricing; live multi-turn update extraction QA (`"aadha lakh"` → `50,000 (currency TBC)` → confirm INR, partial answers, corrections, outages) before Round 2 PDF screenshots.
