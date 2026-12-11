# Qualification and continuation

Approved direction: retain existing discovery, research, CRM and dual providers. No subagents or browser control. Empty optional filters mean any. Keep budget limits and human outreach approval.

1. Add a pure qualification gate in `server/src/lib/opportunities/qualification.js`. Require fetched, verbatim evidence of a material service-specific need, handle present/absent/unknown capability, and retain watchlist/investigation results. Update the existing assessment schema, cache version and dossier; do not add model calls.
2. Update configuration, discovery and executor for global/empty filters, targets up to 100 through batches of 25, and explicit additional-results requests. Feed compact known-company exclusions into discovery and check existing identities before research. Preserve explicit rechecks and cached assessment reuse.
3. Expand workspace-specific ICP templates, add one-more/additional-target controls and disclose ceilings versus guaranteed yield. Validate qualification gates and continuation/empty-filter behavior with focused isolated checks, run the web build, commit and open a PR on the latest main.
