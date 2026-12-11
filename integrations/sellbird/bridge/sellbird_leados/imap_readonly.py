"""Read the inbox without changing it.

Sellbird's SMTP/IMAP provider looks for replies with SEARCH UNSEEN and
FETCH (RFC822). On a shared mailbox that marks up to 50 of the owner's unread
emails as read every cycle, prospect or not. This reader opens INBOX
read-only (EXAMINE) and fetches with BODY.PEEK[], so no flag ever changes.

It searches by date instead of by \\Seen, which also catches a reply the
owner opened before Sellbird's next cycle. Re-reading a message is safe:
Sellbird records every message id it handles (processed_replies) and
ignores mail from anyone who is not a prospect.
"""

from __future__ import annotations

import imaplib
import logging
from datetime import date, timedelta

logger = logging.getLogger("sellbird_leados.imap")

LOOKBACK_DAYS = 14
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun",
           "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def since_criterion(today: date | None = None) -> str:
    """IMAP SINCE date, built by hand so the locale can't change the month name."""
    day = (today or date.today()) - timedelta(days=LOOKBACK_DAYS)
    return f"{day.day:02d}-{_MONTHS[day.month - 1]}-{day.year}"


def fetch_recent_readonly(self, limit: int) -> list:
    """Drop-in for SmtpImapProvider._fetch_unseen that never sets a flag."""
    out: list = []
    conn = imaplib.IMAP4_SSL(self.imap_host, self.imap_port)
    try:
        conn.login(self.imap_user, self.imap_pass)
        status, _ = conn.select("INBOX", readonly=True)
        if status != "OK":
            return []
        status, data = conn.search(None, "SINCE", since_criterion())
        if status != "OK" or not data or not data[0]:
            return []
        for msg_id in data[0].split()[-limit:]:
            status, parts = conn.fetch(msg_id, "(BODY.PEEK[])")
            if status != "OK" or not parts:
                continue
            raw = next((p[1] for p in parts if isinstance(p, tuple) and len(p) > 1), None)
            if raw is None:
                continue
            parsed = self._parse_rfc822(raw)
            if parsed:
                out.append(parsed)
    finally:
        try:
            conn.logout()
        except Exception:
            pass
    return out


def apply() -> None:
    """Swap the reader in, or refuse to start if Sellbird's reader moved."""
    from sellbird.integrations import smtp_mail

    provider = getattr(smtp_mail, "SmtpImapProvider", None)
    if provider is None or not callable(getattr(provider, "_fetch_unseen", None)) \
            or not callable(getattr(provider, "_parse_rfc822", None)):
        raise RuntimeError(
            "Sellbird's IMAP reader changed shape, so the read-only reader can't replace it. "
            "Update sellbird_leados before running: the old reader marks unread mail as read.")
    if provider._fetch_unseen is not fetch_recent_readonly:
        provider._fetch_unseen = fetch_recent_readonly
        logger.info("Inbox reading is read-only (EXAMINE + BODY.PEEK).")


def is_applied() -> bool:
    from sellbird.integrations import smtp_mail
    return smtp_mail.SmtpImapProvider._fetch_unseen is fetch_recent_readonly
