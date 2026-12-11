# Legion: three connected workspaces

Status: approved by the user on 2026-11-09 and implemented on a separate feature branch. See `legion-workspaces-rollout.md` for the delivered scope, verification evidence, source availability and deployment limits. No production deployment or main-branch merge has been performed.

## Product contract

Preserve existing local Discovery, presets, Luna/Gemini combined discovery, website/pitch audits, Review Queue, Board, assignments, follow-ups, outcomes, backups and historical records. Replace the fragmented new discovery interfaces with India Monitor, Foreign Deals and Monitoring Station. Use the current application, PostgreSQL and worker; add no separate infrastructure by default.

Fixed search templates, industry lists and ICP presets are valid configuration. Sample businesses, fictional evidence and mock metrics must never enter production as discovered facts. The supplied UI images are layout references; their counts, forecasts and prices are illustrative.

## Immediate defects to address

- Repair stored source URLs containing serialized language maps. Select a valid English URL where available; validate on ingestion and rendering. An invalid source is an explicit disabled action, never an application-relative link.
- Separate publisher event/publication dates from first discovery, last fetch and last verification. Unknown dates remain unknown. A legacy notice must not become fresh because it was recently imported or re-scored.
- Separate records returned by this run from pre-existing history. Preserve legacy tenders in an archive and show why they are excluded; do not delete history or re-contact anyone.
- Explicitly exclude irrelevant equipment procurement and check vendor eligibility for enabled tenders. International government procurement is off by default unless selected in the ICP.
- Replace instant opaque re-score responses with queued operations and explicit outcomes: cheap rule rejected, cached assessment reused, AI researched, provider failed, or verification pending. The current re-score endpoint forces evaluation but a malformed source/date can reject before any model call.
- Remove unsupported budget fallbacks and stale pitch assertions from actionable views. Distinguish buyer-published budget, seller's minimum deal target and model estimate. Mark earlier unsupported claims as requiring review.
- Fix blank screens and clipboard/navigation errors with visible error states. Record build revision and run configuration so deployed behavior can be traced.

## Workspaces

### India Monitor

Configure states/cities, sectors, event types, time window and named Indian sources. Offer manual scan, save search, and create recurring monitor. Keep incorporated, opening soon, opened, expansion and procurement as separate event types. Vetted adapters must establish actual access, freshness and source terms before reporting Live. If a registry requires credentials or unavailable access, disclose that explicitly and keep it disabled. Do not substitute generated registrations.

### Foreign Deals

Persist versioned custom ICPs and reusable templates. Fields: countries, industries, company size, services to pitch, minimum desired project value/currency, exclusions, buying signals and optional procurement eligibility. Templates may be AI-suggested but are user-editable and never auto-activated.

Run both lanes: ICP-first discovers matching companies and audits their sites; intent-first discovers explicit requests/events and checks ICP fit. Neither lane requires the other to find a business first. An ICP-only account may be Cold; indirect timing signals may make it Pre-warm; Warm requires strong current evidence. Poor design alone is not proof of buying intent.

Quick/Balanced/Deep must change real source breadth, query coverage, page/research allowances and refresh behavior. User estimates are based on enabled adapters and configured rates, not invented lead forecasts. Results show company, why fit, why now, observed pain, suggested service, confidence, contact route, evidence date and cost. A side panel exposes the evidence and disagreements.

### Monitoring Station

Create monitors from an India saved search, a saved ICP, selected accounts or a company list. Save cron expression, IANA timezone, enabled sources/providers, depth, trigger rules, freshness windows, budget and actions. Preview upcoming run times. Provide draft/activate/pause/resume/run-now/edit, per-monitor history, failure reason and next scheduled execution.

Actions are configured individually: in-app notification, update existing account, record a signal, adjust warmth with evidence, run deeper research, create a draft, or push to human Review Queue. First-contact sending is a separate approval-controlled capability. Expired/disproved signals can lower warmth without erasing relationship history.

## Shared execution pipeline

Saved configuration -> preflight estimate -> durable run -> enabled discovery sources -> Luna and Gemini searches -> exact deduplication -> company identity resolution -> progressive crawl/extraction -> source-backed audit and fit/intent scoring -> shortlist -> optional contact enrichment/verification -> human review -> existing CRM -> outcome feedback.

Use Luna and Gemini as independent contributors where enabled. Share compact coverage/exclusion summaries for supplementary searches instead of copying every page into every prompt. Reuse the existing configured Gemini cascade, exponential cooldowns, jitter, Retry-After handling and model health. Authentication failures stop that provider; unsupported models are not retried as transient outages. One provider failing does not discard the other's valid results.

Use exact identifiers and database uniqueness for safe automatic deduplication. Luna resolves ambiguous identities, conflicting facts and possible matches using evidence. Persist merge decisions and original provenance; require review for uncertain matches and preserve manually confirmed fields. Keep companies, signals and commercial opportunities distinct so one company can have several events without duplicate CRM outreach.

Progressive fetch: permitted API/feed/direct HTTP first; Crawlee/Cheerio for crawl orchestration; local Playwright only for required JavaScript; optional enabled managed Unlocker/Browser or permitted proxy when justified. Crawl4AI can provide extraction where useful, not a duplicate mandatory crawl. Reuse existing website and pitch audits. Retain blocked/unknown as observable states rather than bypassing restrictions.

Hunter is an actual optional enrichment/verification adapter applied after shortlisting. Off means use source-backed published business contacts and manual channels. Turning it off must stop queued enrichment and retries. Provider state includes implemented/configured/healthy/enabled, capabilities, priority, rate card, run/monthly limits and fallback rules.

## Observable runs and costs

Persist run ID, configuration/ICP version, originating monitor, deployed revision, model/provider, stage transitions, candidate contribution, new versus existing results, exclusion reasons, cache reuse, retries, tokens, billable units and charge certainty. Show a simple activity timeline and a detailed provider ledger. Never claim research completed when only a cheap rule ran.

Use atomic reservations before paid work, bounded request/output/tool allowances, and global/per-provider/per-monitor/run budgets. Unknown charges retain a conservative reservation. If a paid operation cannot be bounded from configured pricing, require an explicit allowance rather than claiming a guaranteed invoice cap. Instant pause prevents new calls/actions; in-flight requests are reported separately.

## Delivery and regression protection

1. Characterize current workflows and data contracts. Repair links, dates, misleading statuses, action feedback and legacy-result mixing. Expose deployed revision.
2. Deliver one complete Foreign Deals slice: saved ICP -> both discovery providers -> real audits -> evidence -> optional contact verification -> human review -> existing CRM handoff. Reuse it as the common pipeline.
3. Add configurable Monitoring Station using the same run executor, with timezone scheduling, pause/retry/idempotency and actions.
4. Add live vetted India adapters and event-specific filters through that same executor. A source remains unavailable until its actual integration works.
5. Apply the supplied dark-theme layout references consistently; replace existing fragmented new UI routes with compatibility redirects. Keep old local Discovery and CRM routes available.
6. Validate on an isolated staging database and controlled provider allowance before rollout. Use feature flags, additive migrations, backup/restore checks and small reviewable PRs. Do not merge PR #6 as proof the full product is finished.

Acceptance examples:

- Existing local Luna/Gemini sweep and Gemini cascade still function; manual approval, rep assignment and CRM history remain intact.
- An ICP save/reload reproduces the search configuration and both lanes contribute source-backed candidates.
- Provider contribution and deduplication are visible; partial failure still yields valid results.
- An old TED record with a language-map URL opens a correct external URL after repair and is not shown as a fresh qualified buyer without evidence.
- A malformed source fails with a specific explanation and zero invented model activity.
- One account found in India, foreign discovery and monitoring retains one identity, several dated signals and no duplicate outreach.
- A monitor runs at the previewed timezone schedule, coalesces duplicate ticks and stops new work when paused or budget-exhausted.
- Hunter off produces zero Hunter calls; optional proxy off produces zero proxy calls.
- Reused research is marked cached. Changed evidence invalidates only affected assessments.
- An opportunity shows what to sell, why, when, source and contact confidence. Unsupported metrics and promises are absent.

No engineering score, guaranteed conversion improvement or completion date is inferred from this plan. Completion means the agreed workflows pass the acceptance checks with real staging evidence.
