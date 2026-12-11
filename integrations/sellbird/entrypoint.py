"""Container entrypoint: Sellbird, plus a forwarder for its dashboard.

Sellbird's dashboard only binds to loopback and refuses any Host header that
isn't loopback. Inside a container, loopback is unreachable from outside, so
for `dashboard` a socat forwarder listens on FORWARD_PORT and relays to
127.0.0.1:5555 byte for byte. Callers send Host: 127.0.0.1:5555.

With SELLBIRD_AUTOSTART=true the heartbeat (prospecting, drafting, sending
approved mail, reading replies) starts once the dashboard is up, so a
restarted server container picks up where it left off without a click.
Every other command (run, mcp, train, ...) runs Sellbird directly.
"""

import os
import subprocess
import sys
import time

FORWARD_PORT = os.environ.get("SELLBIRD_FORWARD_PORT", "5556")
TRUTHY = {"1", "true", "yes", "on"}


def autostart_heartbeat() -> None:
    """Ask the dashboard to start the heartbeat, once it answers."""
    import urllib.request

    home = os.environ.get("SELLBIRD_HOME", "/data/sellbird")
    token_file = os.path.join(home, "data", "dashboard-token")
    deadline = time.time() + 300
    while time.time() < deadline:
        try:
            with open(token_file, encoding="utf-8") as f:
                token = f.read().strip()
            request = urllib.request.Request(
                "http://127.0.0.1:5555/api/sellbird/start", data=b"{}", method="POST",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
            with urllib.request.urlopen(request, timeout=15) as response:
                print("[autostart] heartbeat:", response.read().decode()[:200], flush=True)
                return
        except Exception:
            time.sleep(5)
    print("[autostart] the dashboard never answered; start the heartbeat from it.", flush=True)


def main() -> None:
    if sys.argv[1:2] == ["--autostart-heartbeat"]:
        autostart_heartbeat()
        return
    args = sys.argv[1:] or ["dashboard"]
    if args[0] == "dashboard":
        subprocess.Popen(["socat", f"TCP-LISTEN:{FORWARD_PORT},fork,reuseaddr",
                          "TCP:127.0.0.1:5555"])
        if os.environ.get("SELLBIRD_AUTOSTART", "").strip().lower() in TRUTHY:
            subprocess.Popen([sys.executable, os.path.abspath(__file__), "--autostart-heartbeat"])
    os.execvp(sys.executable, [sys.executable, "-m", "sellbird", *args])


if __name__ == "__main__":
    main()
