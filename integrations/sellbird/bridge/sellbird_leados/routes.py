"""The two routes LeadOS calls: import companies, export what Sellbird knows.

Both sit behind Sellbird's dashboard guard (loopback Host, bearer token).
Importing adds companies and contacts only. Sellbird's own pipeline then
profiles them, finds who decides, verifies addresses and drafts email that
waits in the Outbox for the user's approval. Nothing here sends anything.
"""

from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

logger = logging.getLogger("sellbird_leados.routes")

router = APIRouter()

MAX_IMPORT = 200
MAX_CONTACTS = 5
MAX_EXPORT = 500
SOURCE = "leados"
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _state():
    from sellbird.state import StateManager
    return StateManager()


def _text(value: Any, limit: int = 500) -> str:
    return str(value or "").strip()[:limit]


def normalize_domain(value: str) -> str:
    """'https://www.Example.com/contact' -> 'example.com'."""
    raw = _text(value).lower()
    raw = re.sub(r"^[a-z][a-z0-9+.-]*://", "", raw)
    raw = raw.split("/")[0].split("?")[0].split("#")[0].split(":")[0]
    if raw.startswith("www."):
        raw = raw[4:]
    return raw if "." in raw and " " not in raw else ""


def split_name(contact: dict) -> tuple[str, str]:
    first, last = _text(contact.get("first_name"), 80), _text(contact.get("last_name"), 80)
    if first or last:
        return first, last
    parts = _text(contact.get("name"), 160).split()
    if len(parts) >= 2:
        return parts[0], " ".join(parts[1:])
    return "", ""


async def _verify(email: str, env) -> str:
    from sellbird.integrations.email_finder import verify_published_address
    try:
        return await verify_published_address(email, env=env)
    except Exception as e:  # an inconclusive check is an honest guess, never sent
        logger.debug(f"Verification failed for {email}: {e}")
        return "guess"


async def import_company(state, raw: dict, env) -> dict:
    """Add one LeadOS account and its contacts. Raises ValueError when unusable."""
    from sellbird.models.company import Company
    from sellbird.models.prospect import COMPANY_INBOX_SOURCE, Prospect

    ref = _text(raw.get("ref"), 120)
    name = _text(raw.get("name"), 200)
    domain = normalize_domain(raw.get("domain") or raw.get("website") or "")
    if not ref:
        raise ValueError("ref is required")
    if not name:
        raise ValueError("name is required")
    if not domain:
        raise ValueError("a website or domain is required: Sellbird works from the company's site")

    existing = await state.get_company_by_domain(domain) \
        or await state.get_company_by_external_id(f"{SOURCE}:{ref}")
    company = Company(
        name=name,
        domain=domain,
        website=_text(raw.get("website"), 300) or f"https://{domain}",
        description=_text(raw.get("description"), 1000),
        industry=_text(raw.get("industry"), 120),
        location=_text(raw.get("location"), 200),
        phone=_text(raw.get("phone"), 60),
        source=SOURCE,
        source_url=_text(raw.get("url"), 300),
        external_id=f"{SOURCE}:{ref}",
        notes="Imported from Tanz LeadOS",
    )
    company_id = existing.id if existing else await state.add_company(company)

    contacts = []
    for contact in (raw.get("contacts") or [])[:MAX_CONTACTS]:
        if not isinstance(contact, dict):
            continue
        email = _text(contact.get("email"), 200).lower()
        if email and not _EMAIL.match(email):
            email = ""
        first, last = split_name(contact)
        if not email and not (first and last):
            continue
        if email and await state.is_suppressed(email):
            contacts.append({"email": email, "skipped": "suppressed"})
            continue
        status = await _verify(email, env) if email else ""
        named = bool(first and last)
        prospect = Prospect(
            company_id=company_id,
            first_name=first,
            last_name=last,
            email=email,
            email_status=status,
            email_verified=(status == "verified"),
            phone=_text(contact.get("phone"), 60),
            title=_text(contact.get("title") or contact.get("role"), 120)
            or ("Owner" if named else "General inbox"),
            company=name,
            industry=company.industry,
            source=SOURCE if named else COMPANY_INBOX_SOURCE,
            source_url=f"{SOURCE}:{ref}",
        )
        if not prospect.is_valid():
            continue
        prospect_id = await state.add_prospect(prospect)
        contacts.append({"id": prospect_id, "email": email, "email_status": status})

    return {"ref": ref, "ok": True, "company_id": company_id, "created": existing is None,
            "contacts": contacts}


@router.post("/api/leados/import")
async def import_from_leados(request: Request):
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"ok": False, "error": "body must be JSON"}, status_code=400)
    companies = body.get("companies") if isinstance(body, dict) else None
    if not isinstance(companies, list) or not companies:
        return JSONResponse({"ok": False, "error": "companies must be a non-empty list"},
                            status_code=400)
    if len(companies) > MAX_IMPORT:
        return JSONResponse({"ok": False, "error": f"at most {MAX_IMPORT} companies per call"},
                            status_code=400)

    from sellbird.config import load_env

    state = _state()
    await state.init_db()
    env = load_env()
    results = []
    for raw in companies:
        if not isinstance(raw, dict):
            results.append({"ok": False, "error": "each company must be an object"})
            continue
        try:
            results.append(await import_company(state, raw, env))
        except ValueError as e:
            results.append({"ref": _text(raw.get("ref"), 120), "ok": False, "error": str(e)})
    return {
        "ok": True,
        "imported": sum(1 for r in results if r.get("ok")),
        "created": sum(1 for r in results if r.get("created")),
        "results": results,
    }


def _rows(cursor_rows) -> list[dict]:
    return [dict(r) for r in cursor_rows]


async def _query(db, sql: str, params: tuple = ()) -> list[dict]:
    async with db.execute(sql, params) as cur:
        return _rows(await cur.fetchall())


def _marks(ids) -> str:
    return ",".join("?" for _ in ids)


def _json_list(value) -> list:
    import json
    try:
        parsed = json.loads(value or "[]")
    except (TypeError, ValueError):
        return []
    return parsed if isinstance(parsed, list) else []


async def export_page(state, limit: int, offset: int) -> dict:
    import aiosqlite

    async with state._connect() as db:
        db.row_factory = aiosqlite.Row
        total = (await _query(db, "SELECT COUNT(*) AS n FROM companies"))[0]["n"]
        companies = await _query(db, """
            SELECT id, name, domain, website, description, industry, location, phone,
                   source, source_url, external_id, signals_json, tech_stack_json,
                   created_at, updated_at
              FROM companies ORDER BY created_at DESC, id LIMIT ? OFFSET ?""",
                                 (limit, offset))
        ids = [c["id"] for c in companies]
        prospects, signals = [], []
        if ids:
            prospects = await _query(db, f"""
                SELECT id, company_id, first_name, last_name, title, email, email_status,
                       status, timezone, source, updated_at
                  FROM prospects WHERE company_id IN ({_marks(ids)})""", tuple(ids))
            signals = await _query(db, f"""
                SELECT company_id, signal_code, value_text, value_num, evidence_url,
                       MAX(observed_at) AS observed_at
                  FROM observations WHERE company_id IN ({_marks(ids)})
                 GROUP BY company_id, signal_code""", tuple(ids))
        pids = [p["id"] for p in prospects]
        outbox, conversations = [], []
        if pids:
            outbox = await _query(db, f"""
                SELECT prospect_id, status, COUNT(*) AS n, MAX(sent_at) AS last_sent_at
                  FROM outbox WHERE prospect_id IN ({_marks(pids)})
                 GROUP BY prospect_id, status""", tuple(pids))
            conversations = await _query(db, f"""
                SELECT prospect_id, stage, status, intent, updated_at
                  FROM conversations WHERE prospect_id IN ({_marks(pids)})
                 ORDER BY updated_at""", tuple(pids))
        overall = await _query(db, "SELECT status, COUNT(*) AS n FROM outbox GROUP BY status")
        by_status = await _query(db, "SELECT status, COUNT(*) AS n FROM prospects GROUP BY status")
        email_checks = await _query(
            db, "SELECT email_status, COUNT(*) AS n FROM prospects WHERE email != '' GROUP BY email_status")

    sends: dict[str, dict] = {}
    for row in outbox:
        entry = sends.setdefault(row["prospect_id"], {"by_status": {}, "last_sent_at": None})
        entry["by_status"][row["status"]] = row["n"]
        if row["last_sent_at"] and (entry["last_sent_at"] or "") < row["last_sent_at"]:
            entry["last_sent_at"] = row["last_sent_at"]
    latest_convo = {row["prospect_id"]: row for row in conversations}  # ordered, last wins
    people: dict[str, list] = {}
    for p in prospects:
        people.setdefault(p["company_id"], []).append({
            **p,
            "outbox": sends.get(p["id"], {"by_status": {}, "last_sent_at": None}),
            "conversation": latest_convo.get(p["id"]),
        })
    observed: dict[str, list] = {}
    for s in signals:
        observed.setdefault(s["company_id"], []).append({
            "code": s["signal_code"], "value": s["value_text"] or s["value_num"],
            "evidence_url": s["evidence_url"], "observed_at": s["observed_at"],
        })

    return {
        "ok": True,
        "total": total,
        "limit": limit,
        "offset": offset,
        "summary": {
            "companies": total,
            "prospects": {r["status"]: r["n"] for r in by_status},
            "emails": {(r["email_status"] or "unchecked"): r["n"] for r in email_checks},
            "outbox": {r["status"]: r["n"] for r in overall},
        },
        "companies": [{
            **{k: v for k, v in c.items() if k not in ("signals_json", "tech_stack_json")},
            "tech_stack": _json_list(c.get("tech_stack_json")),
            "triggers": _json_list(c.get("signals_json")),
            "signals": observed.get(c["id"], []),
            "contacts": people.get(c["id"], []),
        } for c in companies],
    }


@router.get("/api/leados/export")
async def export_for_leados(limit: int = 200, offset: int = 0):
    limit = max(1, min(MAX_EXPORT, int(limit)))
    offset = max(0, int(offset))
    state = _state()
    await state.init_db()
    return await export_page(state, limit, offset)


# ── Excluding companies LeadOS ruled out (public bodies, chains, by hand) ──
#
# A domain suppression stops the send at the gate, but Scout doesn't read
# suppressions: it would still read the site, find a person and spend a
# verification credit. So an excluded company is also parked: its backfill
# date is pushed to the far future (never re-picked) and its unwritten
# prospects move from 'new' to 'lost'. Restore undoes exactly that.

PARKED = "9999-12-31 00:00:00"
EXCLUDED_KEY = "leados_excluded:"


def _domains(body) -> list[str]:
    raw = body.get("domains") if isinstance(body, dict) else None
    if not isinstance(raw, list):
        raise ValueError("domains must be a list")
    clean = [d for d in dict.fromkeys(normalize_domain(x) for x in raw) if d]
    if not clean or len(clean) > MAX_IMPORT:
        raise ValueError(f"send 1 to {MAX_IMPORT} domains")
    return clean


async def exclude_domain(state, domain: str) -> dict:
    import json

    # Sellbird keeps its own reason vocabulary; the source marks it as ours.
    await state.add_suppression("domain", domain, reason="manual", source=SOURCE)
    company = await state.get_company_by_domain(domain)
    parked: list[str] = []
    if company:
        async with state._connect() as db:
            await db.execute("UPDATE companies SET prospects_checked_at = ? WHERE id = ?",
                             (PARKED, company.id))
            await db.commit()
        for p in await state.get_contacts_for_company(company.id):
            if p.status == "new":
                await state.update_prospect_status(p.id, "lost")
                parked.append(p.id)
        previous = await state.get_setting(EXCLUDED_KEY + company.id)
        try:
            earlier = json.loads(previous) if previous else []
        except ValueError:
            earlier = []
        await state.set_setting(EXCLUDED_KEY + company.id,
                                json.dumps(sorted(set(earlier) | set(parked))))
    return {"domain": domain, "company_id": company.id if company else None, "parked": len(parked)}


async def restore_domain(state, domain: str) -> dict:
    import json

    async with state._connect() as db:
        async with db.execute(
            "SELECT id FROM suppressions WHERE kind = 'domain' AND value = ? AND source = ?",
            (state.suppression_key("domain", domain), SOURCE)) as cur:
            ids = [r[0] for r in await cur.fetchall()]
    for sid in ids:
        await state.remove_suppression(sid)
    company = await state.get_company_by_domain(domain)
    restored = 0
    if company:
        async with state._connect() as db:
            await db.execute("UPDATE companies SET prospects_checked_at = NULL "
                             "WHERE id = ? AND prospects_checked_at = ?", (company.id, PARKED))
            await db.commit()
        raw = await state.get_setting(EXCLUDED_KEY + company.id)
        try:
            parked = json.loads(raw) if raw else []
        except ValueError:
            parked = []
        for pid in parked:
            p = await state.get_prospect(pid)
            if p and p.status == "lost":
                await state.update_prospect_status(pid, "new")
                restored += 1
        await state.set_setting(EXCLUDED_KEY + company.id, "")
    return {"domain": domain, "unsuppressed": len(ids), "restored": restored}


@router.post("/api/leados/exclude")
async def exclude_for_leados(request: Request):
    try:
        body = await request.json()
        domains = _domains(body)
    except ValueError as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
    state = _state()
    await state.init_db()
    results = [await exclude_domain(state, d) for d in domains]
    return {"ok": True, "excluded": len(results), "results": results}


@router.post("/api/leados/restore")
async def restore_for_leados(request: Request):
    try:
        domains = _domains(await request.json())
    except ValueError as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
    state = _state()
    await state.init_db()
    results = [await restore_domain(state, d) for d in domains]
    return {"ok": True, "restored": len(results), "results": results}


# ── Discovery with LeadOS's own what and where ──
#
# Sellbird's /api/discover/* takes cities but always searches the industries
# in its config. LeadOS picks both per run, so these routes build the query
# list themselves and hand it to the same pipeline (discover, then profile).
# User token only: running discovery can spend money on paid sources.

MAX_QUERIES = 40
_run: dict = {"task": None, "report": None, "params": None, "started_at": None,
              "finished_at": None}


# OpenStreetMap only knows mapped trades ("lawyer", not "law firm"). Common
# English phrasings are translated before the search; whatever is left that
# it can't search is reported by the estimate instead of failing mid-run.
OSM_SYNONYMS = {
    "law firm": "lawyer", "law firms": "lawyer", "law office": "lawyer", "solicitor": "lawyer",
    "solicitors": "lawyer", "attorneys": "attorney", "dental clinic": "dentist",
    "dental practice": "dentist", "dental office": "dentist", "dentists": "dentist",
    "plumber": "plumb", "plumbers": "plumb", "roofer": "roof", "roofing": "roof",
    "electrician": "electric", "electricians": "electric", "landscaper": "landscap",
    "landscaping": "landscap", "hvac contractor": "hvac",
}


def osm_terms(terms: list[str]) -> tuple[list[str], dict, list[str]]:
    """(searchable terms, {asked: searched}, unsupported) for OpenStreetMap."""
    from sellbird.collectors.discover import PROVIDERS

    osm = PROVIDERS["osm"]
    searchable, renamed, unsupported = [], {}, []
    for term in terms:
        mapped = OSM_SYNONYMS.get(term.lower(), term)
        if osm._tags(mapped):
            if mapped != term:
                renamed[term] = mapped
            if mapped not in searchable:
                searchable.append(mapped)
        else:
            unsupported.append(term)
    return searchable, renamed, unsupported


def discovery_plan(body: dict) -> dict:
    """What a run will search, after translating terms for the source."""
    from sellbird.collectors.discover import PROVIDERS

    provider = _text(body.get("provider"), 60)
    if provider not in PROVIDERS:
        raise ValueError(f"unknown provider {provider!r}; choose one of {', '.join(PROVIDERS)}")
    terms = [t for t in dict.fromkeys(_text(t, 80) for t in (body.get("terms") or [])) if t]
    renamed, unsupported = {}, []
    if provider == "osm" and terms:
        terms, renamed, unsupported = osm_terms(terms)
        if not terms:
            raise ValueError(
                f"OpenStreetMap can't search {', '.join(unsupported)}. Try a trade it maps, "
                f"like dentist, lawyer, attorney, plumber, roofer, electrician or hvac")
    return {"provider": provider, "terms": terms, "renamed": renamed, "unsupported": unsupported}


def discovery_queries(body: dict) -> tuple[str, list]:
    from sellbird.collectors.discover import DiscoveryQuery

    plan = discovery_plan(body)
    provider, terms = plan["provider"], plan["terms"]
    cities = [c for c in dict.fromkeys(_text(c, 120) for c in (body.get("cities") or [])) if c]
    if not terms:
        raise ValueError("say what to search for: at least one business type")
    if not cities:
        raise ValueError("say where: at least one city")
    if len(terms) * len(cities) > MAX_QUERIES:
        raise ValueError(f"{len(terms)} types x {len(cities)} cities is "
                         f"{len(terms) * len(cities)} searches; keep it to {MAX_QUERIES}")
    limit = max(1, min(200, int(body.get("limit") or 50)))
    return provider, [DiscoveryQuery(term=t, location=c, depth=30, limit=limit)
                      for t in terms for c in cities]


def _dashboard_running() -> bool:
    try:
        from sellbird import dashboard
        task = getattr(dashboard, "_discovery_task", None)
        return bool(task and not task.done())
    except Exception:
        return False


def discovery_status() -> dict:
    task = _run["task"]
    return {
        "ok": True,
        "running": bool(task and not task.done()),
        "params": _run["params"],
        "started_at": _run["started_at"],
        "finished_at": _run["finished_at"],
        "report": _run["report"],
    }


@router.post("/api/leados/discover/estimate")
async def estimate_leados_discovery(request: Request):
    from sellbird.collectors.discover import PROVIDERS

    try:
        body = await request.json()
        plan = discovery_plan(body)
        provider, queries = discovery_queries(body)
    except ValueError as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
    cost = PROVIDERS[provider].estimate(queries)
    return {"ok": True, "provider": provider, "query_count": len(queries),
            "queries": [q.keyword() for q in queries],
            "renamed": plan["renamed"], "unsupported": plan["unsupported"],
            "estimated_cost": round(cost, 4), "free": cost == 0}


@router.post("/api/leados/discover")
async def run_leados_discovery(request: Request):
    import asyncio
    from datetime import datetime, timezone

    from sellbird.config import load_config
    from sellbird.pipeline import run_prospecting

    if (_run["task"] and not _run["task"].done()) or _dashboard_running():
        return JSONResponse({"ok": False, "error": "a discovery run is already going"},
                            status_code=409)
    try:
        body = await request.json()
        provider, queries = discovery_queries(body)
        max_spend = max(0.0, float(body.get("max_spend") or 1.0))
    except (ValueError, TypeError) as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=400)

    config = load_config()
    state = _state()
    await state.init_db()

    async def go():
        try:
            result = await run_prospecting(state, config, provider, queries, max_spend=max_spend)
            _run["report"] = {**(result.discover or {}),
                              "profiled_companies": result.profiled_companies,
                              "profile_observations": result.profile_observations,
                              "errors": result.errors}
        except Exception as exc:
            logger.exception("LeadOS discovery run failed")
            _run["report"] = {"errors": [str(exc)], "stopped": "failed"}
        finally:
            _run["finished_at"] = datetime.now(timezone.utc).isoformat()

    _run.update(report=None, finished_at=None,
                started_at=datetime.now(timezone.utc).isoformat(),
                params={"provider": provider, "queries": len(queries), "max_spend": max_spend,
                        "terms": sorted({q.term for q in queries}),
                        "cities": sorted({q.location for q in queries})})
    _run["task"] = asyncio.create_task(go())
    return {"ok": True, "started": True, "queries": len(queries)}


@router.get("/api/leados/discover")
async def leados_discovery_status():
    return discovery_status()
