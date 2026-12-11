"""Sellbird extension that connects it to Tanz LeadOS.

It extends Sellbird (AGPL-3.0-only), so this package is AGPL-3.0-only too.
LeadOS itself only talks to Sellbird over HTTP and is not part of it.

What it adds:
- POST /api/leados/import: companies and contacts from LeadOS.
- GET  /api/leados/export: what Sellbird knows about them, for LeadOS to sync.
- MCP tools leados_import and leados_export.
- A read-only inbox reader, so replies are read without marking anyone's
  mail as read (the mailbox is a person's real inbox).
- Send rules: cold email waits for a postal address (CAN-SPAM), and
  follow-ups wait while replies can't be read.
"""

from sellbird_leados import imap_readonly, mcp_tools, names, reply_guard, routes


def install(registry) -> None:
    # First, and fatal if it can't apply: never run with a reader that marks
    # the user's unread mail as read.
    imap_readonly.apply()
    registry.add_send_rule("leados.postal-address", reply_guard.hold_cold_email_without_postal_address)
    registry.add_send_rule("leados.replies-readable", reply_guard.hold_follow_ups_without_replies)
    registry.add_send_rule("leados.ui-text-names", names.cancel_ui_text_names)
    registry.add_tick_step("leados.ui-text-names", names.set_aside_ui_text_names)
    registry.add_router(routes.router)
    registry.add_agent_route("GET", r"/api/leados/export")
    registry.add_agent_route("POST", r"/api/leados/import")
    registry.add_mcp_tools("leados", mcp_tools.register)
