"""Hold follow-ups while replies can't be read.

Stop-on-reply only works if Sellbird can read the inbox. When IMAP sign-in
fails (Zoho ships with IMAP off), a follow-up could land on someone who has
already answered. This send rule holds every email after the first until
IMAP works again. First emails still go, after the user's approval.
"""

from __future__ import annotations

import asyncio
import imaplib
import time

CHECK_EVERY_SECONDS = 600
_cache: dict = {"at": 0.0, "ok": None, "why": ""}


def reset_cache() -> None:
    _cache.update(at=0.0, ok=None, why="")


def imap_readable(env, now: float | None = None) -> tuple[bool, str]:
    """(can sign in, why not). Checked at most every ten minutes."""
    now = time.monotonic() if now is None else now
    if _cache["ok"] is not None and now - _cache["at"] < CHECK_EVERY_SECONDS:
        return _cache["ok"], _cache["why"]
    host = getattr(env, "imap_host", "") or getattr(env, "smtp_host", "")
    port = int(getattr(env, "imap_port", 993) or 993)
    user = getattr(env, "imap_username", "") or getattr(env, "smtp_username", "")
    password = getattr(env, "imap_password", "") or getattr(env, "smtp_password", "")
    if not (host and user and password):
        ok, why = False, "IMAP is not configured"
    else:
        try:
            conn = imaplib.IMAP4_SSL(host, port, timeout=15)
            try:
                conn.login(user, password)
                ok, why = True, ""
            finally:
                try:
                    conn.logout()
                except Exception:
                    pass
        except Exception as e:
            text = e.args[0] if e.args else e
            if isinstance(text, bytes):
                text = text.decode("utf-8", "replace")
            ok, why = False, str(text)[:200]
    _cache.update(at=now, ok=ok, why=why)
    return ok, why


def is_follow_up(item: dict) -> bool:
    return item.get("kind", "sequence") != "sequence" or int(item.get("step") or 1) > 1


async def hold_cold_email_without_postal_address(check):
    """Sellbird checks the postal address only once one is set; with none,
    cold email would go out without it. CAN-SPAM needs it, so hold until set."""
    from sellbird.send_hooks import Hold

    if (check.item or {}).get("kind", "sequence") != "sequence":
        return None
    compliance = getattr(check.config, "compliance", None)
    if str(getattr(compliance, "postal_address", "") or "").strip():
        return None
    return Hold("Cold email waits for a postal address: set compliance.postal_address "
                "(Your company tab) to the business's real address.")


async def hold_follow_ups_without_replies(check):
    from sellbird.send_hooks import Hold

    if not is_follow_up(check.item or {}):
        return None
    email = getattr(getattr(check.config, "channels", None), "email", None)
    if getattr(email, "provider", "") != "smtp":
        return None
    from sellbird.config import load_env
    ok, why = await asyncio.to_thread(imap_readable, load_env())
    if ok:
        return None
    return Hold(f"Replies can't be read (IMAP: {why}), so follow-ups wait until IMAP works.")
