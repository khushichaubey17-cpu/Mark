"""MCP tools for the LeadOS bridge, added to Sellbird's own MCP server.

They call the bridge routes with the agent's token, like every built-in
tool, so Sellbird's agent policy still applies: approving, sending and
resuming stay the user's, in the dashboard.
"""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

IMPORT_TIMEOUT = 180.0


def register(server, client_factory, guarded) -> None:
    @server.tool()
    async def leados_export(
        limit: Annotated[int, Field(ge=1, le=500, description="Companies per page")] = 50,
        offset: Annotated[int, Field(ge=0, description="Companies to skip")] = 0,
    ) -> dict:
        """Companies Sellbird holds, newest first, with their people, email checks
        (verified, risky, guess, invalid), Outbox counts and reply state. This is
        what Tanz LeadOS syncs into its foreign accounts."""
        return await guarded(lambda c: c.get(
            f"/api/leados/export?limit={int(limit)}&offset={int(offset)}"))

    @server.tool()
    async def leados_import(
        companies: Annotated[list[dict], Field(
            min_length=1, max_length=200,
            description=("Each: {ref, name, domain or website, location?, industry?, "
                         "phone?, description?, contacts?: [{name or first_name/last_name, "
                         "title?, email?}]}. ref is the LeadOS account id."))],
    ) -> dict:
        """Add companies (and any known contacts) from Tanz LeadOS. Sellbird then
        reads their sites, finds who decides, checks addresses and drafts email
        that waits for the user's approval. Sends nothing and spends nothing."""
        return await guarded(lambda c: c.post(
            "/api/leados/import", {"companies": companies}, timeout=IMPORT_TIMEOUT))
