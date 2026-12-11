"""Set aside "people" that are really website buttons.

Sellbird reads team pages, and a button can parse as a name: "Play Video"
at a pediatric dentist came back as a prospect with a catch-all address.
The writer would then draft "Hi Play". This tick step runs every heartbeat
and moves such prospects from 'new' to 'lost' before the writer's next turn.
"""

from __future__ import annotations

import logging
import re

logger = logging.getLogger("sellbird_leados.names")

UI_TEXT = re.compile(
    r"^(play|watch) (the )?(video|now|our video)\b|^read (more|our)\b|^learn (more|about)\b"
    r"|^book (now|online|today|an appointment|appointment|a consultation)\b|^contact( us| our team)?$"
    r"|^click (here|to)\b|^view (more|all|details|profile|our)\b|^meet (the|our) (team|dentists|doctors|lawyers)\b"
    r"|^call (us|now|today)\b|^schedule (now|online|an?|your)\b|^request (an?|your)\b"
    r"|^get (started|directions|in touch|a quote)\b|^follow us\b|^sign (up|in)\b|^privacy policy\b"
    r"|^our (team|services|story|practice)\b|^find (us|out)\b|^see (more|all)\b|^visit (us|our)\b",
    re.IGNORECASE)


def looks_like_ui_text(first: str, last: str = "") -> bool:
    name = " ".join(f"{first or ''} {last or ''}".split())
    return bool(name) and bool(UI_TEXT.search(name))


async def set_aside_ui_text_names(ctx) -> None:
    """Set aside the prospect, and reject any draft the writer already made for it."""
    import aiosqlite

    state = ctx.state
    async with state._connect() as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
                "SELECT id, first_name, last_name, status FROM prospects "
                "WHERE status IN ('new', 'lost') AND (first_name != '' OR last_name != '')") as cur:
            rows = [dict(r) for r in await cur.fetchall()]
    for row in rows:
        if not looks_like_ui_text(row["first_name"], row["last_name"]):
            continue
        name = f"{row['first_name']} {row['last_name']}".strip()
        if row["status"] == "new":
            await state.update_prospect_status(row["id"], "lost")
            logger.info("Set aside %r: website text, not a person.", name)
        async with state._connect() as db:
            async with db.execute(
                    "SELECT id FROM outbox WHERE prospect_id = ? AND status = 'pending_review'",
                    (row["id"],)) as cur:
                drafts = [r[0] for r in await cur.fetchall()]
        for draft in drafts:
            await state.reject_outbox_item(draft)
            logger.info("Rejected a draft to %r: website text, not a person.", name)


async def cancel_ui_text_names(check):
    """Last line: never send to a recipient whose name is a website button."""
    from sellbird.send_hooks import Cancel

    p = check.prospect
    if p is not None and looks_like_ui_text(getattr(p, "first_name", ""), getattr(p, "last_name", "")):
        return Cancel("The recipient's name is website text, not a person.")
    return None
