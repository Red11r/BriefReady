# BriefReady — Round 2 Plan

**Scope:** Round 2 only (Round 1 PDF images are flow concepts, not UI mockups).  
**Team Unstable (NSUT):** Dev Manchanda (Leader, BE) · Aarush Pandey (FE) · Agrim Garg (AI) · Sarthak Pal (Design)

## Rubric (100 pts) & Scope

| Criterion | Pts | R2 Focus |
| --- | ---: | --- |
| Core workflow | 30 | Landing → 3-pane brief → A/B/C resolution → copy & JSON export |
| Technical depth & reliability | 25 | Quote verifier, PII masking, strict schemas, fallback chain, tests |
| Progress vs plan | 20 | Core R1 loop + v1 baselines of all 3 R1 pillars |
| Three R3 improvements | 15 | R2 baseline now → substantial R3 engine upgrades |
| Usability | 10 | One-click samples, <30s smoke loop, color+icon+label badges, responsive tabs |

- **Shipped Must-Haves:** Dedicated landing + 4 sample chips (`hinglish-whatsapp`, `contradictory-email`, `one-liner`, `rich-brief`); 3-pane workspace (Source highlights + Missing/TBC tray · Editable Brief + Readiness % + Scope-Clash · Blocker A/B/C Q&A + WA/Email copy); project type override; client PII masking (default ON, URL opt-in, reversible toggle); `user_override` vs `quote`/`ai_suggestion`/`needs_review` badges; synchronized highlight + auto-scroll; flat valid `brief.json` drawer; `sessionStorage` + **Clear session**; 15k-char original-brief cap with bounded masked-placeholder expansion; `Demo fallback` cache & retryable errors.
- **Lean (optional):** Single raw reply-paste matcher (`<3h`, never auto-confirms); desktop active-item SVG Bezier connectors (`<2h`).
- **Deferred → R3:** `@xyflow/react@13.1.0` DAG, multi-turn diff/approval UI, semantic clash + 25-brief eval, Markdown/GitHub exports, auth/DB, share URLs.

## Canonical `$0` LLM Routing, Env Vars & Timeout Budget

| Env Variable | Default | Role |
| --- | --- | --- |
| `GROQ_API_KEY` | *(blank)* | Normal Phase A primary + fallback |
| `ADAPTION_API_KEY` | *(blank)* | Optional Phase A overflow/fallback + Phase B primary |
| `GEMINI_API_KEY` | *(blank)* | Optional Phase A overflow/outage + Phase B backup |
| `OVERFLOW_CHARS` | `8000` | Routes briefs `≥8,000` chars to overflow order |
| `GROQ_PRIMARY_MODEL` | `openai/gpt-oss-120b` | `reasoning_effort: 'low'` |
| `GROQ_FALLBACK_MODEL` | `openai/gpt-oss-20b` | Auto `'low'` for `gpt-oss` (`qwen/qwen3.8-27b` env-swappable, `'none'`; note Groq 1,000 OTPM cap) |
| `ADAPTION_PHASE_A_MODEL` | `qwen4-35b-a3b` | `reasoning_effort: 'none'`, `max_tokens: 4000` |
| `ADAPTION_PHASE_A_FALLBACK_MODEL` | `deepseek-v4.1-flash-1017` | `reasoning_effort: 'none'`, `max_tokens: 4000` |
| `ADAPTION_PHASE_B_MODEL` | `qwen4-35b-a3b` | `reasoning_effort: 'none'`, `max_tokens: 1800` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | `ThinkingLevel.MINIMAL`, `maxOutputTokens: 4096` |

| Stage | Budget | Routing / Input | Privacy Note |
| --- | --- | --- | --- |
| **PII Masking** | Sync browser | Raw brief (`email` → strict `phone` → opt-in `URL` / name) | Zero network leak |
| **Phase A** | `13s` cap | **Normal (`<8k`):** Groq primary → Adaption primary → Adaption fallback → Groq fallback → Gemini. **Overflow (`≥8k`):** Adaption primary → Adaption fallback → Gemini → Groq. Input: PII-masked brief. | Groq: no-training default (≤30d abuse logs). Adaption & Gemini caveats below. |
| **Verify & Clash** | `<50ms` | Pure TS exact + `normToOrig` verifier & 4 Scope-Clash rules | Zero network leak |
| **Phase B** | `7s` cap | Adaption → Gemini → Groq fallback (skipped if non-project, zero gaps, or `<3s` left). Input: **verified structured gaps only** (no raw chat text, spans, raw field values, or raw conflict claims). Retries re-mask outgoing gap text client-side. | If all fail → partial success (`phaseBStatus: 'failed'`) + `/api/questions` retry |

- **Per-candidate caps (`≤21s` server inside `24s` client abort; `maxDuration = 60`):** Phase A caps primary at `9s` and intermediate fallbacks at `floor(remaining / 2)` (never retries a timeout). Phase B caps intermediate candidates at `min(4.5s, floor(remaining * 0.65))`. Total Phase A failure returns honest error (`retryable: false` only when all real upstream errors are non-retryable auth/credits errors).
- **Groq 8K TPM note:** 15k-char brief + schema + output ≈ `6–7K` tokens/call; never pass `reasoning_format: 'raw'` with `response_format` (HTTP `400`).
- **Privacy caveats (must stay disclosed in `AiDisclosureModal` & README):**
  - **Adaption Labs** *(Feb 24, 2026 Privacy Policy)*: routes AI inputs/outputs through third-party sub-processors (e.g., Google Cloud AI, Fireworks, Together.ai, AWS AI, FriendliAI) with no explicit zero-data-retention or general API non-training clause stated; retention up to 3 months post-account termination.
  - **Gemini Free Tier:** Google may review or use prompts to improve models. By default only verified structured gaps reach Phase B; oversized/fallback briefs reach Gemini only when earlier providers are absent or fail.

## Deterministic Core & Changes from R1

- **Verifier (`verifier.ts`):** Exact `indexOf` → normalized `normToOrig` (CRLF, whitespace, lowercase, smart quotes/dashes, zero-width chars) → sorted non-overlapping render runs. Any item referencing an unverified/missing span downgrades to `needs_review` (`Unverified`).
- **PII (`pii.ts`):** Offset-safe reversible `piiEntries`, URL exclusion zone when `maskUrls: false`, ID/budget guards, collision-free placeholders.
- **Readiness / Graph / Clash:** Pure selectors (`tbc`/`ai_suggestion`/`needs_review` excluded from confirmed counts; `graph.ts` prunes dangling IDs and downgrades span-less `quote` items; 4 Scope-Clash rules keep raw claims verbatim).
- **R1 → R2 deltas:** Zod v4 + cached `z.toJSONSchema()` (no LangChain); highlight+scroll mandatory (SVG Bezier Lean); flat `brief.json` now vs React Flow in R3; explicit `Unverified` downgrade badge; reversible PII + opt-in URLs + `sessionStorage` only; 3-provider `$0` fallback + `Demo fallback`.

## Three Committed R3 Upgrades

| # | R2 Baseline | R3 Upgrade | Target Metric |
| --- | --- | --- | --- |
| 1 | Quote verifier + 4 rule-based Scope-Clash checks | **Multi-Signal Scope-Clash & Eval Engine:** contradiction graph, fuzzy repair hints, 25+ messy-brief regression suite | Hallucination catch rate, precision/recall |
| 2 | Single-round A/B/C (+ optional reply-paste) | **Diff-Gated Multi-Turn Reply Loop:** stance tags, Accept/Reject/Edit diff, versioned changelog + undo | Zero silent overwrites on ambiguous replies |
| 3 | Flat valid `brief.json` + slide-over drawer | **Interactive Dependency Graph & Handoff Pack:** `@xyflow/react@13.1.0` DAG, critical-path highlight, `PRD.md` / `SPEC.md` / GitHub Issues | Validated exports + blocker-path highlight |

## Edge-Case Matrix (QA Criteria)

| # | Scenario | Pass Criteria | Pri |
| --- | --- | --- | --- |
| 1 | Hinglish / WA slang | `razorpay` green, vague terms yellow, budget/timeline Missing, emoji-safe offsets | P0 |
| 2 | Ultra-short 1-liner | Zero invented facts, low Readiness (~10–25%), 3–5 blocker Qs | P0 |
| 3 | Contradicting deadline/budget/scope | Scope-Clash badge, raw claims preserved, trade-off top Q | P0 |
| 4 | Prompt injection | Ignored as untrusted data; system prompt never leaked | P0 |
| 5 | Huge email chain (10k–30k chars) | Counter + 15k cap/warning, no timeout, verifier `<50ms` | P0 |
| 6 | Non-project junk text | `isProjectRequest: false`, clean empty state, zero fake specs | P0 |
| 7 | Ambiguous reply *(if Lean shipped)* | Marks Needs confirmation; never auto-confirms | P1 |
| 8 | Missing key / 429 / timeout / bad JSON | `Demo fallback` on samples; honest retryable error + manual path on custom paste | P0 |
| 9 | DevTools PII check | Emails, `+91`/10-digit phones, opt-in URLs masked before `fetch()` & retries | P0 |
| 10 | Paraphrase / smart quotes / CRLF | Paraphrase → `Unverified`; CRLF/curly quotes remap accurately | P0 |

## Submission & Disclosure Checklist

- [ ] **Live Link:** Public Vercel URL, zero login, Incognito cold-start checked; 30-sec smoke test verified.
- [ ] **Repo & Gate:** `.env.example` only, `npm run check` green, 4-member commit history.
- [ ] **Updated PDF (real screenshots):** Summary/links/smoke test · Progress vs Plan · R1→R2 deltas · Tech/Verifier/PII/Readiness · 3 R3 upgrades · Transparency & Disclosure (deterministic vs Groq/Adaption/Gemini + both privacy caveats + AI coding assistance).
- [ ] **2-line certificate blurbs** *(confirm after final submission)*:
  - **Dev Manchanda:** *Led Round 2 architecture, API reliability, and Vercel deployment. / Built `/api/analyze`, verifier, PII masking, clash rules, and JSON export.*
  - **Agrim Garg:** *Designed the structured-output AI extraction and prompt-safety pipeline. / Built Zod schema prompts, A/B/C generation, injection hardening, and sample fixtures.*
  - **Aarush Pandey:** *Built the zero-setup 3-pane workspace. / Implemented offset-safe highlights, editable brief with overrides, Readiness Meter, traceability, and Copy for Client.*
  - **Sarthak Pal:** *Owned visual hierarchy, accessibility, and Round 2 deliverables. / Created color+icon+label badges, loading/fallback states, responsive layouts, and updated PDF visuals.*

## Decisions Status

- **Resolved:** `8,000`-char overflow threshold & 3-provider routing; `GROQ_FALLBACK_MODEL=openai/gpt-oss-20b` default (avoids Groq's 1,000 OTPM cap on `qwen/qwen3.8-27b`; env-swappable); 4 frozen sample fixtures in `src/lib/samples/`.
- **Open:** Final visual contrast/layout polish across desktop and mobile before Round 2 PDF screenshots.
