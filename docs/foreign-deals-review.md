# Foreign Deals review and fixes

Reviewed baseline a481f93 against TL-SALES-FOREIGN-001 and the supplied PDF.

## Fixed

- Tenant isolation on dossier reads, re-scoring, assignment, deduplication and cost totals.
- Assignment locks the opportunity, reuses its CRM lead on retries, rejects unverified deals, and excludes inactive users. CRM stage changes update the foreign deal.
- Forward migration preserves history, recovers existing CRM links, and removes false legacy verification timestamps.
- Foreign deals, strategies and audit logs are now backed up and restored. Automatic backups also cover databases containing only foreign deals.
- Re-scoring updates existing records; changed requirements invalidate cached assessments. Unchanged assessments are reused for 24 hours.
- Scores are bounded per dimension and always recomputed as a sum. Model failures remain pending review.
- Promising candidates require a live search with a citation to the original listing before publication as qualified. Research evidence is retained and shown in the dossier. This adds a research call for promising candidates.
- TED uses active/recent notices, parses publication dates and language-specific links. SAM.gov uses the required from/to date format. Retired Upwork RSS feeds are no longer polled by default.
- Missing/invalid publication dates are not invented; estimated hourly budgets stay estimates. Model responses cannot rewrite source budgets, currency or country.
- Manual sync uses the existing PostgreSQL queue and is polled by the UI. Duplicate scheduled/manual jobs are coalesced across processes. Removed unused Redis/BullMQ infrastructure.
- Source failures reach the run summary. The rejected/all/pending views no longer hide records behind the default score filter.
- Costs use reported token counts and optional configured rates; unknown research/tool charges are explicitly unpriced. USD pipeline totals exclude other currencies. Estimated budgets are not booked as won revenue.
- The weekly digest includes all verified open opportunities rather than silently limiting output to three.
- Fallback sales copy no longer invents past projects, performance guarantees or contractual promises.

## Remaining product scope

The original goal is broader than this bug-fix patch: automatic weekly report delivery, exceptional-deal notifications, configurable service/market discovery, hidden-demand discovery, and source-attributed conversation/proposal/revenue reporting still need implementation. Source verification can leave candidates pending when a listing cannot be accessed/cited. No conversion or quality improvement percentage has been measured.

## Validation

Before the request to skip tests: the baseline frontend built, 7 unit tests passed, and 5 baseline service tests passed in isolated PostgreSQL-compatible storage. Isolated review probes reproduced tenant leakage, duplicate assignment, no-op re-scoring, false qualification, wrong TED metadata, and estimate/fact confusion.

No tests or builds were run after the fixes, per explicit request. The legacy tests asserting heuristic-only qualification and a three-deal report have not been updated; their assumptions conflict with the corrected behavior. Code was reviewed as a static diff. No production sweep, deployment or outreach was performed.

Deployment applies the additive 20261105000100 migration through the existing bootstrap. No new API key or Redis is required; research uses the existing configured OpenAI/Gemini search provider. Optional FOREIGN_DEALS_INPUT_USD_PER_MILLION and FOREIGN_DEALS_OUTPUT_USD_PER_MILLION configure token estimates for that model; search/tool charges remain unpriced.

## Merge with current main

Combined main's web intent connectors, author/company metadata, enrichment trace, direct-message strategy fields, platform filters and port 8778 with this branch's tenant isolation, source verification, bounded scoring, safe fallback copy, backup support and PostgreSQL job queue. Government adapters remain opt-in, and retired Upwork RSS endpoints remain disabled by default. Re-scoring preserves the new social and contact metadata. Redis/BullMQ startup code stays removed because ingestion uses the existing durable queue.

Conflict resolution was checked statically for syntax and unresolved markers. No tests, production sweeps or deployment were run during the merge.
