# Round 2 tasks

## Remaining

- [ ] Test a cold start in a private browser window on [BriefReady](https://briefready-unstable.vercel.app/) using the [README walkthrough](../README.md#try-the-round-2-workflow).
- [ ] Update the submission PDF with screenshots, links (`https://briefready-unstable.vercel.app/` and `https://github.com/Red11r/BriefReady`), walkthrough, verification and masking, readiness, [Round 3 proposals](plan.md#round-3-proposals), provider caveats, and AI coding disclosure.

## Optional polish

- [ ] Desktop enhancement — draw connectors between the selected item and its evidence.

## Completed

- [x] Deployed live app to [briefready-unstable.vercel.app](https://briefready-unstable.vercel.app/) and linked it in [README.md](../README.md) and [docs/plan.md](plan.md#submission).
- [x] Verified only `.env.example` is tracked among environment files (`git ls-files '.env*'`).
- [x] Verified Sarvam workspace retention and training settings match [docs/plan.md](plan.md#privacy-and-routing) and the privacy page.
- [x] Finalized [team credits](plan.md#team-credits).
- [x] Completed live English and Hinglish reply tests, partial answers, corrections, provider outage handling, and Sarvam account/pricing review.
- [x] Passed `npm run check` (`tsc --noEmit && vitest run && next build`) on the release working tree.
