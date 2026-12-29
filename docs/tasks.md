# BriefReady — Active Tasks

Open Round 2 items only. Completed Phase 0–4 build tasks are pruned; canonical architecture, routing, privacy caveats, edge-case criteria, and submission checklist live in [plan.md](plan.md).

## Open Polish & Verification

- [ ] **Live prompt tuning**
  - [ ] Run live Phase A + B against all 4 sample briefs, prompt-injection text, and non-project junk text.
  - [ ] Check `qwen/qwen3.8-27b` Hinglish fallback quality (only swap `GROQ_FALLBACK_MODEL` to `openai/gpt-oss-20b` if worse).
- [ ] **Visual & a11y pass**
  - [ ] Verify contrast, keyboard navigation, focus rings, and zero layout shift across 1280px desktop and mobile viewports.
  - [ ] Optional cleanup: resolve deferred minor items (desktop independent pane scroll, `role="tabpanel"` on desktop `lg:block` panes, `Demo fallback` badge consistency).
- [ ] **Manual browser & edge-case QA**
  - [ ] Walk through P0 scenarios #1–#6 and #8–#10 from [plan.md](plan.md) (including DevTools Network tab PII check on both `/api/analyze` and `/api/questions`).
  - [ ] Incognito cold-start smoke test on the live deployment, then re-run `npm run check`.
- [ ] **Submission deliverables**
  - [ ] Add live URL to `README.md`.
  - [ ] Produce updated Round 2 PDF with real app screenshots and confirm the 2-line team blurbs in [plan.md](plan.md).

## Optional Lean Items *(cut if tight on time)*

- [ ] *(Lean `<3h`)* Single raw reply-paste matcher (`src/lib/reply-matcher.ts` + `tests/reply-matcher.test.ts`, never auto-confirms).
- [ ] *(Lean `<2h`)* Desktop-only active-item SVG Bezier connectors.
