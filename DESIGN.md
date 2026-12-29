# Design System — BriefReady

Visual system for the redesigned BriefReady client brief clarity workspace (Team Unstable — NSUT, Round 2).

## Aesthetic World

**Monochrome Surface.** An unboxed, desaturated atmospheric canvas grounded in stormy charcoal (`#0f1217`) in dark mode, with luminous bone-white ink (`#f1f3f5`) and hairline structural dividers instead of nested cards or heavy borders.

## Typography

| Role | Family | Source | Usage |
| --- | --- | --- | --- |
| Display / Brand | `Chillax` (weights `200`–`700`, normal) | `src/app/fonts/Chillax-Variable.woff2` (`next/font/local`, `--font-chillax`) | Wordmark, landing hero, masked display statement, intake & pane headings, modal titles, readiness score |
| Body / UI | `Manrope` (weights `300`–`700`) | `next/font/google` (`--font-manrope`) | Body copy, buttons, badges, workspace controls, extracted fields, A/B/C options |
| Code / Data | `JetBrains Mono` (weights `400`–`600`) | `next/font/google` (`--font-jetbrains-mono`) | PII placeholders (`[PHONE_1]`), `brief.json` export, route/API references, model IDs |

- Display tracking stays between `-0.02em` and `-0.03em`.
- Numeric counters, masked counts, readiness percentages, and question ranks use `tabular-nums`.
- License note: `Chillax-FFL.txt` (ITF Free Font License v2.0) sits alongside `Chillax-Variable.woff2` inside `src/app/fonts/` (self-hosted, unmodified).

## Color Tokens (`src/app/globals.css`)

### Surfaces & Ink
| Token | Value | Role |
| --- | --- | --- |
| `--color-void` | `#0f1217` | Primary document ground |
| `--color-surface-muted` | `#151920` | Recessed client text field, sub-bar, drawer background |
| `--color-surface` | `#1b2029` | Interactive input & active row highlight |
| `--color-surface-elevated` | `#232934` | Popovers, progress track, disabled primary action |
| `--color-ink` | `#f1f3f5` | Primary text |
| `--color-ink-muted` | `#a8b1bd` | Secondary descriptions & labels |
| `--color-ink-subtle` | `#808998` | Tertiary metadata & placeholders |
| `--color-line` | `rgba(241, 243, 245, 0.11)` | Default hairline divider |
| `--color-line-strong` | `rgba(241, 243, 245, 0.22)` | Emphasized border / hover outline |
| `--color-accent` | `#eef0f3` | Primary pill CTA fill |
| `--color-accent-fg` | `#101318` | Primary pill CTA ink |

### Muted Semantic Status Palette (always color + icon + text label)
| Variant | Background | Foreground | Border | Icon |
| --- | --- | --- | --- | --- |
| `quote` (`Verified`) | `rgba(74, 166, 130, 0.14)` | `#93d6ba` | `rgba(147, 214, 186, 0.28)` | `CheckCircle` |
| `user_override` (`Confirmed by user`) | `rgba(128, 152, 214, 0.15)` | `#b8c9f2` | `rgba(184, 201, 242, 0.30)` | `UserCheck` |
| `ai_suggestion` (`AI Suggestion`) | `rgba(168, 148, 206, 0.14)` | `#cfc2e8` | `rgba(207, 194, 232, 0.28)` | `Sparkle` |
| `needs_review` (`Unverified`) | `rgba(212, 168, 92, 0.14)` | `#ebd09d` | `rgba(235, 208, 157, 0.30)` | `WarningCircle` |
| `demo_fallback` (`Demo fallback`) | `rgba(200, 206, 214, 0.10)` | `#d1d7df` | `rgba(209, 215, 223, 0.22)` | `Database` |
| `scope_clash` (`Scope-Clash`) | `rgba(214, 114, 108, 0.15)` | `#f0b5b1` | `rgba(240, 181, 177, 0.30)` | `Lightning` |

## Layout & Surface Architecture

- **`/` (Landing — Persuade):** Minimal fixed floating header (`BriefReady`, `Settings` popover), full `100dvh` monochrome canvas with solid bone-white `Start a brief →` pill CTA (no input form on `/`), below-the-fold display statement (`Zero guesswork.`), hairline-divided principle rows, and calm closing footer.
- **`/workspace` (Intake — Operate):** Centered `max-w-3xl` intake column with inline PII preview & `0 / 15,000` counter, soft tonal textarea, monochrome project-type radio pills, `Analyze brief →` + `Manual blank brief`, and quiet sample links.
- **`/workspace` & `/samples/[slug]` (Active 3-Pane Workspace — Operate):** Sleek sticky blurred utility bar + compact control strip, 3 open columns divided by `lg:divide-x lg:divide-line` with independent desktop pane scrolling (`html.workspace-scroll-lock`), responsive mobile `role="tablist"` (`< lg`), and `divide-y divide-line` rows instead of nested cards.
- **`/privacy` & `not-found`:** Centered `max-w-3xl` reading flow on the plain monochrome ground.

## Motion & Browser Surfaces

- Crisp 420ms `page-enter` fade/rise (`transform: none` at end state). All animations disable cleanly under `prefers-reduced-motion: reduce`.
- Custom dark scrollbars, themed `::selection`, `caret-color`, `color-scheme: dark`, and `text-underline-offset: 0.22em`.

## Asset Provenance

- `src/app/fonts/Chillax-Variable.woff2` (`55,640` bytes) — official Fontshare variable font (`wght` `200`–`700`) supplied by the user; license at `src/app/fonts/Chillax-FFL.txt`.
- `src/app/icon.svg` — existing stormy slate BriefReady icon mark (sage / amber / rose bars).
