# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are freelancers, small dev/design agencies, and student project teams turning messy client WhatsApp threads and email chains into structured, verified project briefs and blocker-ranked clarification questions before quoting or building. Round 2 hackathon judges (NSUT) also evaluate the live app via a zero-login, under-30-second smoke test using bundled sample briefs.

## Product Purpose

BriefReady turns unstructured, ambiguous, multilingual (including Hinglish), or contradictory client messages into an evidence-backed project brief with explicit Missing/TBC items, deterministic Scope-Clash alerts, a Readiness score, A/B/C blocker questions ready to paste into WhatsApp or Email, and a flat validated `brief.json` export. Success means zero silent assumptions and fast human resolution of every real blocker before work starts.

## Positioning

Unlike generic AI brief summarizers, BriefReady enforces deterministic trust boundaries around every LLM output:
- **Zero silent assumptions:** Missing facts stay in Missing/TBC — never invented.
- **Unverifiable quote → never green:** Exact and normalized quote verification (`verifier.ts`) downgrades paraphrased or unmatched spans to `needs_review` (`Unverified`), excluded from Readiness confirmed counts.
- **Client-side PII masking before network calls:** Emails and strict phone numbers are masked in the browser (default ON; URL masking opt-in) with offset-safe reversible placeholders, and outgoing gap text is re-masked on Phase B retries.
- **Untrusted input isolation:** Phase B receives verified structured gaps only — never raw chat text, spans, raw field values, or raw conflict claims.
- **Explicit human overrides:** User edits and confirmations carry `origin: 'user_override'` (`Confirmed by user`), distinct from `quote`, `ai_suggestion`, and `needs_review`.

## Operating Context

- Zero-setup web app (Next.js 16.5.3 App Router, React 19, Tailwind CSS v4.3.5, TypeScript 5, Zod 4.6.7, Node runtime on Vercel).
- Session-only persistence: memory + `sessionStorage` with **Clear session**. No database, no login/auth, no custom brief text in URLs.
- Routes to preserve: `/` (landing + brief intake + 4 sample chips), `/workspace` (3-pane workspace via `sessionStorage`), `/samples/[slug]` (4 shareable frozen sample routes), `/privacy` (transparency & provider disclosure), and `not-found`.
- Backend, deterministic pure modules (`src/lib/*`), API routes (`src/app/api/analyze`, `src/app/api/questions`), tests (`tests/*`), and `WorkspaceProvider` state orchestration stay intact; the UI layer is rebuilt from scratch.
- Clients reply via WhatsApp and Email, so Copy for Client generates ready-to-send messages for both channels alongside flat `brief.json` export.

## Capabilities and Constraints

- **Hard input cap:** 15,000 characters (UI + Zod), 128 KB body guard, per-IP rate limiting.
- **Timeout budget:** `≤21s` server (`13s` Phase A + `<50ms` deterministic verify/clash + `7s` Phase B) inside a `24s` client abort (`maxDuration = 60`).
- **Honest fallback labeling:** Cached sample runs show `Demo fallback`; custom brief failures return retryable honest errors plus a manual-brief path.
- **3-provider `$0` LLM routing & privacy caveats (must remain disclosed in UI & `/privacy`):**
  - **Groq** (`openai/gpt-oss-120b` primary, `openai/gpt-oss-20b` fallback): no-training default (≤30-day abuse logs).
  - **Adaption Labs** (`qwen4-35b-a3b`, `deepseek-v4.1-flash-1017`): Feb 24, 2026 policy routes inputs/outputs through third-party sub-processors with no explicit zero-data-retention or general API non-training clause stated; retention up to 3 months post-account termination.
  - **Gemini Free Tier** (`gemini-3.5-flash-lite`): Google may review or use prompts to improve models; by default receives only verified structured gaps on Phase B (raw masked brief only on overflow/outage fallback).
- **Non-project handling:** Junk/non-project input sets `isProjectRequest: false` and renders a clean empty state with zero fabricated specs.
- **Round 2 scope boundary:** No DB, no auth, no shareable custom URLs, no live React Flow DAG (static schematic preview graphic with real node/edge counts only), no multi-turn diff/changelog UI, no live Markdown/GitHub exports (deferred to Round 3). Select answers and paste context in one shared update form. Clear, verified answers update the brief automatically. Conflicting choices require review.

## Brand Commitments

- **Product name:** BriefReady (Team Unstable — NSUT, Round 2).
- **Branding font:** `Chillax-Variable.woff2` (`src/app/fonts/Chillax-Variable.woff2`, weights `200`–`700`, `normal` style only; ITF Free Font License v2.0 stored in `src/app/fonts/Chillax-FFL.txt`).
- **Badge semantics:** Every status badge communicates with **color + icon + label** (never color alone) distinguishing `quote` (Verified), `user_override` (Confirmed by user), `ai_suggestion`, `needs_review` (Unverified), `Demo fallback`, and Scope-Clash.
- **Front-and-center demo path:** Keep the 4 frozen sample briefs and <30-second smoke-test flow immediately accessible on landing.
- **No other binding visual constraints:** Incumbent slate/indigo palette, layout, logo mark, and component styling are replaced in the redesign.

## Evidence on Hand

- Four frozen sample fixtures in `src/lib/samples/`:
  - `hinglish-whatsapp` (Hinglish WhatsApp chat with Razorpay quote, vague terms, missing budget/timeline, emoji-safe offsets)
  - `contradictory-email` (conflicting deadline/budget/scope email chain triggering Scope-Clash rules)
  - `one-liner` (ultra-short brief demonstrating low Readiness and zero invented facts)
  - `rich-brief` (detailed brief demonstrating high Readiness and clean extraction)
- Real deterministic verification, PII masking, Scope-Clash, Readiness, graph/export, and copy-template modules in `src/lib/`.
- Automated test suite in `tests/`.
- No real customer testimonials, pricing tiers, user counts, or SLA claims exist — do not fabricate them.

## Product Principles

1. **Evidence over fluency:** Every extracted claim must trace to a verified quote or an explicit human override; missing facts remain visibly Missing/TBC.
2. **Privacy before convenience:** Mask sensitive contact details locally before any bytes leave the browser, and disclose third-party LLM caveats plainly.
3. **Zero-setup clarity in under 30 seconds:** A judge or freelancer should land, load a messy brief, inspect highlights, resolve a blocker, and copy/export without signing in or hunting through menus.
4. **Honesty in failure:** Show `Demo fallback` on cached samples and clear retry/manual paths on live errors — never pretend a failed AI call succeeded.
5. **Human owns the spec:** Suggestions propose; the user confirms, overrides, and chooses trade-offs.

## Accessibility & Inclusion

- Every status badge uses color + icon + text label (colorblind-safe).
- Keyboard-navigable controls with visible focus rings and proper responsive tab semantics on mobile (`< lg`).
- Readable contrast and zero layout shift across desktop (`1280px+`) and mobile viewports.
