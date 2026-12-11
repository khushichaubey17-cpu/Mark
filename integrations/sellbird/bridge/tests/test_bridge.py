"""Bridge tests. Run inside the Sellbird image:

    docker compose -f integrations/sellbird/compose.yml run --rm --no-deps \
        --entrypoint sh sellbird -c "pip install -q --user pytest pytest-asyncio && \
        python -m pytest -q /opt/sellbird-leados/tests"
"""

from __future__ import annotations

import asyncio
from datetime import date

import pytest

from sellbird_leados import imap_readonly, mcp_tools, routes


# ── Inbox reading never changes a flag ──

class FakeImap:
    instances: list["FakeImap"] = []

    def __init__(self, host, port):
        self.calls = []
        FakeImap.instances.append(self)

    def login(self, user, password):
        self.calls.append(("login", user))

    def select(self, mailbox, readonly=False):
        self.calls.append(("select", mailbox, readonly))
        return "OK", [b"3"]

    def search(self, charset, *criteria):
        self.calls.append(("search", criteria))
        return "OK", [b"1 2 3"]

    def fetch(self, msg_id, spec):
        self.calls.append(("fetch", msg_id, spec))
        raw = (b"From: Jane Doe <jane@acme.test>\r\nSubject: Re: hello\r\n"
               b"Message-ID: <m" + msg_id + b"@acme.test>\r\n\r\nYes, call me.\r\n")
        return "OK", [(b"1 (BODY[] {10}", raw), b")"]

    def logout(self):
        self.calls.append(("logout",))


def test_reader_is_read_only(monkeypatch):
    from sellbird.integrations import smtp_mail

    imap_readonly.apply()
    assert imap_readonly.is_applied()
    monkeypatch.setattr(imap_readonly.imaplib, "IMAP4_SSL", FakeImap)
    FakeImap.instances.clear()

    provider = object.__new__(smtp_mail.SmtpImapProvider)
    provider.imap_host, provider.imap_port = "imap.test", 993
    provider.imap_user, provider.imap_pass = "me@test", "secret"
    messages = provider._fetch_unseen(2)

    calls = FakeImap.instances[0].calls
    assert ("select", "INBOX", True) in calls, "INBOX must be opened read-only (EXAMINE)"
    fetches = [c for c in calls if c[0] == "fetch"]
    assert [c[1] for c in fetches] == [b"2", b"3"], "newest `limit` messages only"
    assert all(c[2] == "(BODY.PEEK[])" for c in fetches), "PEEK never sets \\Seen"
    assert not any(c[0] == "search" and "UNSEEN" in c[1] for c in calls)
    assert [m.from_email for m in messages] == ["jane@acme.test", "jane@acme.test"]
    assert messages[0].message_id == "<m2@acme.test>"


def test_since_is_locale_proof():
    assert imap_readonly.since_criterion(date(2026, 11, 13)) == "30-Oct-2026"


def test_apply_refuses_when_reader_moved(monkeypatch):
    from sellbird.integrations import smtp_mail

    monkeypatch.delattr(smtp_mail.SmtpImapProvider, "_fetch_unseen")
    with pytest.raises(RuntimeError, match="marks unread mail as read"):
        imap_readonly.apply()


# ── Follow-ups wait while replies can't be read ──

class Env:
    imap_host, imap_port, imap_username, imap_password = "imap.test", 993, "me@test", "pw"
    smtp_host = smtp_username = smtp_password = ""


def _check(step, provider="smtp", kind="sequence"):
    from types import SimpleNamespace
    config = SimpleNamespace(channels=SimpleNamespace(email=SimpleNamespace(provider=provider)))
    return SimpleNamespace(item={"step": step, "kind": kind}, prospect=None, config=config, state=None)


def test_follow_ups_held_when_imap_refuses(monkeypatch):
    from sellbird_leados import reply_guard
    from sellbird.send_hooks import Hold
    import sellbird.config as sb_config

    class Refused(FakeImap):
        def login(self, user, password):
            raise imaplib_error(b"[ALERT] You are yet to enable IMAP for your account.")

    reply_guard.reset_cache()
    monkeypatch.setattr(reply_guard.imaplib, "IMAP4_SSL", lambda h, p, timeout=None: Refused(h, p))
    monkeypatch.setattr(sb_config, "load_env", lambda: Env())

    assert run(reply_guard.hold_follow_ups_without_replies(_check(1))) is None, "first emails still go"
    held = run(reply_guard.hold_follow_ups_without_replies(_check(2)))
    assert isinstance(held, Hold) and "enable IMAP" in held.reason
    assert isinstance(run(reply_guard.hold_follow_ups_without_replies(_check(1, kind="reply"))), Hold)
    assert run(reply_guard.hold_follow_ups_without_replies(_check(2, provider="gmail"))) is None


def test_follow_ups_go_when_imap_works(monkeypatch):
    from sellbird_leados import reply_guard
    import sellbird.config as sb_config

    reply_guard.reset_cache()
    monkeypatch.setattr(reply_guard.imaplib, "IMAP4_SSL", lambda h, p, timeout=None: FakeImap(h, p))
    monkeypatch.setattr(sb_config, "load_env", lambda: Env())
    assert run(reply_guard.hold_follow_ups_without_replies(_check(3))) is None


def test_imap_check_is_cached(monkeypatch):
    from sellbird_leados import reply_guard

    calls = []
    reply_guard.reset_cache()
    monkeypatch.setattr(reply_guard.imaplib, "IMAP4_SSL", lambda h, p, timeout=None: calls.append(1) or FakeImap(h, p))
    assert reply_guard.imap_readable(Env(), now=100.0) == (True, "")
    assert reply_guard.imap_readable(Env(), now=200.0) == (True, "")
    assert len(calls) == 1
    reply_guard.imap_readable(Env(), now=100.0 + reply_guard.CHECK_EVERY_SECONDS + 1)
    assert len(calls) == 2


def test_cold_email_waits_for_a_postal_address():
    from types import SimpleNamespace
    from sellbird_leados import reply_guard
    from sellbird.send_hooks import Hold

    def check(address, kind="sequence"):
        return SimpleNamespace(item={"step": 1, "kind": kind}, prospect=None, state=None,
                               config=SimpleNamespace(compliance=SimpleNamespace(postal_address=address)))

    held = run(reply_guard.hold_cold_email_without_postal_address(check("  ")))
    assert isinstance(held, Hold) and "postal address" in held.reason
    assert run(reply_guard.hold_cold_email_without_postal_address(check("1 Main St, Pune"))) is None
    assert run(reply_guard.hold_cold_email_without_postal_address(check("", kind="reply"))) is None


def test_install_registers_both_send_rules():
    from sellbird import extensions
    import sellbird_leados

    registry = extensions.Registry()
    sellbird_leados.install(registry)
    assert list(registry.send_rules) == ["leados.postal-address", "leados.replies-readable", "leados.ui-text-names"]


def imaplib_error(message):
    import imaplib
    return imaplib.IMAP4.error(message)


# ── Import and export ──

class FakeRequest:
    def __init__(self, body):
        self._body = body

    async def json(self):
        return self._body


@pytest.fixture
def state(tmp_path, monkeypatch):
    from sellbird.state import StateManager

    db = StateManager(db_path=str(tmp_path / "bridge.db"))
    monkeypatch.setattr(routes, "_state", lambda: db)

    async def verified(email, env=None):
        return "risky" if email.startswith("info@") else "verified"

    import sellbird.integrations.email_finder as finder
    monkeypatch.setattr(finder, "verify_published_address", verified)
    return db


def run(coro):
    return asyncio.run(coro)


def test_normalize_domain():
    assert routes.normalize_domain("https://www.Acme-Dental.com/contact?x=1") == "acme-dental.com"
    assert routes.normalize_domain("acme.co.uk") == "acme.co.uk"
    assert routes.normalize_domain("not a domain") == ""
    assert routes.normalize_domain("") == ""


def test_import_then_export(state):
    body = {"companies": [
        {"ref": "acc_1", "name": "Acme Dental", "website": "https://www.acmedental.test/",
         "location": "Austin, TX", "industry": "Dental clinic",
         "contacts": [{"name": "Jane Doe", "title": "Owner", "email": "Jane@AcmeDental.test"},
                      {"email": "info@acmedental.test"},
                      {"email": "not-an-email"}]},
        {"ref": "acc_2", "name": "No Site Co"},
        {"ref": "", "name": "Missing ref", "domain": "x.test"},
    ]}
    result = run(routes.import_from_leados(FakeRequest(body)))
    assert result["ok"] and result["imported"] == 1 and result["created"] == 1
    ok, no_site, no_ref = result["results"]
    assert ok["created"] and len(ok["contacts"]) == 2
    assert {c["email_status"] for c in ok["contacts"]} == {"verified", "risky"}
    assert "website or domain" in no_site["error"]
    assert no_ref["error"] == "ref is required"

    again = run(routes.import_from_leados(FakeRequest(body)))
    assert again["created"] == 0, "re-importing finds the same company by domain"
    assert again["results"][0]["company_id"] == ok["company_id"]

    page = run(routes.export_for_leados(limit=50, offset=0))
    assert page["total"] == 1
    company = page["companies"][0]
    assert company["domain"] == "acmedental.test"
    assert company["external_id"] == "leados:acc_1" and company["source"] == "leados"
    people = {p["email"]: p for p in company["contacts"]}
    assert people["jane@acmedental.test"]["first_name"] == "Jane"
    assert people["jane@acmedental.test"]["email_status"] == "verified"
    assert people["info@acmedental.test"]["source"] == "company_inbox"
    assert page["summary"]["emails"] == {"verified": 1, "risky": 1}


def test_export_reports_outbox_and_replies(state):
    run(routes.import_from_leados(FakeRequest({"companies": [
        {"ref": "acc_9", "name": "Beta Law", "domain": "betalaw.test",
         "contacts": [{"name": "Sam Roe", "title": "Partner", "email": "sam@betalaw.test"}]}]})))
    page = run(routes.export_for_leados())
    pid = page["companies"][0]["contacts"][0]["id"]

    async def seed():
        async with state._connect() as db:
            await db.execute("INSERT INTO outbox (id, prospect_id, step, status, sent_at) "
                             "VALUES ('o1', ?, 1, 'sent', '2026-11-10 10:00:00')", (pid,))
            await db.execute("INSERT INTO outbox (id, prospect_id, step, status) "
                             "VALUES ('o2', ?, 2, 'pending_review')", (pid,))
            await db.execute("INSERT INTO conversations (id, prospect_id, stage, status, intent) "
                             "VALUES ('c1', ?, 'interested', 'open', 'meeting')", (pid,))
            await db.commit()
    run(seed())

    person = run(routes.export_for_leados())["companies"][0]["contacts"][0]
    assert person["outbox"]["by_status"] == {"sent": 1, "pending_review": 1}
    assert person["outbox"]["last_sent_at"] == "2026-11-10 10:00:00"
    assert person["conversation"]["stage"] == "interested"


def test_import_rejects_bad_bodies(state):
    for body in ({}, {"companies": []}, {"companies": "x"}):
        response = run(routes.import_from_leados(FakeRequest(body)))
        assert response.status_code == 400
    too_many = {"companies": [{"ref": str(i)} for i in range(routes.MAX_IMPORT + 1)]}
    assert run(routes.import_from_leados(FakeRequest(too_many))).status_code == 400


def test_suppressed_contacts_are_skipped(state):
    run(state.init_db())
    run(state.add_suppression("address", "gone@optout.test", reason="opt_out"))
    result = run(routes.import_from_leados(FakeRequest({"companies": [
        {"ref": "acc_3", "name": "Opt Out Inc", "domain": "optout.test",
         "contacts": [{"name": "Gone Person", "email": "gone@optout.test"}]}]})))
    assert result["results"][0]["contacts"] == [{"email": "gone@optout.test", "skipped": "suppressed"}]


# ── Website buttons parsed as people ──

def test_ui_text_names():
    from sellbird_leados.names import looks_like_ui_text
    for first, last in [("Play", "Video"), ("Read", "More"), ("Book", "Now"), ("Contact", "Us"),
                        ("Meet", "Our Team"), ("Get", "Directions"), ("Learn", "More About Us")]:
        assert looks_like_ui_text(first, last), (first, last)
    for first, last in [("Kyleen", "Chen"), ("Sarah", "Read"), ("Thomas", "More"), ("Nilesh", "Bhavsar"),
                        ("Book", "Keeper"), ("", "")]:
        assert not looks_like_ui_text(first, last), (first, last)


def test_tick_step_sets_aside_button_names(state):
    from types import SimpleNamespace
    from sellbird_leados.names import set_aside_ui_text_names

    run(routes.import_from_leados(FakeRequest({"companies": [
        {"ref": "acc_ctpd", "name": "Central Texas Pediatric Dentistry", "domain": "ctpd.test",
         "contacts": [{"first_name": "Play", "last_name": "Video", "title": "Your Partner", "email": "play@ctpd.test"},
                      {"first_name": "Ana", "last_name": "Ruiz", "title": "Owner", "email": "ana@ctpd.test"}]}]})))
    async def statuses():
        company = await state.get_company_by_domain("ctpd.test")
        return {p.first_name: (p.id, p.status) for p in await state.get_contacts_for_company(company.id)}

    play_id = run(statuses())["Play"][0]

    async def draft_for(pid, item_id):
        async with state._connect() as db:
            await db.execute("INSERT INTO outbox (id, prospect_id, step, status, to_email) "
                             "VALUES (?, ?, 1, 'pending_review', 'play@ctpd.test')", (item_id, pid))
            await db.commit()

    async def outbox_status(item_id):
        async with state._connect() as db:
            async with db.execute("SELECT status FROM outbox WHERE id = ?", (item_id,)) as cur:
                return (await cur.fetchone())[0]

    run(draft_for(play_id, "d1"))
    run(set_aside_ui_text_names(SimpleNamespace(state=state, config=None)))
    assert {k: v[1] for k, v in run(statuses()).items()} == {"Play": "lost", "Ana": "new"}
    assert run(outbox_status("d1")) == "rejected", "a draft the writer already made is rejected"

    run(draft_for(play_id, "d2"))
    run(set_aside_ui_text_names(SimpleNamespace(state=state, config=None)))
    assert run(outbox_status("d2")) == "rejected", "a late draft is caught on the next tick"


def test_send_rule_cancels_button_names():
    from types import SimpleNamespace
    from sellbird.send_hooks import Cancel
    from sellbird_leados.names import cancel_ui_text_names

    def check(first, last):
        return SimpleNamespace(item={}, config=None, state=None,
                               prospect=SimpleNamespace(first_name=first, last_name=last))
    assert isinstance(run(cancel_ui_text_names(check("Play", "Video"))), Cancel)
    assert run(cancel_ui_text_names(check("Nilesh", "Bhavsar"))) is None


def test_install_registers_the_tick_step():
    from sellbird import extensions
    import sellbird_leados

    registry = extensions.Registry()
    sellbird_leados.install(registry)
    assert "leados.ui-text-names" in registry.tick_steps


# ── Excluding and restoring ──

def test_exclude_parks_company_and_restore_undoes_it(state):
    run(routes.import_from_leados(FakeRequest({"companies": [
        {"ref": "acc_nhs", "name": "Leeds Teaching Hospitals", "domain": "leedsth.nhs.uk",
         "contacts": [{"name": "Ann Lee", "title": "Director", "email": "ann@leedsth.nhs.uk"}]}]})))

    async def snapshot():
        company = await state.get_company_by_domain("leedsth.nhs.uk")
        people = await state.get_contacts_for_company(company.id)
        async with state._connect() as db:
            async with db.execute("SELECT prospects_checked_at FROM companies WHERE id = ?", (company.id,)) as cur:
                checked = (await cur.fetchone())[0]
        return checked, [p.status for p in people], await state.is_suppressed("ann@leedsth.nhs.uk")

    assert run(snapshot()) == (None, ["new"], None)

    out = run(routes.exclude_for_leados(FakeRequest({"domains": ["https://www.LeedsTH.nhs.uk/"]})))
    assert out["ok"] and out["results"][0]["parked"] == 1
    checked, statuses, suppressed = run(snapshot())
    assert checked == routes.PARKED, "never offered to the backfill again"
    assert statuses == ["lost"], "nothing left for the writer"
    assert suppressed, "the send gate refuses the domain"

    again = run(routes.exclude_for_leados(FakeRequest({"domains": ["leedsth.nhs.uk"]})))
    assert again["results"][0]["parked"] == 0, "excluding twice is harmless"

    back = run(routes.restore_for_leados(FakeRequest({"domains": ["leedsth.nhs.uk"]})))
    assert back["results"][0] == {"domain": "leedsth.nhs.uk", "unsuppressed": 1, "restored": 1}
    assert run(snapshot()) == (None, ["new"], None)


def test_exclude_refuses_bad_bodies(state):
    for body in ({}, {"domains": "x.test"}, {"domains": []}, {"domains": ["not a domain"]}):
        assert run(routes.exclude_for_leados(FakeRequest(body))).status_code == 400


def test_restore_leaves_other_suppressions_alone(state):
    run(state.init_db())
    run(state.add_suppression("domain", "optedout.test", reason="manual", source="unsubscribe"))
    out = run(routes.restore_for_leados(FakeRequest({"domains": ["optedout.test"]})))
    assert out["results"][0]["unsuppressed"] == 0
    assert run(state.is_suppressed("a@optedout.test")), "an opt-out is never undone by LeadOS"


# ── Discovery with LeadOS's what and where ──

def test_discovery_queries_cross_terms_and_cities():
    provider, queries = routes.discovery_queries({
        "provider": "osm", "terms": ["dentist", "dentist", " law firm "],
        "cities": ["Austin, TX", "Leeds"], "limit": 500})
    assert provider == "osm"
    assert [q.keyword() for q in queries] == [
        "dentist Austin, TX", "dentist Leeds", "lawyer Austin, TX", "lawyer Leeds"], "law firm is searched as lawyer"
    assert all(q.limit == 200 for q in queries), "limit is capped"


@pytest.mark.parametrize("body, message", [
    ({"provider": "nope", "terms": ["x"], "cities": ["y"]}, "unknown provider"),
    ({"provider": "osm", "terms": [], "cities": ["y"]}, "at least one business type"),
    ({"provider": "osm", "terms": ["dentist"], "cities": []}, "at least one city"),
    ({"provider": "serper", "terms": [f"t{i}" for i in range(9)],
      "cities": [f"c{i}" for i in range(5)]}, "keep it to 40"),
    ({"provider": "osm", "terms": ["software company"], "cities": ["Leeds"]}, "can't search software company"),
])
def test_discovery_queries_refuse(body, message):
    with pytest.raises(ValueError, match=message):
        routes.discovery_queries(body)


def test_estimate_reports_translations_and_unsupported_terms():
    out = run(routes.estimate_leados_discovery(FakeRequest(
        {"provider": "osm", "terms": ["law firm", "dentist", "software company"], "cities": ["Leeds"]})))
    assert out["queries"] == ["lawyer Leeds", "dentist Leeds"]
    assert out["renamed"] == {"law firm": "lawyer"}
    assert out["unsupported"] == ["software company"]


def test_discovery_estimate_and_busy(monkeypatch):
    estimate = run(routes.estimate_leados_discovery(FakeRequest(
        {"provider": "osm", "terms": ["dentist"], "cities": ["Leeds"]})))
    assert estimate["ok"] and estimate["query_count"] == 1 and estimate["free"]

    monkeypatch.setattr(routes, "_dashboard_running", lambda: True)
    busy = run(routes.run_leados_discovery(FakeRequest(
        {"provider": "osm", "terms": ["dentist"], "cities": ["Leeds"]})))
    assert busy.status_code == 409
    assert run(routes.leados_discovery_status())["running"] is False


# ── MCP tools ──

def test_mcp_tools_call_bridge_routes():
    tools, calls = {}, []

    class Server:
        def tool(self):
            def decorate(fn):
                tools[fn.__name__] = fn
                return fn
            return decorate

    class Client:
        async def get(self, path):
            calls.append(("GET", path))
            return {"ok": True}

        async def post(self, path, body=None, timeout=15.0):
            calls.append(("POST", path, body, timeout))
            return {"ok": True}

    async def guarded(call):
        return await call(Client())

    mcp_tools.register(Server(), Client, guarded)
    assert set(tools) == {"leados_export", "leados_import"}
    run(tools["leados_export"](limit=10, offset=20))
    run(tools["leados_import"]([{"ref": "a", "name": "A", "domain": "a.test"}]))
    assert calls[0] == ("GET", "/api/leados/export?limit=10&offset=20")
    assert calls[1][:3] == ("POST", "/api/leados/import",
                            {"companies": [{"ref": "a", "name": "A", "domain": "a.test"}]})


def test_agent_may_use_bridge_routes_only():
    from sellbird import agent_policy, extensions

    registry = extensions.Registry()
    import sellbird_leados
    sellbird_leados.install(registry)
    extra = agent_policy._compile(registry.agent_routes)
    assert agent_policy.agent_may("GET", "/api/leados/export", extra)
    assert agent_policy.agent_may("POST", "/api/leados/import", extra)
    assert not agent_policy.agent_may("POST", "/api/outbox/x/approve", extra)
    assert not agent_policy.agent_may("POST", "/api/discover/run", extra)
