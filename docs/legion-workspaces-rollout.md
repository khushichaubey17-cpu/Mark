# Connected discovery workspaces

## What ships

The original local Discovery, Board, assignments, website audits, Review Queue and historical data remain. `/foreign-deals` is the new ICP/intent workspace, `/india-monitor` configures Indian event discovery, and `/monitoring` manages recurring searches and company watchlists. Historical Foreign Deals records remain at `/foreign-deals/archive`.

Foreign discovery runs enabled Luna and Gemini contributors independently. Both lanes, matching companies and explicit buying signals, are included in their prompts. Deep mode adds a second coverage-aware pass and separate source research. Code deduplicates exact identities; Luna is called for ambiguous names only. Company domains have an additional database uniqueness safeguard for new workspace identities. Uncertain matches remain separate.

Crawlee orchestrates bounded, DNS-pinned public fetches. Cheerio extracts readable content, public mail/tel links and publisher dates. The existing website auditor supplies observations. Optional local Chromium is used only for JavaScript-only pages; optional managed Unlocker and self-hosted Crawl4AI are separate, disabled controls. No CAPTCHA-solving service, image-based CAPTCHA solver, credentialed scraping or automated form submission is installed.

Terra Low produces qualification, brief and draft message together, in batches of at most ten accounts. Terra Medium does additional web research in Deep mode. Luna uses Max for discovery and ambiguous identity resolution. Gemini retains the configured model cascade, per-model cooldowns, jitter and bounded delayed retry. One failed provider does not discard another's findings.

Discovery findings are saved before optional research, so an exhausted allowance or provider failure does not erase the run. A discovered company is not automatically a qualified buyer. Unknown budgets, reviews and contacts stay unknown. Warm requires a current publisher date and a verbatim buyer quotation found in fetched content. Human-approved CRM assignment is idempotent and retains the account's link to its existing lead. Existing outreach outcomes remain on the Board; first-contact sending is not automated.

## Configuration

Keep existing database, login, OpenAI, Gemini and local Discovery settings. New defaults work without another hosted service:

```dotenv
LEGION_LUNA_MODEL=gpt-6-luna
LEGION_RESEARCH_MODEL=gpt-6.1-terra
LEGION_MODEL_RESERVE_USD=0.25
USD_INR_ESTIMATE=90
LEGION_MODEL_RATE_CARD={}
LEGION_ENABLE_LEGACY_AUTOSYNC=false
FOREIGN_DEALS_AUTO_SYNC=false
```

The INR conversion is an editable planning assumption, not a live FX quote. The legacy global scanner is separately opt-in; recurring scans should be configured in Monitoring Station.

Optional credentials/configuration:

```dotenv
BRIGHTDATA_API_KEY=
BRIGHTDATA_SERP_ZONE=serp_api1
BRIGHTDATA_UNLOCKER_ZONE=
HUNTER_API_KEY=
BRIGHTDATA_SERP_USD_PER_REQUEST=0.0015
BRIGHTDATA_UNLOCKER_USD_PER_REQUEST=0.0015
HUNTER_LOOKUP_RESERVE_USD=0.10
# HUNTER_USD_PER_CREDIT=
CRAWL4AI_URL=
CRAWL4AI_API_TOKEN=
PLAYWRIGHT_EXECUTABLE_PATH=
```

Local Windows user variables do not configure a remote container. Put credentials in the deployment environment privately. No secrets belong in committed files. Paid adapters start disabled in Settings and unselected on new searches. An admin must enable the adapter in Settings, then the operator selects it for that search. Off means no requests to it, including queued stages after a switch changes. Existing in-flight work can still complete.

Model rate cards are optional JSON keyed by the exact model ID, with numeric `input` and `output` USD per million tokens and `search` USD per search-tool call. Populate these from your current provider contract. Missing telemetry or prices leave the charge visibly unpriced with its reservation retained. Existing generic Foreign Deals price settings do not incorrectly price Luna and Gemini at a single shared rate.

## Monitoring and costs

Save an ICP or India search, choose Create monitor, configure five-field cron and an IANA timezone, inspect the next three runs, set rolling 24-hour/30-day allowances and select actions. A company or up to twelve selected companies can become a watchlist. Monitors capture configuration snapshots; editing a saved ICP does not silently change an active monitor. Edit the monitor explicitly.

Runs use the existing PostgreSQL worker and scheduler; no Redis or extra service is needed. Schedule ticks coalesce while a run is active. Pause stops queued/new stages. Provider, run, workspace and monitor reservations are checked transactionally. Budget exhaustion pauses the monitor. A worker interruption does not automatically replay a charged workspace run.

Normal manual runs can reuse website evidence for 24 hours. Scheduled monitors re-fetch evidence; identical facts/configuration can reuse the previous assessment. Refresh evidence explicitly bypasses the research cache. Old research is retained as audit history. Shared model prefixes are stable and provider-reported cached token counts are logged.

Cost displays distinguish reference estimates, reservations, explicit request rejections and uncertain charges. Reservations limit starting new work; they are not a guaranteed upstream invoice ceiling. Per-company exposure includes direct stages and equal allocation of batch stages; shared discovery stays in the run ledger. No fabricated cost-per-conversion or quality uplift is claimed.

## India source availability

Company announcements/local news, search-indexed official notices and optional indexed CPPP/GeM procurement are available through the selected search providers. These are not direct live registry feeds. MCA licensed registration data is explicitly unavailable until a legitimate dataset/API is integrated. A newly incorporated company is not assumed to be opening or buying. CAPTCHA-only portals, unavailable feeds and unconfigured providers are never labeled Live.

## Deployment and first use

1. Download the existing database backup. Deploy the branch through normal PR review; do not reset or reseed production. The existing container bootstrap runs additive migrations.
2. Verify the environment keys privately and leave optional paid providers off initially. Chromium/Crawl4AI are not bundled services; enable them only after installing/configuring their runtimes.
3. In Foreign Deals, choose a template, edit the countries, industry, services, signals and exclusions, then save the ICP. For a first manual check use Quick, two accounts, and a small allowance. The UI explains any reservation stop.
4. Inspect provider contributions, activity, sources, source dates, the dossier and contact confidence. Approve and assign only a suitable prospect. It appears on the existing Board without duplicate assignment.
5. Create recurring monitors only after the manual search is useful. Choose notification/review/draft actions. No email is sent automatically.

## Verification on 2026-11-09

- Production web build passed. No browser control, rendered UI inspection or subagents used, as requested.
- Disposable PGlite/PostgreSQL-protocol checks cover fresh migrations, saved-search version conflicts, cron timezone, durable enqueue, optional providers off, reservation blocking, pause/resume, monitor idempotency, tenant isolation, complete executor, evidence/contact persistence, repeated-run caching and idempotent CRM assignment. Backup/restore includes the new tables and event creation works afterwards. PGlite does not prove all multi-process production lock behavior.
- Existing local dual-discovery and Gemini cascade checks: 24 passed.
- Small live combined check: Luna returned two source-supported findings. Gemini hit HTTP 429 in its cascade. The first run exposed reservation starvation and an input/JSON-mode rejection. Both were fixed: assessment headroom, explicit-rejection accounting, preserved unfinished findings, JSON instruction in input and streaming for long Max calls. Discovery was not repeated merely to inflate a pass count.
- Focused live assessment after the fix: one real clinic website, Terra returned a Cold 40/100 prospect, zero qualified buyers, 2,533 input and 346 output tokens. A separate tiny Terra transport diagnostic used 36 total tokens. No claim of conversion improvement follows from these checks.
- During this implementation the smoke checks made zero Hunter or Bright Data requests. Their preceding credential checks in this chat used one Bright Data search and one Hunter credit. No outreach, production sweep or production database writes were performed.

Gemini needs usable project/model quota before a live dual-provider yield comparison can pass. Optional Unlocker, Chromium and Crawl4AI were not live-tested without their configured runtimes. Review the real first-run output after deployment; this is not an externally certified production security or conversion audit. The existing shared-login/acting-user model remains an internal-team trust boundary.


## Picker and provider-cache follow-up

Countries, industries, services, company sizes, signals and exclusions support searchable, one-click selections and custom entries. Common target countries precede the alphabetical catalogue; their order is a starting point, not a willingness-to-pay ranking.

Cached input tokens are recorded in the usage ledger. The rate card also accepts `cachedInput` and `cacheWrite` in USD per million tokens. Cache reads/writes are subtracted from total input before their separate rates are applied. If cached-input pricing is omitted, input is conservatively estimated at the regular rate. Reported writes without a configured write price remain unpriced. Use the write price for the actual retention tier; a 12-hour write can have a different price from a short-lived write. No retention tier is requested by this change.

Example reference token rates supplied by the operator (verify against the account contract):

```dotenv
LEGION_MODEL_RATE_CARD={"gpt-6-luna":{"input":0.10,"output":0.50,"cachedInput":0.01},"gpt-6.1-terra":{"input":1.00,"output":5.00,"cachedInput":0.05}}
```

This example does not price search tools or cache writes. Add verified `search` USD per tool call and `cacheWrite` per million write tokens when applicable. Missing prices or telemetry retain reservations and are shown as unknown spend, not as a bill.

Qualification prompts keep stable instructions and ICP settings before changing company evidence and exclude irrelevant UI/budget flags. Provider prompt-cache hits remain subject to model support, exact shared prefixes, minimum prompt size and expiration. This does not cache whole responses or eliminate output/search costs. Existing website evidence reuse (24 hours) and matching-assessment reuse remain separate controls. A first run need not have any provider-cache hits.


## Qualification, services and additional results

- Qualification separates business fit, demonstrated service need and explicit buying intent. A fetched verbatim quote, exact source URL, material service relevance and an absent solution or evidenced existing-solution gap are required for an outreach candidate. Unknown detection, expansion alone and metadata defects do not qualify. Existing detected booking capabilities override an unsupported claim of absence. Legacy results stay stored; reassess them to apply the new gates. Historical audits remain intact. The assessment cache contract is versioned.
- Watchlist, needs-investigation and not-fit results remain visible. Unqualified recommendations and draft messages are withheld. Recommendations include concrete deliverables and a clearly labeled business-benefit hypothesis, with no invented revenue claims.
- A hierarchical service selector supports group-wide selection and individual tasks across websites, apps, e-commerce, AI/voice agents, automation, social media, WhatsApp/business messaging, search/ads, design and infrastructure. Custom services remain supported. Empty service selection allows any relevant service from the catalogue. This capability catalogue is editable configuration, not evidence that any prospect needs those services.
- Empty optional country, industry, company-size, signal and exclusion lists do not impose those filters. India workspace remains India-only; empty India source selection includes available source adapters, never unavailable MCA data. Zero project value means no minimum.
- New-company discovery is the default. Existing tenant-owned companies are supplied as compact exclusions and checked again before research. Turn off the new-company toggle for explicit revisits and cached reassessments. Other tenants' accounts are never used as exclusions.
- Request 1-100 new company candidates, including presets of 25, 50 and 100. This is the company count to assess, not the number of batches or a promise of qualified buyers. Each discovery request seeks up to 25 and subsequent passes know prior findings. Discovery continues toward the target until cancellation, limits, provider failure or three passes with no new companies. New/known identities and source support still require validation; downstream qualification can produce fewer outreach candidates. No results are invented to fill a target. More-results buttons prepare the next search for budget review rather than silently starting paid work.
- Run allowance is optional: null means no per-run cap. Workspace, monitor and provider caps still apply, as do cancellation and pause. Recurring monitors retain explicit finite daily/monthly limits. Migration `20261110130000_optional_run_allowance.js` preserves existing finite allowances and permits null on new runs. Initial estimates are not a prediction of the total number of discovery retries.

Verified with the production web build and isolated integration checks: existing booking protection, supported versus invented need quotes, empty filters, all service tasks surviving normalization, optional-run-cap persistence, repeat-search exclusion, unchanged recheck cache reuse, continuation to the requested company count, duplicate-only termination and existing workspace/monitor/budget/CRM/backup behavior. No live provider calls or browser automation were used.


## Vertex Express API-key support

Use the same secret variable with one explicit backend switch:

```dotenv
GEMINI_BACKEND=vertex-express
GEMINI_API_KEY=YOUR_VERTEX_EXPRESS_API_KEY
```

Leave `GEMINI_BASE_URL` unset so the backend chooses `https://aiplatform.googleapis.com`. The adapter builds `/v1/publishers/google/models/MODEL:generateContent` and passes the key in `x-goog-api-key`. With `GEMINI_BACKEND=developer` (the default), existing AI Studio requests keep their current host and path. Model names, access, quotas, grounding/tool availability and pricing must be supported by the selected backend; no compatibility or reliability improvement is guaranteed. Existing model cascades and Luna remain unchanged.

Vertex Express does not run the Developer API model-list key probe. Authentication remains unknown until actual model traffic validates or rejects it; no billable boot-time validation call is added. This is Express API-key support, not standard project/location Vertex with ADC or OAuth. The Google Cloud console screenshot alone does not identify which kind of key was generated. No live Vertex call has been made for this change.

Reference: https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/express-mode/api-reference
