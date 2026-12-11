# Rebuild the Tanz LeadOS web UI for a live demo

## Why this matters

We are demoing Tanz LeadOS live at a services market, in front of agencies and service businesses who would pay for it. The engine underneath is strong. It finds local businesses that are strong offline and nearly invisible online, and scores that gap deterministically. It checks whether a school or news house already has an app, drafts the opener and the WhatsApp message, and runs a pipeline where a lead reaches a rep's board only after a person approves it. The UI shows none of that. It reads like an internal admin tool.

Your job is to rebuild the frontend in `web/`. Within ten seconds of seeing it, someone at the booth should believe this is a million-dollar product, and they should keep believing it as we click through. Every feature that works today must still work.

## What you're working with

- `web/` uses React 18, Vite 6 and react-router 6, with no UI library. All styling lives in one 367-line `src/styles.css` plus about 380 inline `style={{}}` objects spread across the pages.
- **Screens:**
  - Board: kanban, `pages/Board.jsx`
  - Review queues: `pages/Review.jsx`, with seven queues (Close this week, App pitch, Needs data, Unconfirmed, Review queue, Evidence & Warm Signals, Rejected)
  - Discovery: `pages/Discovery.jsx`, with the sweep builder, the live run, the Luna vs Gemini comparison and Engines A/B/C
  - Foreign Deals: `pages/ForeignDeals.jsx`, with the deal list and the dossier
  - Analytics: `pages/Analytics.jsx`
  - Settings: `pages/Settings.jsx`, with seven tabs
- **Components:**
  - `LeadDrawer`: the 1,250-line record view, with Brief, Research, Message, Activity, Score and Details tabs
  - `FastVerify`: keyboard-driven verification, one lead at a time
  - `FilterBar`: facet chips with counts
  - `ScoreBreakdown`
  - `DealPip`
- `src/api.js` is the only code that talks to the server. Treat it, and the server behind it, as a fixed contract.
- **Problems to fix along the way:**
  - Board's hero card hardcodes a white gradient onto the dark theme (`Board.jsx:78`), and Discovery's provider cards use `#fff` (`Discovery.jsx:289`).
  - Several files use `var(--border)`, which is not defined. The real token is `--line`.
  - The browser tab says "Sales Agent", and Foreign Deals is titled "Tanz LeadAI > Global Deal Intelligence Engine". Use one product name, Tanz LeadOS. The workspace name still comes from `app.tenant.name`.
  - Board shows internal planning copy, such as "Pilot North-Star: Win Tanz Corp's first international client…" and a hardcoded "20–40 US Target Opportunities". Neither may appear on a demo screen.
  - Navigation is a row of text links with no icons, no counts and no search.

## Non-negotiables

1. **Feature parity.** Before you design anything, read all of `web/src` and write `web/PARITY.md`. List every item below, then tick each one off once it works in the new UI. Nothing gets dropped because it was hard to style.
   - every screen, tab, button, filter, modal and toast
   - every empty, error and loading state
   - every URL param, such as `/review?queue=apps&category=…` and `/settings?tab=System`
   - every keyboard shortcut. FastVerify has Enter to save, Esc to close, Alt+X to reject, Alt+S to skip, and Alt+M.
   - every tooltip that explains a number
   - every guard
2. **Leave the server alone.** Don't touch `server/`, the database, or the endpoint signatures in `api.js`. The working tree has uncommitted server changes. Leave them as they are. Keep the AbortSignal usage, which stops a late response from overwriting a newer one.
3. **Keep the product's rules visible. They are the selling point.**
   - Opportunity, Confidence and Deal readiness are three separate numbers. Never average them or merge them into one "score".
   - A lead under 60% confidence cannot be assigned.
   - Nothing reaches a board until a team lead approves it.
   - The discovery-source badge stays honest ("AI recall – unverified", "Mock data").
   - The storage warning banner stays impossible to miss.

   Restyle the explanations (tooltips, blurbs, "held back by" reasons), but don't delete them.
4. **No fake data.** Don't hardcode metrics or invent logos and testimonials. Every number on screen comes from the API. A section with no data gets a well-designed empty state that says what to do next.

## Design direction

Dark-first, with Linear's precision and Attio's record depth. Calm, dense and fast. It should look expensive because it is restrained. Avoid neon, glassmorphism overload and anything that looks like a generic admin template.

**References.** These come from Mobbin. Screenshots are in `web/design-refs/`; study them before you start. If that folder is empty, work from these descriptions:

- **Attio:** sales pipeline kanban, company/contact table, company activity timeline with expanded details. Model the lead drawer and the queues on these.
- **Linear:** dark issue list, kanban with filters, keyboard-first everything, ⌘K. Model the shell, the board and the overall speed on these.
- **Clay:** dense data table with per-cell enrichment status. Model the enrichment states on this: Maps lookup, social search and app check, each going queued → running → done.
- **Vercel:** analytics dashboard, monochrome with one accent, Geist type. Model Analytics on this.
- **Mercury:** calm, finance-grade numbers and chart hover tooltips. Model money (₹ amounts, package prices) and the charts on this.
- **Raycast:** the feel of the command palette.

**Build the design system first, in `src/ui/`, then the screens.**

- **Tokens, as CSS variables:**
  - layered surfaces (bg → panel → raised → overlay), near-black with a hint of blue rather than flat grey
  - hairline borders
  - one signature accent
  - semantic colors for hot/warm/cold and for won/lost
  - radii, and spacing on a 4px scale
  - shadows, for overlays only
  - motion durations and easings
- **A light theme as well, toggled from the user menu.** Booth screens and projectors wash out low-contrast dark greys, so check both themes at WCAG AA contrast.
- **Type:** Inter or Geist, with tight display headings. Use Geist Mono or JetBrains Mono for ids and numbers, and `font-variant-numeric: tabular-nums` wherever numbers need to line up.
- **Primitives:**
  - Button, IconButton, Input, Select/Combobox, SegmentedControl, Tabs
  - Badge, Tooltip, Popover, Dialog, Sheet, Toast
  - Table, Skeleton, EmptyState, Kbd, Avatar
  - ScoreRing (a 0–100 ring in the band color), Meter, Sparkline, StatTile

  Use them everywhere. When you're done, no inline style objects should be setting layout or color.
- **Icons:** lucide-react, with one size and one stroke width throughout.

## Screen by screen

**App shell.**
- A collapsible left sidebar with icons, section groups and live counts. The queue counts come from the existing `leadCount` calls.
- A top bar with:
  - a breadcrumb
  - the discovery-source pill, which pulses softly while a sweep is running
  - an avatar menu holding "acting as" (it replaces the bare `<select>`) and the theme toggle
- A ⌘K command palette, built with cmdk. It can jump to any page or queue, find a lead by name and open its drawer, start a sweep, and toggle the theme.
- `?` opens a sheet listing the keyboard shortcuts.

**Overview (new; becomes `/`).** This is the demo's opening shot. Build it only from existing endpoints: `funnel`, `due`, `board`, `leadCount`, `foreignDealsMetrics` and `listRuns`. It shows:
- the funnel from discovered to won
- the top of the Close this week list, with each lead's opening line
- what's overdue
- recent sweeps

`/board` keeps working as it does today.

**Board.** A Linear/Attio-style kanban.
- Each card shows the name, category and locality, the three scores in compact form (DealPip readable at a glance), the top gaps, the owner's avatar and an overdue state.
- Dragging lifts the card with a shadow and settles it with a spring. Allowed and blocked drop targets are clearly marked; the blocked state exists today, so keep it.
- Closing a lead as won or lost still opens the dialog that asks for the details. A won close gets one small, tasteful celebration.

**Review queues.**
- A segmented control across the top, with a count for each queue.
- The queue blurb as a one-line subtitle, with "more" to expand it.
- FilterBar as facet chips that show counts.
- A dense table or list, virtualized because queues load 400 rows. In the hot queue, each lead's opening line sits under its name. Rows show actions on hover.
- Multi-select with a floating bulk-action bar: approve, assign, Maps lookup, social search and app check. The rules stay the same as today, and bulk approval stays off for Evidence & Warm Signals.
- FastVerify becomes a focused full-screen mode with a progress bar, visible Kbd hints and the same shortcuts.

**Lead drawer.** This is the money shot; spend the most care here. It is a wide side sheet.
- **Header:** Attio-style, with name, category, locality, owner, stage and actions. Below it, three ScoreRings sit side by side: Opportunity, Confidence and Deal readiness. Each animates in once, and each has its own breakdown on hover.
- **Brief:** "the one-liner" as a pull-quote, then what to sell them with the package and price. The opener and the expected objection are cards with copy buttons.
- **Message:** the WhatsApp draft as a chat-bubble preview, with copy and open-in-WhatsApp.
- **Research:** the evidence, with sources shown as favicon chips.
- **Activity:** a timeline.
- **Score:** ScoreBreakdown as stacked bars showing each signal's points.
- **Details:** clean key-value groups, with the website audit and social presence as status lists.
- **Enrichment buttons** show queued → running → done inline.

**Discovery.**
- The sweep builder becomes a stepper: 1 Area → 2 What you sell → Review & run. It shows a live cost and request estimate from `estimate`.
- The live run view has counters that tick up as the run progresses.
- The Luna vs Gemini comparison becomes an overlap visual (found by both, only by Luna, only by Gemini) instead of prose.
- Engines A, B and C are three cards, each with its own list of results.
- Sweep history is a table.

**Foreign Deals.**
- Deal cards show country, platform, service, score and freshness. The filters sit in a toolbar.
- The dossier opens as a sheet with Overview, Strategy and Audit tabs:
  - the 100-point rubric as bars
  - the cold email and the cover letter rendered like documents, with copy buttons
  - objections as battlecards
  - token cost as a small table

**Analytics.** In the style of Vercel and Mercury.
- **Panels:**
  - the funnel
  - conversion by score band
  - which score component predicts a close
  - loss reasons
  - the reps leaderboard
  - categories
  - the source × service cohort matrix as a heatmap
  - the overdue list
- **Charts:** lightweight SVG components, or a chart library lazy-loaded into this route only. They need hover tooltips and tabular numbers.

**Settings.** A left sub-nav for the seven tabs.
- **Scoring:** weights as labelled number inputs, keeping the hint text.
- **Team, Packages, Services, Providers and Jurisdictions:** clean tables with inline edit.
- **System:** storage status and the backup list. Restore sits in a clearly marked danger zone with a typed confirmation; the API already requires `confirm=replace-everything`.

**Every screen** gets skeletons instead of spinners, designed empty and error states (including the "Cannot reach the API" screen), and restyled toasts with icons.

## Motion

Purposeful and quick:
- 150–250ms, animating only transform and opacity
- springs for drag and for sheets
- at most one staggered entrance per page
- numbers count up once, on first load

Respect `prefers-reduced-motion`. Nothing should ever feel slower than the old UI.

## Performance budget

- **Code splitting:** split by route with `React.lazy`. Initial JS stays under about 180 KB gzipped; report the number `vite build` prints.
- **Long lists:** virtualize them with @tanstack/react-virtual.
- **Fonts:** self-host or preload them with `font-display: swap`.
- **Layout shift:** none when data arrives. Size each skeleton like the content it stands in for.
- **Smoothness:** 60fps interactions on a mid-range laptop, and no animation on scroll-heavy lists.
- **Lighthouse on `vite preview`:** performance at least 90, accessibility at least 95.
- **Stack:**
  - Tailwind CSS v4, or CSS modules over the tokens. Your call, but pick one system.
  - Radix primitives for dialog, popover, tooltip, tabs and dropdown
  - cmdk
  - lucide-react
  - motion (framer-motion)

  Add nothing else without writing the reason in `PARITY.md`.

## Accessibility

- Everything is reachable by keyboard, with visible focus rings.
- Custom controls carry ARIA; Radix provides most of this.
- Both themes meet AA contrast.
- A tooltip is never the only place critical information lives.

## How to work

1. Read all of `web/src` and write `PARITY.md`.
2. Create a branch named `ui-rebuild`, and work only inside `web/`.
3. Build the tokens and primitives. Add a `/dev/ui` route that shows every primitive in both themes, and keep it out of the production nav.
4. Build the shell and ⌘K. Then build the screens in demo order: Overview, Lead drawer, Review queues, Board, Discovery, Foreign Deals, Analytics, Settings.
5. Test against a throwaway database, never the real one:
   - Run `docker compose up -d`.
   - Point `DATABASE_URL` at a fresh database name.
   - Set `DISCOVERY_SOURCE=mock` and leave the Gemini key blank, so leads and AI output are synthetic and free.
   - Run `npm run setup` in `server/`, then run a few sweeps so every screen has data.

   Click through every item in `PARITY.md`. If you have a browser tool, capture each screen at 1280, 1440 and 1920 widths, in both themes, into `web/design-refs/after/`.
6. `npm run build` passes with no warnings. Commit on the branch. Don't push or merge; I'll review first.

## Done means

- Every item in `PARITY.md` is ticked.
- The build passes within the budget.
- The screenshots are captured.
- You've written a short summary covering what changed, what you would do next, and anything you couldn't keep, with the reason.
