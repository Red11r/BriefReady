# Design System — BriefReady

BriefReady uses light and dark themes, quiet surfaces and fine dividers. Reserve stronger colors for status and focus.

## Typography

| Role | Family | Source | Usage |
| --- | --- | --- | --- |
| Display / Brand | `Chillax` (weights `200`–`700`, normal) | `src/app/fonts/Chillax-Variable.woff2` (`next/font/local`, `--font-chillax`) | Wordmark, landing hero, masked display statement, intake & pane headings, modal titles, readiness score |
| Body / UI | `Manrope` (weights `300`–`700`) | `next/font/google` (`--font-manrope`) | Body copy, buttons, badges, workspace controls, extracted fields, A/B/C options |
| Code / Data | `JetBrains Mono` (weights `400`–`600`) | `next/font/google` (`--font-jetbrains-mono`) | PII placeholders (`[PHONE_1]`), `brief.json` export, route/API references, model IDs |

- Display tracking stays between `-0.02em` and `-0.03em`.
- Numeric counters, masked counts, readiness percentages, and question ranks use `tabular-nums`.
- License note: `Chillax-FFL.txt` (ITF Free Font License v2.0) sits alongside `Chillax-Variable.woff2` inside `src/app/fonts/` (self-hosted, unmodified).

## Color and status

Use the paired light and dark tokens in [globals.css](src/app/globals.css). Use `void` for the canvas, `surface` variants for controls and overlays, `ink` variants for text and `line` for dividers. Pair each status color with an icon and text.

Keep verified evidence, user confirmations, AI suggestions, unverified items and scope conflicts visually distinct. Use the fallback badge only for fallback results.

## Layout

- **Home** introduces the workflow, links to **Open workspace** and offers four sample prompts.
- **Workspace** supports project switching, brief intake, masking controls and a character counter. Results use Source, Brief and Questions panes on desktop and tabs on narrow screens.
- **Questions** keeps staged answers and reply text together. Group answered questions separately and keep the composer available when the brief is ready.
- **Export** separates the JSON preview and masking choice from labeled Round 3 previews.
- **Privacy** uses section navigation for processing, providers and storage.

## Motion and accessibility

Respect reduced motion, preserve keyboard focus indicators and keep each pane usable without horizontal page scrolling. Optional pixel pets must leave workspace controls accessible.
