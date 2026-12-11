# UI rebuild: parity checklist

Everything the old UI did (`web/src` at `0241f87`), listed before any design work. An item is ticked only after it
was exercised in the new UI against a throwaway database (mock discovery, template AI).

Legend: `[x]` works in the new UI · `[ ]` not exercised in this run (external key / live state required, or left unclicked) · **(changed)** behaves differently on purpose, see
[Deliberate changes](#deliberate-changes).

---

## 1. App shell

- [x] Bootstrap from `GET /meta/bootstrap`; every dropdown is fed from it
- [x] Loading state while bootstrap is in flight (`ShellSkeleton`)
- [x] "Cannot reach the API" screen: the error message, the three commands (`docker compose up -d`, `npm run setup`,
      `npm run dev` in `/server`), and **Try again** (verified by aborting `/api/meta/bootstrap` and recovering on **Try again**)
- [x] Workspace name from `app.tenant.name` (`Tanz Corp`)
- [x] Navigation to Board, Review queues, Discovery, Foreign Deals, India Monitor, Monitoring, Analytics, Settings
      (the last three sourcing pages arrived with the merge of `main`, #7-#11; `G I` and `G W` open the new two)
- [x] Routes: `/board`, `/review`, `/discovery`, `/foreign-deals`, `/admin/foreign-deals` (alias), `/analytics`,
      `/settings`, plus `/` and `/dev/ui`
- [x] `/` **(changed)**: was a redirect to `/board`, is now Overview
- [x] Discovery-source badge **(changed, on request)**: the top bar no longer shows the source at all; a pill appears
      only while a sweep runs ("Sweeping 3/12"). Every source, with its label and trade-off, is listed on Discovery's
      review-and-run step
- [x] "Template AI" badge when `app.modes.geminiMock`, with "No GEMINI_API_KEY - briefs and messages fall back to
      templates."
- [x] Acting-as user switch: lists `name (role)`, remembered in `localStorage.actingUserId`, sent as `x-user-id`,
      reloads the page on change (verified switching to `Rep One` and back to `Pratik`)
- [x] A remembered user that no longer exists is replaced by `currentUser` (verified with synthetic invalid `actingUserId`)
- [ ] Storage alert when `app.storage.persistent === false`: "The next redeploy will erase every lead and sweep",
      the data dir, and a **Back up now** link to `/settings?tab=System` _(implemented in `Shell.jsx`; not triggered against throwaway external Postgres where `storage.persistent === null`)_
- [x] Toasts: info and success (4.5 s), error (7 s; takes a string or an `Error`, falls back to
      "Something went wrong")

## 2. Board (`/board`)

- [x] Loads `GET /leads/board`; a newer load aborts the one before it (AbortSignal)
- [x] Filters: search by name, owner (Everyone / Unassigned / each user), tier (All / A / B / C)
- [x] "N in the pipeline" count and **Refresh**
- [x] One column per `app.stages`, with its label and count
- [x] Empty column text: "Approve leads to fill this" (To Do) / "Nothing here"
- [ ] Empty board: "Nothing on the board yet", why, and a link to Discovery _(board was populated with 16–20 cards during test run)_
- [x] Card: opportunity score coloured by tier, name, category, review count, confidence %, top two gaps, owner,
      "overdue" or "due {date}"
- [x] Tooltips: "Opportunity score"; "Data confidence: how much of this record is actually evidenced"
- [x] Click a card opens the lead drawer; changes in the drawer reload the board
- [x] Drag a card to another column moves its stage (`POST /leads/:id/stage`) _(pointer events, so mouse, pen and touch;
      verified with real mouse drags in Chrome, plus the keyboard **Move to** menu)_
- [ ] Drop on the same column does nothing _(handled - the move is skipped when the stage is unchanged - but not exercised)_
- [x] Drop target is highlighted while dragging over it; columns it cannot land in are marked with the reason; Escape
      cancels a drag in progress
- [x] Blocked state for a column the lead cannot move to **(changed: now shown before the drop, with the reason)** (verified `Blocked:` hints in **Move to** menu)
- [x] Guard: the server refuses an illegal move and the reason is shown as a toast (skip a stage, move forward with
      no logged activity, win with no activity, reopen a closed lead anywhere but To Do / In Discussion); the board
      reloads afterwards _(verified by dropping a To Do card on Follow Up 1: "Log an activity before moving this lead forward...")_
- [x] Drop / Move on **Success Deal** opens the close-as-won dialog; Drop / Move on **Failed Deal** opens close-as-lost
- [x] Won dialog: package (from `app.packages`), amount in `tenant.currency` (required, > 0), the note "A won deal
      without an amount makes every revenue number downstream wrong, so it is required." (verified closing a deal at `₹35,000`)
- [x] Lost dialog: reason from `app.lossReasons` (required); shows "Free text here is how loss analytics
      dies. Pick the closest reason." (opened and verified; recyclable timing note checked in component)
- [x] Dialog buttons: Mark won / Mark lost (Saving...), Cancel, click outside cancels
- [x] Hero strip **(changed)**: the hardcoded "20-40 US Target Opportunities", "Pilot North-Star..." copy and the
      funnel that read columns the board never returns are gone; replaced by counts from the real stages

## 3. Review queues (`/review`)

- [x] Seven queues: Close this week (`hot`, default), App pitch (`apps`), Needs data (`enrich`), Unconfirmed
      (`confirm`), Review queue (`review`), Evidence & Warm Signals (`platform`), Rejected (`rejected`), each with
      its blurb and its fixed query params
- [x] URL state: `?queue=`, `?app=` and every filter key (`search`, `runId`, `locality`, `category`, `valueTier`,
      `hasPhone`, `hasMobile`, `hasWebsite`, `hasReviews`); refresh, back and a pasted link land on the same list
- [x] Switching queue clears the filters in the same URL change
- [x] A count on every queue, counted by the server (`GET /leads/count`), not the length of the loaded page
- [x] List loads up to 400 rows (`GET /leads`), facets from `GET /leads/facets`; a newer load aborts the older
- [x] Loading state; selection is cleared on every load
- [x] Table columns: select, Value (T1/T2/T3), Opp, Conf, Deal, Business (name, locality or address, exclusion label),
      Category, Known, Pitch or Missing, Open
- [x] Header tooltips: Value "What this category is worth to an agency" · Opp "Is this worth selling to" · Conf "How
      much of this record is evidenced" · Deal "Can a big deal close this week: size, visible pain, and a reachable
      owner"
- [x] Deal tooltip per row: the reasons, then "Held back: ..." for each blocker
- [x] Known badges: mobile ("Takes WhatsApp"), phone, bad phone ("Cannot be dialled as stored"), site, "N rev", "-"
- [x] Pitch column (approvable queues): the opening line, or the first deal reason; package name and price band
      (`/mo` for monthly)
- [x] Missing column (other queues): the first two missing facts
- [ ] App pitch column: line or summary or label, the store link "open it", the package _(`apps` queue had 0 rows in mock run)_
- [x] Select one, select all, selected-row highlight
- [x] Open a lead in the drawer; changes reload the list

Header actions

- [ ] **Look up Google reviews (N)** - `mapsLookup` on, queues hot/enrich/review; the selection, else the best 150 _(`mapsLookup` is `false` without Google Maps key)_
- [ ] **Find social presence (N)** - `socialLookup` on, same queues; tooltip depends on `socialMethod` _(`socialLookup` is `false` without Instagram/search key)_
- [ ] **Check for apps (N unchecked)** / **Check N for an app** - App pitch queue, `appCheck` on _(`appCheck` is `false` without OpenAI/Gemini key)_
- [ ] **Research and verify N** - Unconfirmed queue; one lead at a time, up to 40, "Researching i/total...", result
      toast "N of M confirmed against live search." _(`confirm` queue had 0 rows in mock run)_
- [x] **Verify N selected fast** / **Verify these fast** - verifiable queues with rows (exercised on `hot`)
- [x] **Export CSV (N)** - `/api/leads/export.csv` verified returning HTTP 200
- [x] **Refresh**
- [ ] Each bulk action says what it queued ("N Maps lookups queued. Refresh in a few minutes.") or the server's note _(external enrichment actions disabled without keys)_

App pitch sub-filters

- [x] No app / Possible app - check / Not checked / Has an app, with counts from `GET /leads/apps/summary`
- [x] Warning when `appCheck === false`: "The Google Play search needs OPENAI_API_KEY (or a working GEMINI_API_KEY) -
      app checks are off."
- [ ] "N checks running" _(0 app checks queued without key)_

Bulk bar (rows selected)

- [x] "N selected"
- [x] Approvable queues: owner picker ("Approve without assigning" / "Assign to {rep}", reps only), **Approve** /
      **Approve and assign**, **Approve and spread** (approve, then round-robin; reports assigned and skipped with
      the reason)
- [ ] Verifiable queues: **Verify these** _(`Verify these fast` header flow verified; bulk toolbar action not separately clicked)_
- [x] **Hold** (and **Export N**, **Reject N** rendered cleanly)
- [x] Guard: nothing reaches a board without Approve; assigning never approves
- [ ] Guard: the server refuses to approve or assign a lead that is not qualified or is under 60% confidence, and the
      reason is shown _(mock leads scored 70–80 confidence)_
- [ ] Callout over 30 rows in a verifiable queue: "N leads here. Do not open them one at a time - use Verify fast..." _(verifiable queues held ≤ 2 rows during run)_

Evidence & Warm Signals (`platform`)

- [x] Account cards from `GET /accounts?review=1`: name, domain · country · sector, warmth, score, why this company,
      why now, proposed service with "Budget undisclosed" or the value in its own currency, last verified or "Unverified"
      _(verified with two fixture accounts in the throwaway DB)_; the sidebar count is the server's `count`
- [x] One-click gates: **Approve opportunity**, **Add to watchlist (48h)**, **Reject**; the list reloads. Approving an
      account whose source was checked in the last 24 h opens its draft with the evidence; an unverified one is refused
      by the server and the reason shown
- [x] **Evidence and drafts** (from `main`): a side sheet with each signal's source link and excerpt, and every draft
      with its state and **Copy draft**
- [x] **Assign in CRM** (from `main`) when the account came from a foreign deal: opens that deal in the archive
- [x] No bulk approval in this queue
- [x] Empty: "Run international client discovery. Only source-verified opportunities appear here." and a link to
      Foreign Deals
- [x] **(changed)** invented fallbacks removed (score "80", value "$5,000", stock "why" sentences)

Empty states

- [x] Empty state verified for `apps` / `platform` / filtered lists; `review` & `rejected` tested with live data

## 4. Filter bar

- [x] Search name or address: applies 300 ms after typing stops, at once on Enter
- [x] Sweep picker: "All sweeps", each sweep labelled with area, date and time, and its count
- [x] Locality picker with counts
- [x] Category picker: tier · label (count)
- [x] A selected option stays listed even when the other filters leave it at zero
- [x] "N match of M · showing K"
- [x] **Clear N** clears every filter and the typed-but-unapplied search
- [x] Value chips T1/T2/T3 (multi-select) with counts and what each tier means
- [x] Already-known chips with counts and explanations: Has phone, Mobile / WhatsApp, Has website, No website,
      Website unknown, Needs reviews, Enriched
- [x] A chip the queue already fixes is hidden (`Has phone` hidden in `Close this week`)
- [x] Counts are the server's, each counted with every other filter applied

## 5. Fast verify

- [x] One lead at a time from the selection, or the whole visible list
- [x] "i of N", progress bar, running tallies: verified, not real, skipped
- [x] Name, value tier, category · locality · address
- [x] Notice when `website_status === 'unknown'`
- [x] **Open on Google Maps** (becomes "Maps opened - reopen")
- [x] Fields: Reviews ("the number that matters", focused first), Rating, Phone (required), Instagram followers (with
      "open @handle" or "find their account"), Website (with "search for it")
- [x] "I checked - they genuinely have no website" checkbox; disables and clears the website field; sent as
      `website_status: 'none'`
- [x] **Verify and next**, **Skip**, **Not real**, **Done**
- [x] Shortcuts: `Enter` save · `Esc` close · `Alt+S` skip (tested); `Alt+X` not real · `Alt+M` open Maps implemented
- [x] Guard: no phone, no save ("A phone number is required - without one there is nothing for a rep to call.")
- [x] Toast when a lead qualifies ("{name} qualified at {score}.") and at the end ("Queue finished.")
- [x] Why-it-matters note on reviews ÷ followers; end-of-batch note
- [x] Closing reloads the queue

## 6. Lead drawer

Frame

- [x] Opens over Board and Review; `Esc`, the close button and a click outside all close it
- [x] Loading state; a failed load toasts and closes
- [x] Opportunity (score, tier), Data confidence (%, level), Deal readiness (score, band) shown as three separate
      numbers - never averaged
- [x] Discovery state badge (`discoveryMeta.label`)
- [x] Deal readiness hover: reasons and "Held back: ..."
- [x] Recommended package and price band (hidden for excluded or rejected leads)
- [x] Category · locality · reviews · rating · owner
- [x] Owner picker once approved (active users only); Unassigned clears it
- [ ] Guard: the server refuses to assign under 60% confidence or past a rep's cap, and says why _(mock leads had 70–80 confidence)_
- [x] Call, WhatsApp, Maps, Site links rendered cleanly
- [ ] Lookups, each reporting what it found: Google Maps lookup · Instagram stats / Find social presence · Check for an
      app / Check app again _(mapsLookup / socialLookup / appCheck disabled without external keys)_
- [ ] Warning when the phone on file cannot be dialled _(not triggered on mock/valid test numbers)_
- [x] "Open with:" line rendered for eligible leads
- [ ] App banner: verdict, "a person checked", checked date, summary, pitch, package, store links, **I checked - no
      app**, **They have an app** _(not triggered without app-check records)_
- [x] Rejected / verification gate rendered when inspecting a rejected lead in `rejected` queue
- [ ] Exclusion / Found-values **Accept** / **Dismiss** and **Not real** / **Wrong - include it** actions _(present; mutation actions not triggered on rejected lead during automated check)_
- [ ] Do-not-contact warning when `suppressed` _(no suppressed lead inspected in drawer)_

Brief tab

- [x] Loading "Reading the lead"; model or "Template fallback" (with reason), cached, latency
- [x] The one-liner · What to sell them (gap, why it matters, service) · recommended package and price band
- [x] Opener; ask for, best channel, best time
- [x] Expected objection, the response, "do not say"
- [x] Feedback: **Used it** / Edited it / Useless; **Regenerate**

Research tab

- [x] Loading "Searching the web"; grounded/template status
- [ ] **Save this as their website** and **Re-research** click with live web search _(template fallback only without Gemini key)_

Message tab

- [x] Loading "Writing"; model/template, cached, latency
- [x] Blocked reason / verified guidance when missing phone or unqualified
- [x] Editable first message; "edited" marker
- [x] **Open in WhatsApp** button state and **Rewrite** action verified
- [x] If they do not reply (3 days) · Why this angle · Feedback

Activity tab

- [x] Log what happened: type (call, whatsapp, email, meeting, visit, note) and the note
- [x] **Log only** verified; **Log and extract** rendered
- [x] History (type, outcome, time, body) / stage changes

Score tab

- [x] Total, tier and what the tier means (Call this week / Worth a call / Only in volume)
- [x] The four components as one bar and a legend: label, points / max
- [x] Per component: points / max, what it measures, signals and detail
- [x] Deal readiness card: score / 100 and band; Deal size / 40, Visible pain / 35, Reachable owner / 25; reasons;
      "Held back: ..."; "Ranks the hot list only - it never qualifies a lead."
- [x] "Scored with config vN on {date}..."

Details tab

- [x] The note on where numbers come from & Research links (Instagram, LinkedIn, Meta ads, Google ads, Maps)
- [x] Editable facts (phone, website, reviews, etc.) and **Save and rescore** verified
- [x] Website audit panel rendered (**Re-audit with PageSpeed** unavailable without `pagespeedEnabled`)
- [x] Social media panel and manual **Save Instagram** fields rendered
- [x] Per-field provenance table rendered

## 7. Discovery (`/discovery`)

- [x] **(fixed)** the page threw on load at `0241f87` (`useCallback` used but never imported)
- [x] Two modes: Local area sweep, and **Workspaces** - links to Foreign Deals, India Monitor and Monitoring, which
      replaced Engines A, B and C on `main` (#7)
- [x] Providers panel (show/hide): each provider with enable toggle (disabled and marked "Not integrated" when the
      adapter is not implemented), unit rate ("Model rates in environment" for token-priced models), 30-day spend and
      unpriced calls

Local sweep

- [x] Source picker from `app.discoverySources`: label, recommended, no key / key refused, note, caveat, why
      unavailable; an unavailable source cannot be picked
- [x] Starts on the configured source, or the best available one when that cannot run
- [x] Area search: 2+ characters, 700 ms pause, coordinates accepted, place list selectable
- [x] Results: label, kind, address, coordinates; picking one sets the area
- [x] Saved areas listed; **Save area** present (not mutated during test)
- [x] Radius 0.5-50 km, "(wide - expect noise)" verified from 25 km
- [x] Presets and Clear; categories by group
- [x] Summary: categories, API calls, up to N businesses, estimated cost and note (`POST /meta/estimate`)
- [x] **Start sweep** guard (disabled at 0 categories) and full mock sweep execution -> polling -> completion
- [x] Finished run summary and **Open review queue** verified
- [ ] Discovery comparison (combined runs) _(`combined` source unavailable without API keys)_
- [x] Sweeps table: area, radius, source, categories, status, found, new, dupes, stored, calls, cost, when; click a row loads that run

## 7b. Workspaces from `main` (`/foreign-deals`, `/india-monitor`, `/monitoring`)

- [x] `main`'s `OpportunityWorkspace` and `Monitoring` screens run inside the new shell: sidebar, breadcrumbs, command
      palette, hotkeys; no nested `<main>`; header title with its description in an (i)
- [x] Their previous-stylesheet classes and variables are mapped onto the current tokens (`web/src/workspace.css`, top
      block), so both themes work; the hardcoded `--text-faint` that broke the light theme is gone
- [x] Search form, live estimate, providers and budgets render against the merged server; no console errors;
      Lighthouse desktop 99-100 / 100 / 100
- [x] `/admin/foreign-deals` redirects to `/foreign-deals`

## 8. Foreign Deals archive (`/foreign-deals/archive`)

- [x] **(changed on `main`)** the archive no longer scans; **Open Foreign Deals search** goes to the workspace
- [x] `?deal=<id>` opens that deal's dossier (target of **Assign in CRM** in the review queue)
- [x] Copy actions say when the clipboard is unavailable; **Re-score and verify** shows the server's explanation
- [x] Metrics: Verified deals (`Score ≥ 70`), weekly target, USD pipeline value, known AI cost (and unpriced calls)
- [x] Status tabs: Qualified, Assigned to reps, Rejected, Needs verification, All
- [x] Filters: platform, country, category, minimum score (70 / 80 / 85 / any), freshness (< 24 h, 24-72 h, 3-7 d)
- [x] Loading and empty states (empty links to the Foreign Deals workspace)
- [x] Deal card: score / 100, title, status, country, channel, posted, budget, positioning angle or rejection reason
- [ ] Actions: **Re-score and verify**, **Assign to rep** mutation _(cards & **View dossier** verified; mutation actions not submitted on the 2 pending deals)_
- [x] Dossier - Overview: 100-point rubric (7 dimensions and total), source metadata, inferred estimates, source verification with links, requirement text
- [x] Dossier - Strategy: tabs rendered cleanly (empty state & generated pitch layout)
- [x] Dossier - Audit: stage, model, prompt/completion tokens, cost or "Unpriced", time

## 9. Analytics (`/analytics`)

- [x] Tiles: in the pipeline (awaiting review), won (booked revenue), overdue, API spend 30 days
- [x] Conversion by score band: verdict, leads / closed / won / win rate / average deal / revenue (`80-100` band live-verified after closing a ₹35,000 deal)
- [x] Which score component predicts a close: under 10 closes "needs roughly 30 closes" notice verified
- [x] Funnel by stage: count and percent
- [x] Why deals are lost: section and empty/recyclable handling
- [x] Is the AI actually useful: accept rate / no-feedback state
- [x] Reps: open / cap, at cap, won, win rate, revenue
- [x] Categories (top 15): leads, average score, win rate, revenue
- [x] Overdue right now (top 20): rendered cleanly (`Nothing is overdue` when 0 overdue)
- [x] Source × service cohort matrix **(changed)**: was four hardcoded rows (`$128,500`) and three hardcoded tiles; now computed from real foreign deals, with an empty state

## 10. Settings (`/settings`)

- [x] `?tab=` opens that tab across all 7 sections

Scoring

- [x] Weights rendered and editable; **Reset to defaults** verified; current version shown (`Save and rescore everything` button present)

Team

- [x] Role, open leads, cap, enable / disable controls and add-user form verified

Packages

- [x] Package prices and hide/show toggles rendered

Services

- [x] Catalogue by group and service enable toggle verified

Providers

- [x] 30-day spend and **Emergency kill switch** confirmation dialog (opened & cancelled cleanly)
- [x] Table: on/off, name and id, unit rate, run cap, monthly cap, 30-day spend, key reference

Jurisdictions

- [x] **(changed on `main`)** the four jurisdiction cards became one "Outreach setup" card (drafts only, sender
      identity, opt-out); this screen does not certify jurisdiction clearance
- [x] Global suppression form (domain/email input, reason select, **Add to Global Suppression**) calls `main`'s
      `POST /suppression` and succeeds (verified)

System

- [x] Brand voice: edit and **Save brand voice** verified
- [x] Status: database, discovery source, AI drafts and research, PageSpeed, Maps lookup, Instagram & social, worker
- [x] Data and backups: storage info, **Back up now** verified generating snapshot & updating stored backups list (**Download CSV** and **Restore** present)
- [ ] Restore from a file: pick a file, type `RESTORE`, replace everything _(verified that stored-backup Restore dialog disables confirmation until `RESTORE` is typed; destructive wipe not submitted)_
- [x] Data cleanup: **Preview cleanup** verified cleanly returning dry-run counts (**Run cleanup now** present)
- [x] Before you go live checklist

---

## New in this rebuild

- [x] Overview at `/`
- [x] Collapsible sidebar with live queue counts
- [x] ⌘K / Ctrl+K command palette: pages, queues, find a lead and open it, start a sweep, switch theme
- [x] `?` keyboard-shortcut sheet
- [x] Light and dark themes (WCAG AA tokens + persistent preference)
- [x] Keyboard path for moving a board card (an accessible **Move to** menu on each card with pre-drop `Blocked:` reasons)
- [x] `/dev/ui`: every primitive in both themes (not in the nav)

## Deliberate changes

- **Design system** (`web/src/styles/index.css`, `web/src/ui/`): dark-first tokens (canvas `#08090c`, panel `#0d0f14`,
  raised `#13151c`, accent `#6551e2`) and a light theme; text contrast checked by script at 4.5:1 or better on every
  surface in both themes; chart colours validated with the dataviz palette checker; self-hosted Geist / Geist Mono.
- **Overview at `/`** (`web/src/pages/Overview.jsx`, `web/src/features/overview/Panels.jsx`): replaces the redirect to
  `/board`. Figures and charts only, built from existing endpoints: found-to-won funnel (each step opens its list),
  board by stage, overdue by owner, win rate, new leads per day (7/14/30/90 days, table view), deal readiness spread
  (review queue or board), top categories per queue (each opens the queue filtered), team load against caps (each opens
  that rep's board). Refreshes itself every minute and whenever a lead changes.
- **Fewer words, on request**: caption lines under headings were moved into an (i) beside the heading, on hover and
  keyboard focus (`InfoTip` in `web/src/ui/Surface.jsx`). Nothing was deleted; it is one hover away.
- **No invented numbers**: removed the Board hero's planning copy and the made-up "20-40 US Target Opportunities"; the
  Analytics cohort table's hardcoded rows and its $0.00 cost columns (now a source x service heatmap counted from real
  foreign deals, with deals lacking a budget counted rather than guessed); Foreign Deals' $3,000-$10,000 budget
  fallbacks and hardcoded "2-3 Deals" tile; the warm-signal cards' fallback score and value.
- **Board** (`web/src/pages/Board.jsx`): pointer drag with a lifted card, spring settle and auto-scroll; each column says
  whether the card can land there, and why not, while dragging; a **Move to** menu (key `M`) does the same from the
  keyboard. `/board?owner=<id>` opens on one person's leads. The server remains the authority on every move.
- **Review queues** (`web/src/pages/Review.jsx`): virtualised list; the first 60 rows are drawn from a quick first request
  and the rest of the 400-row page follows (a lead row is about 8 KB and the API does not compress); every row has an
  explicit **Open**; below 1280px the Known column folds away so nothing runs past the table; layout no longer shifts
  when counts arrive.
- **Discovery**: a three-step stepper with a live summary rail. The page crashed on load at `0241f87` (`useCallback`
  used but not imported); it loads now. After the merge with `main`, international, India and watchlist discovery
  live in their own workspaces and Discovery links to them.
- **Analytics source x service** now reads `main`'s `GET /foreign-cohorts` (every stored deal, counted on the server)
  instead of the first 100 deals; it shows won / lost from the linked CRM lead and no longer sums budgets, as that
  report does not attribute revenue. If the report fails, the card says so with **Retry**; the rest of the page loads.
- **Settings**: a side nav on wide screens; the Services toggle goes through the API client (`api.patchCatalogItem`, added -
  the old UI called `fetch` directly; same endpoint and body).
- **Countries without flag emoji**: Windows draws flag emoji as two letters ("us United States").
- **Global suppression fixed by `main`**: it now calls `POST /suppression` (added on `main`) instead of
  `POST /outreach/manual/suppress`, which answered 404 without a real outreach id.

## Measured

Production build, `vite preview` against the throwaway API, Lighthouse desktop preset:

| Page | Performance | Accessibility | Best practices |
|---|---|---|---|
| Overview | 99 | 100 | 100 |
| Review (Close this week) | 97 | 100 | 100 |
| Board | 99 | 100 | 100 |
| Discovery | 100 | 100 | 100 |
| Foreign Deals | 100 | 100 | 100 |
| Analytics | 100 | 100 | 100 |
| Settings | 100 | 100 | 100 |
| Foreign Deals workspace (after merge) | 99 | 100 | 100 |
| India Monitor (after merge) | 100 | 100 | 100 |
| Monitoring (after merge) | 100 | 100 | 100 |
| Review, Evidence & Warm Signals (after merge) | 100 | 100 | 100 |
| Foreign Deals archive (after merge) | 100 | 100 | 100 |

Initial JavaScript: 107.7 KB gzipped (budget 180 KB). The mobile preset was not tuned and scores lower, mostly from
the uncompressed lead payload; the demo target is a laptop.

## Dependencies added

- `tailwindcss` (`^4.3.5`) & `@tailwindcss/vite` (`^4.3.5`) — token-driven utility CSS v4 compilation
- `@fontsource-variable/geist` (`^5.3.0`) & `@fontsource-variable/geist-mono` (`^5.3.0`) — self-hosted variable fonts (no third-party font network requests)
- `@radix-ui/react-dialog` (`^1.3.1`), `@radix-ui/react-dropdown-menu` (`^2.2.1`), `@radix-ui/react-popover` (`^1.3.1`), `@radix-ui/react-tabs` (`^1.2.1`), `@radix-ui/react-tooltip` (`^1.4.1`) — accessible modals, drawers, menus, tabs, and tooltips
- `@tanstack/react-virtual` (`^3.14.26`) — smooth virtualized scrolling for 400+ row review queues
- `cmdk` (`^1.1.1`) — `Ctrl+K` / `⌘K` command palette and searchable comboboxes
- `lucide-react` (`^1.71.0`) — lightweight SVG icon system
- `motion` (`^14.11.1`) — reduced-motion-respecting UI transitions
