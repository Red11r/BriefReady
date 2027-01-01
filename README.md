# BriefReady

Turn a WhatsApp thread or email into an editable project brief. Check each claim against the source, ask the client about missing details, then update the same brief as replies arrive.

**Team Unstable (NSUT)** · Dev Manchanda · Aarush Pandey · Agrim Garg · Sarthak Pal

**Live demo:** [BriefReady](https://briefready-unstable.vercel.app/) · **Repository:** [GitHub](https://github.com/Red11r/BriefReady) · **Privacy:** [privacy policy](https://briefready-unstable.vercel.app/privacy)

## Try the Round 2 workflow

Open [BriefReady](https://briefready-unstable.vercel.app/) (or [localhost:3000](http://localhost:3000) locally):

1. Choose **Open workspace**, paste up to 15,000 characters or pick one of the four built-in sample prompts, then select **Analyze brief**.
2. Compare the highlighted source with the editable brief. Check the readiness score, missing details, ambiguous terms and scope conflicts.
3. Click **Src** on any brief field or scope item to jump to where its current value came from — the original brief, the latest follow-up quote or the answered question (manual edits omit **Src**).
4. Pick A/B/C answers, paste a client reply (including shorthand like `1B, 2A` or Hinglish text), or combine both, then select **Update brief**. A loading skeleton appears at the top of **Questions** while follow-up questions are checked. Resolve conflicts with **Keep current** or **Use new**.
5. Repeat as replies arrive. Use **Undo** and **Redo** to step through committed changes before reload.
6. Copy questions for WhatsApp or email, or export `brief.json`. Check **Masked** or **Original** before sharing.

BriefReady stores projects in the browser tab and provides **Clear session**. Live analysis sends text to external providers. Email and phone masking starts on, link masking starts off. Check the preview and remove sensitive details before submitting. See [privacy and routing](docs/plan.md#privacy-and-routing).

## Run locally

Use Node.js 24 and npm. Copy [.env.example](.env.example) to `.env` and set `SARVAM_API_KEY`, `ADAPTION_API_KEY`, or both for live analysis. Keep keys server-side.

```sh
npm ci
npm run dev
```

The four built-in samples fill the editor with text. Analyzing a sample uses the same live service as a custom brief. Offline tests need no keys.

## Development

- `npm run check` runs `npm run typecheck`, `npm test` and `npm run build` in sequence. Use `npm run start` to serve a production build.
- [App routes](src/app) and [workspace UI](src/components/workspace) use Next.js App Router and React. [Core logic](src/lib) handles evidence, merging, scoring and exports. [Server modules](src/lib/server) handle provider calls.
- See the [Round 2 plan and Round 3 proposals](docs/plan.md), [open tasks](docs/tasks.md), [product principles](PRODUCT.md) and [design system](DESIGN.md).

Built with AI-assisted coding.
