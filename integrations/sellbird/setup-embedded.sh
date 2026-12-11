#!/bin/sh
# Set up the Sellbird that runs inside the LeadOS container (SELLBIRD_EMBEDDED).
# Run as root in the app's terminal: sh /opt/sellbird/setup-embedded.sh
#
# Reads the mailbox and keys from the app's own environment (SMTP_*,
# REOON_API_KEY, CLAUDE_CODE_OAUTH_TOKEN, OUTREACH_POSTAL_ADDRESS), so no
# secret is typed here. Safe to run again: it rewrites the same settings.
set -eu

HOME_DIR="${SELLBIRD_HOME_DIR:-/data/sellbird}"
say() { echo "[sellbird-setup] $*"; }
fail() { say "STOP: $*"; exit 1; }

awk -v t="$HOME_DIR" '$5 == t { found = 1 } END { exit !found }' /proc/self/mountinfo || fail "$HOME_DIR is not a volume. Add Persistent Storage (destination $HOME_DIR) and redeploy first."
[ -n "${SMTP_HOST:-}" ] && [ -n "${SMTP_USERNAME:-}" ] && [ -n "${SMTP_PASSWORD:-}" ] || fail "SMTP_HOST, SMTP_USERNAME and SMTP_PASSWORD must be set on the app."
[ -x /opt/sellbird-venv/bin/python ] || fail "this image has no Sellbird; redeploy from main."

as_sellbird() {
  su-exec sellbird env -i HOME=/home/sellbird \
    PATH=/home/sellbird/.local/bin:/opt/sellbird-venv/bin:/usr/local/bin:/usr/bin:/bin \
    PYTHONPATH=/opt/sellbird SELLBIRD_HOME="$HOME_DIR" USE_BUILTIN_RIPGREP=0 LANG=C.UTF-8 \
    CLAUDE_CODE_OAUTH_TOKEN="${CLAUDE_CODE_OAUTH_TOKEN:-}" \
    SB_FROM="$SMTP_USERNAME" SB_POSTAL="${OUTREACH_POSTAL_ADDRESS:-}" "$@"
}

mkdir -p "$HOME_DIR/data"
say "writing the mailbox settings ($SMTP_USERNAME via $SMTP_HOST)"
umask 077
cat > "$HOME_DIR/.env" <<EOF
# Sellbird mailbox: the Zoho mailbox LeadOS and the Dudestrap API use.
SMTP_HOST=$SMTP_HOST
SMTP_PORT=${SMTP_PORT:-465}
SMTP_USERNAME=$SMTP_USERNAME
SMTP_PASSWORD=$SMTP_PASSWORD
IMAP_HOST=${IMAP_HOST:-imappro.zoho.in}
IMAP_PORT=${IMAP_PORT:-993}
IMAP_USERNAME=${IMAP_USERNAME:-$SMTP_USERNAME}
IMAP_PASSWORD=${IMAP_PASSWORD:-$SMTP_PASSWORD}
REOON_API_KEY=${REOON_API_KEY:-}
EOF
umask 022
chown -R sellbird:sellbird "$HOME_DIR"

say "writing the sales settings"
as_sellbird python - <<'PY'
import os, yaml
from pathlib import Path
home = Path(os.environ["SELLBIRD_HOME"])
local = home / "sellbird.local.yaml"
base = local if local.exists() else home / "sellbird.yaml"
if not base.exists():
    base = Path("/opt/sellbird-venv/share/sellbird/sellbird.yaml")
cfg = yaml.safe_load(base.read_text(encoding="utf-8"))
cfg["persona"].update({"name": "Rohan", "company": "Tanz Corp", "role": "Business Development",
                       "email": os.environ["SB_FROM"], "linkedin": "", "tone": "plain, specific, friendly"})
if cfg["product"].get("name") in ("", "Your Product", None):
    cfg["product"]["name"] = "Tanz Corp"
    cfg["product"]["description"] = ("Software and digital marketing agency: websites, booking and lead-capture "
                                     "funnels, custom apps and local search for small businesses.")
cfg["icp"]["geography"] = ["Austin, TX", "Dallas, TX", "London", "Toronto", "Sydney"]
cfg["icp"].setdefault("titles", [])
for t in ["Owner", "Founder", "Managing Partner", "Practice Manager", "Office Manager", "Director"]:
    if t not in cfg["icp"]["titles"]:
        cfg["icp"]["titles"].append(t)
email = cfg["channels"]["email"]
email.update({"enabled": True, "provider": "smtp", "max_daily_sends": 20, "require_approval": True,
              "send_to_risky": False, "max_bounce_rate": 0.05})
email["send_window"] = {"start": "08:30", "end": "16:30", "weekdays_only": True, "recipient_timezone": True}
cfg["usage"]["quiet_hours"] = {"start": "23:30", "end": "07:00", "timezone": "Asia/Kolkata"}
cfg["usage"]["max_daily_claude_percent"] = 80
comp = cfg.setdefault("compliance", {})
comp["postal_address"] = os.environ.get("SB_POSTAL") or comp.get("postal_address") or ""
public = ["gov.uk", "nhs.uk", "nhs.net", "police.uk", "parliament.uk", "ac.uk", "sch.uk", "gc.ca",
          "gov.au", "edu.au", "govt.nz", "gov.ie", "gov.ae", "gov.sg", "edu.sg", "europa.eu"]
dnc = [e for e in (comp.get("do_not_contact") or []) if "." in str(e)]
comp["do_not_contact"] = dnc + [e for e in public if e not in dnc]
comp.setdefault("precleared", {})["sender_country"] = "IN"
tmp = local.with_suffix(".tmp")
tmp.write_text(yaml.safe_dump(cfg, default_flow_style=False, sort_keys=False), encoding="utf-8")
os.replace(tmp, local)
from sellbird.config import load_config
c = load_config()
print(f"  sender {c.persona.name} <{c.persona.email}> | approval {c.channels.email.require_approval} "
      f"| {c.channels.email.max_daily_sends}/day | postal address: {c.compliance.postal_address or 'MISSING'}")
PY

say "turning on the free buying signals"
as_sellbird python -m sellbird signals --confirm free 2>&1 | grep -iE "confirmed|error" || true

if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] && ! grep -q "Tanz" "$HOME_DIR/skills/product_knowledge.md" 2>/dev/null; then
  say "learning Tanz Corp from www.tanzcorp.in with Claude (a few minutes)"
  as_sellbird python -m sellbird train https://www.tanzcorp.in 30 2>&1 | grep -E "Product:|Company:|Training complete|Error|error" || true
  # Training aims the search at its own guess of the market; this one is for clients abroad.
  as_sellbird python - <<'PY'
import os, yaml
from pathlib import Path
p = Path(os.environ["SELLBIRD_HOME"]) / "sellbird.local.yaml"
cfg = yaml.safe_load(p.read_text(encoding="utf-8"))
cfg["icp"]["geography"] = ["Austin, TX", "Dallas, TX", "London", "Toronto", "Sydney"]
p.write_text(yaml.safe_dump(cfg, default_flow_style=False, sort_keys=False), encoding="utf-8")
PY
elif [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  say "CLAUDE_CODE_OAUTH_TOKEN is not set: skipping training. Set it on the app and run this again."
else
  say "already trained on Tanz Corp: skipping"
fi

say "checking the mailbox"
as_sellbird python - <<'PY' || true
import asyncio
from sellbird.config import load_config, load_env
from sellbird.integrations.mail_provider import get_mail_provider
ok, detail = asyncio.run(get_mail_provider(load_config(), load_env()).test_connection())
print("  " + ("SMTP and IMAP OK" if ok else detail[:160]))
PY

say "restarting Sellbird so it reads the new settings"
for pid in $(ps -o pid,user,args 2>/dev/null | awk 'NR > 1 && $2 == "sellbird" && /-m sellbird (dashboard|run)/ { print $1 }'); do
  kill -TERM "$pid" 2>/dev/null || true
done
say "done. In about 30 seconds: Foreign Deals > Sellbird should say Connected."
