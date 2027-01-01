# BriefReady — Round 2

Team Unstable · NSUT · [Live demo](https://briefready-unstable.vercel.app/) · [GitHub](https://github.com/Red11r/BriefReady)

## Round 2 scope

**Multi-turn replies are implemented.** Each project keeps its own brief, source entries, questions and draft. A client can answer in parts, correct a detail or remove a feature over several messages. The user brings replies into the workspace by hand.

1. **Analyze.** Paste a brief or load one of four sample prompts. Phase A extracts claims and verbatim evidence. Non-project input gets an empty state. Unknown details stay Missing/TBC.
2. **Verify.** Exact or normalized source matches support verified quotes. Unmatched evidence becomes `needs_review` and earns no confirmed credit. Values can be normalized separately from quotes. For example, “aadha lakh” gives `50,000 (currency TBC)` until the currency is explicit.
3. **Clarify.** Phase B ranks A/B/C questions. **Copy WA** and **Copy Email** save the question order so the browser can interpret unambiguous replies like `1B, 2A`. Selections stay staged until **Update brief**.
4. **Merge and repeat.** Choices can be applied locally. Shorthand replies like `1B, 2A` record exact highlight spans on their follow-up source entry. Free text goes through update extraction and verification against that message. Clear answers update the brief. Ambiguous answers can leave questions open. Conflicting changes can require **Keep current** or **Use new**. Edits and confirmations carry `user_override`. Each brief item shows a single **Src** button pointing to where its current value came from (original brief, latest follow-up quote, or answered question); manual edits clear stale links and omit **Src**. Follow-up question checks show a loading skeleton at the top of **Questions**. Bounded in-memory **Undo** and **Redo** stacks let users step through committed changes (and restore submitted drafts when the composer is empty) until reload.
5. **Recover.** Failed extraction keeps the draft and selections for retry. Users can apply selected answers separately. Question generation can be retried independently of extraction.
6. **Export.** The drawer offers masked or original `brief.json`. The graph schematic uses current counts. The graph and other handoff tabs are labeled Round 3 previews.

[Readiness](../src/lib/readiness.ts) scores confirmed fields and checklist items with deductions for unresolved issues. Estimate readiness is a separate check. It requires a project with no pending decisions, active conflicts, ambiguous items or missing items rated warning or blocker. Dismissed gaps can be reopened.

## Privacy and routing

Projects live in memory and `sessionStorage`. **Clear session** clears local project state. There is no login, project database or brief text in URLs. UI preferences can persist in `localStorage`.

Email and strict phone masking start enabled, URL masking is opt-in. The browser uses reversible placeholders and tracks original and masked offsets. Outgoing dynamic text is masked again according to the current settings. Disabling masking or including undetected identifiers can expose personal information.

| Node POST route | Input and work | Time budget |
| --- | --- | --- |
| [Analyze](../src/app/api/analyze/route.ts) | Fenced brief → extraction → quote checks, Prism and Scope-Clash → initial questions | Up to 22s for extraction. Initial questions use remaining server time up to 18s (9s primary / 6s fallback with overhead reserve) and are skipped below 3s. |
| [Update](../src/app/api/update/route.ts) | New message, open questions and options, current fields, checklist and active gap IDs. Previous messages stay local. | Up to 18s for initial extraction, then verification and Prism within the request deadline. |
| [Questions](../src/app/api/questions/route.ts) | Refresh questions from structured state or check readiness when no questions are needed. | Up to 18s for standalone question generation. |

Phase B uses field values and origins, checklist items, conflict summaries, active gaps and question history IDs. It excludes raw chat, source spans, verbatim evidence and raw conflict claims. Treat all client content as untrusted data.

- **Limits.** Each original brief or follow-up is capped at 15,000 characters. Only bounded placeholder expansion is allowed on the wire. Routes enforce a 128 KiB body limit and per-IP rate limits. Each request has a 30s server budget, a 34s browser abort and `maxDuration = 60`. Refreshing questions after an update is a separate request.
- **Model order.** Configured candidates run in order, subject to time remaining. Sarvam `glm5.3-flash` (low reasoning) → Sarvam `sarvam-105b` (none) → Adaption `qwen4-35b-a3b`. A primary 401, 402 or 403 skips the second Sarvam model. See [.env.example](../.env.example) for overrides.
- **Prism.** Sarvam `sarvam-prism` checks currency, missed details, reply certainty, corrections, question matches and readiness as applicable. Each check gets up to 1.5s. A missed-detail flag can trigger one targeted extraction retry with at least 8s remaining. Unresolved concerns can surface as source warnings.
- **Provider disclosure.** Our Sarvam workspace has one-day retention and model training disabled. These settings apply only to Sarvam. Adaption may use subprocessors. Clearing a session removes local data only. See the [privacy page](../src/app/privacy/page.tsx) for details.

## Round 3 proposals

### Confirmed (3 of 3)

| Area | Round 2 baseline | Confirmed addition |
| --- | --- | --- |
| Handoff & exports | JSON export and a static graph preview | Interactive dependency/critical-path graph plus grounded PRD.md, SPEC.md and GitHub Issues exports (client-side graph + dedicated `/api/export` route). |
| Supabase persistence, auth & reusable client link | Session-only browser state with no auth or DB; replies are pasted back manually | Postgres + Auth + RLS for projects/versions, plus a minimal, lightly branded reusable share link (modeled on the rightmost questions pane) with questions and free-text input so clients can answer all, skip some, add text, or reopen later without copy-paste. |
| Pipeline reliability upgrade & eval suite | Combined `/api/analyze` budget, 4 deterministic Scope-Clash rules, and offline unit tests | Decoupled Phase A/B requests, targeted quote-repair retry, broader Prism grounding checks, and hybrid semantic Scope-Clash detection — verified by a 25+ brief precision/recall eval script run locally or in GitHub Actions. |

## Submission

- **Live deployment:** [BriefReady](https://briefready-unstable.vercel.app/)
- **Source repository:** [github.com/Red11r/BriefReady](https://github.com/Red11r/BriefReady)
- **Privacy page:** [briefready-unstable.vercel.app/privacy](https://briefready-unstable.vercel.app/privacy)

The rubric allocates 30 points to workflow, 25 to technical reliability, 20 to progress, 15 to Round 3 proposals and 10 to usability. Track the [submission checklist](tasks.md#submission) in one place.

### Team credits

- **Dev Manchanda** led architecture, API reliability and deployment. Built analysis, verification, masking, clash rules and JSON export.
- **Agrim Garg** designed structured extraction and prompt safeguards. Built schema prompts, question generation and sample fixtures.
- **Aarush Pandey** built the three-pane workspace. Implemented highlights, editing, readiness and client copy.
- **Sarthak Pal** led design, accessibility and submission visuals. Created badges, loading states and responsive layouts.
