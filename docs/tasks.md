# BriefReady — Active Tasks

Open Round 2 items only. Completed Phase 0–4 build tasks are pruned; canonical architecture, routing, privacy caveats, edge-case criteria, and submission checklist live in [plan.md](plan.md).

## Open Polish & Verification

- [x] **Live prompt tuning**
  - [x] Run live Phase A + B against all 4 sample briefs, prompt-injection text, and non-project junk text (also fixed Gemini `<10s` `X-Server-Timeout` HTTP 400 and tightened Phase A prompt for TBD/placeholder/PII quotes).
  - [x] Check `qwen/qwen3.8-27b` Hinglish fallback quality → swapped default `GROQ_FALLBACK_MODEL` to `openai/gpt-oss-20b` (Groq enforces 1,000 OTPM on `qwen/qwen3.8-27b`).
- [x] **Visual & a11y pass**
  - [x] Verify contrast, keyboard navigation, focus rings, and zero layout shift across 1280px desktop and mobile viewports.
  - [x] Resolved deferred minor items (desktop independent pane scroll with `html`/`body` lock and no 4th outer scrollbar, `role="tabpanel"` scoped to mobile `< lg`, single sticky `Demo fallback` badge).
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

- [ ] *(Lean `<3h`)* Single raw reply-paste matcher (`src/lib/reply-matcher.ts` + `tests/reply-matcher.test.ts`, never auto-confirms).
- [ ] *(Lean `<2h`)* Desktop-only active-item SVG Bezier connectors.
