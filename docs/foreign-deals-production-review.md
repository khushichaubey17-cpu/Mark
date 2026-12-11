# Foreign Deals implementation review

Reviewed Rohan's platform commit `0241f87` against the supplied Legion/Luna PRD and both research PDFs. There was no open pull request when this review started. Work is on `bug-fixes-legion-review`.

## Critical findings corrected

1. Production qualification bypassed research for URLs containing `~`, a supplied `mockVerification` flag, or test mode. Real Upwork links could be classified as verified without research. Removed the bypass. Test fixtures now use an injected server-side stage executor.
2. Discovery inserted hard-coded US and Indian companies, invented conversion/traffic findings, made-up budgets, and guessed `contact@` email addresses as live evidence. Removed these inserts. The migration quarantines known fixtures and preserves history.
3. Outreach marked messages sent without contacting any delivery service and promoted accounts to Engaged. Sending now returns an explicit unavailable response without changing delivery state. Previous fabricated sends become delivery-unconfirmed.
4. Account, dossier, run, outreach and cost endpoints lacked tenant checks. Provider changes lacked operator controls. Added tenant-scoped reads and mutation checks, including user membership in the tenant.
5. Provider switches and budgets were not connected to network calls. New discovery uses reservations under Postgres locks before each model/SERP stage. Unknown charges retain a reservation and are shown separately. Reservations are not an invoice guarantee.
6. The watcher hashed invented website text and queried a nonexistent `sourceId` SQL column. It now schedules idempotently and fetches bounded public pages with conditional headers, a real baseline, content diffs and retry backoff. Private addresses and redirects to them are blocked.
7. Settings suppression posted to a nonexistent outreach record and omitted the target. It now writes actual suppression records and blocks drafts, approvals and CRM assignment. Rejection no longer merely changes a decorative warmth label.
8. Analytics contained hard-coded pipeline values, qualification rates, bounce rates and calibration claims. Replaced these with stored opportunity/CRM cohort counts and real board stages.
9. New graph/control tables were omitted from backup and would be removed by cascading restore. They are now backed up and restored in dependency order; interrupted platform runs become failed rather than permanently running.
10. International runs executed inside HTTP requests and could outlive cancellation. Runs now use the existing durable jobs queue, saved progress/results, cooperative cancellation, worker ownership checks and explicit retry after charged failures.

## Live foreign-client workflow

1. Choose a market and candidate target in Discovery. Inspect the spend-reservation estimate.
2. The default discovery stage uses the configured grounded research model to find recent public external-vendor requests. Public intent feeds add candidates. Optional Bright Data SERP replaces that initial model-search stage when explicitly selected.
3. Reject stale, undated, low-budget, seller/employee-only and duplicate listings cheaply. Multiple HN phrases are searched separately with a recent-date filter.
4. Qualify a small parallel batch. Research must cite the original listing and confirm that the request is actionable before the opportunity becomes qualified. Undisclosed budgets and unknown buyer countries remain unknown.
5. Reuse unchanged 24-hour qualification and source verification. Save commercial strategy and manual outreach drafts. Repeated approval reuses an existing draft.
6. Review evidence and drafts. Assign the original verified Foreign Deal through the existing CRM handoff, which retains the CRM relationship and stage history.
7. Track real CRM outcomes. Public website monitoring records possible changes for review; keywords alone do not make an account Warm.

The existing local Luna/Gemini area-discovery flow remains available. India incorporation/opening discovery is unavailable until a real permitted source adapter is implemented. Browser, Unlocker, Hunter, residential proxies, Places and automated sending cannot be enabled as pretend integrations.

## Deployment

Run migration `20261109000000_platform_production_repairs.js` before starting this version. The existing container entrypoint runs migrations; deploy API and any standalone worker from the same revision. Keep the existing database volume and keys. No database reset is needed.

Additional settings, with defaults shown:

```dotenv
FOREIGN_DEALS_AUTO_SYNC=true
FOREIGN_DEALS_SYNC_INTERVAL_HOURS=24
FOREIGN_DEALS_QUALIFY_CONCURRENCY=3
FOREIGN_DEALS_RUN_BUDGET_USD=25
FOREIGN_DEALS_STAGE_RESERVE_USD=0.25
```

Use `FOREIGN_DEALS_AUTO_SYNC=false` for manual-only discovery. Automatic sync uses intent feeds plus grounded model search; it does not silently opt into Bright Data.

Optional Bright Data search needs `BRIGHTDATA_API_KEY` and `BRIGHTDATA_SERP_ZONE`, an enabled SERP provider in Settings, and the run's SERP option. These are server-side values. The adapter follows the [official request interface](https://docs.brightdata.com/api-reference/rest-api/serp/scrape-serp). No paid API call was made during this implementation.

Set `FOREIGN_DEALS_INPUT_USD_PER_MILLION`, `FOREIGN_DEALS_OUTPUT_USD_PER_MILLION` and `FOREIGN_DEALS_SEARCH_USD_PER_CALL` to the rate card for the selected models/tools. Unconfigured or missing telemetry is unpriced. A timeout may still be billed. The reservation allowance prevents new stages after estimated capacity is exhausted, but is not a guaranteed maximum upstream bill. Configure provider-side spending controls separately.

`OUTREACH_POSTAL_ADDRESS` must contain the real sender's address for generated email footers. Existing strategy copy still needs human review. Automated delivery remains disabled; use the reviewed draft and existing CRM for manual outreach.

## Validation and release limits

- Frontend production build and server module import checks passed during implementation; repeat after the final diff.
- Targeted non-database checks passed. Database cases require an explicit local `LEGION_TEST_DATABASE_URL` containing `test` in the database name. They cannot inherit a production URL.
- A read-only HN source check retrieved 58 dated public records, persisted zero rows and made zero model calls. Retrieval count is not qualified-buyer yield or a conversion benchmark.
- An isolated PostgreSQL runtime was unavailable on this machine. Migration execution, real SQL locking, restore, full API/worker behavior and live model/SERP qualification still require staging validation before a production rollout.
- The shared login/header identity mechanism remains inherited infrastructure. This is an internal operator workflow, not a completed public multi-tenant authentication system.
- Full ICP-first company audits, the India event engine, automated sender integration and jurisdiction-specific sending clearance are not complete roadmap features.

No measured conversion uplift or cost reduction percentage is claimed. Technical code quality and actual sales outcomes must be rated separately.
