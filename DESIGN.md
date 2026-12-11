# Workspace design

Inherit the existing `web/src/styles.css` dark palette, system fonts, blue primary action and 8px component radii. Operate mode: a user should be able to configure, run, inspect and hand off a search with obvious actions and costs.

Use one primary action per stage. Configuration sits beside a compact explanation. Search results use a comparable table; selecting a company opens a factual dossier. Historical records have a separate archive. No fabricated dashboards, volume forecasts or stock sample businesses.

Shared workspace styles live in `web/src/workspace.css`. Forms have visible labels, keyboard focus and responsive single-column layouts. Invalid, loading, queued, running, blocked, failed, cached and completed states are explicit. The generated contact sheet in `docs/design-references` is a composition reference; its sample industries and prices are not product facts.
