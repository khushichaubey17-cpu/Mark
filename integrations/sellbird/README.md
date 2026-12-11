# Sellbird for foreign clients

[Sellbird](https://github.com/ethanplusai/sellbird) finds companies abroad,
finds who decides, checks their email address, drafts each cold email, sends
it after you approve it, and reads the replies. LeadOS keeps the accounts:
it starts Sellbird's searches, hands it foreign accounts, and pulls back who
was emailed and who answered.

```
LeadOS (Node)  --HTTP + token-->  Sellbird dashboard (Docker, 127.0.0.1:5565)
  Foreign Deals > Sellbird          + bridge extension (./bridge)
  /api/sellbird/*                   thinks with the Claude Code sign-in on this PC
                                    sends and reads the Zoho mailbox (SMTP + IMAP)
Claude Code  --MCP (docker exec)--> the same Sellbird
```

## Run it

On a PC (Windows' Application Control policy blocks Sellbird's Python
packages on the host, so it runs in Docker):

```bash
docker compose -f integrations/sellbird/compose.yml up -d --build
```

The image fetches Sellbird's source at the pinned commit (`25ec839`), unchanged,
and adds `bridge/`. Locally it shares your `~/.claude` folder, so Sellbird's
writing uses the Claude account signed in on this machine. Its config, `.env`,
trained knowledge and database live in the `sellbird_sellbird-home` volume.

Open the dashboard with the link it prints: `docker logs sellbird`. Replace
port 5555 in the link with **5565**. Start the heartbeat from the Actions card,
or set `SELLBIRD_AUTOSTART=true` to start it whenever the container starts.

## Connect LeadOS

In `server/.env` (see `server/.env.example`):

```
SELLBIRD_URL=http://127.0.0.1:5565
SELLBIRD_TOKEN=<docker exec sellbird cat /data/sellbird/data/dashboard-token>
```

The **Foreign Deals > Sellbird** tab then shows the pipeline, runs searches
(business types x cities, free on OpenStreetMap), syncs every 15 minutes, and
pushes foreign accounts that have a website. Approving email stays in
Sellbird's Outbox. LeadOS's own sender refuses any account Sellbird holds, so
nobody is emailed from both.

## MCP

`.mcp.json` at the repo root registers Sellbird's MCP server for Claude Code:
`docker exec -i sellbird python -m sellbird mcp`. You approve it once when
Claude Code asks. It gives 26 tools: Sellbird's own (today, outbox_list,
conversations_list, discover_estimate, sending_pause, offer_suggest...) plus
`leados_export` and `leados_import` from the bridge. Through MCP an agent can
read, estimate, propose and pause; it can never approve, send or resume.

## What the bridge adds

| | |
|---|---|
| `POST /api/leados/import` | LeadOS accounts and contacts in. Addresses are graded (verified, risky, guess, invalid); only deliverable ones are ever sent to |
| `GET /api/leados/export` | Companies, people, email grades, Outbox counts and reply intent, for the sync |
| `POST /api/leados/discover`, `/estimate` | A search with LeadOS's own business types and cities, at most 40 searches, cost shown first |
| Read-only inbox | Sellbird's IMAP reader marks up to 50 unread emails as read every cycle. The bridge reads with EXAMINE + BODY.PEEK, so the mailbox owner's mail stays unread |
| Hold: no postal address | Cold email waits until `compliance.postal_address` is set (CAN-SPAM). Sellbird alone would send without one |
| Hold: replies unreadable | While IMAP sign-in fails, every follow-up waits, so nobody who already replied gets a follow-up |
| `POST /api/leados/exclude`, `/restore` | A company LeadOS ruled out is suppressed and parked: never re-read, no verification credit spent, its unwritten people set aside. Restore undoes exactly that, and never lifts an opt-out |

## Scoring and exclusions (LeadOS)

Every sync scores each foreign account 0-100 (`server/src/lib/foreignQuality.js`):
Reach 35 (verified or catch-all address, owner named), Need 40 (no online booking,
unclaimed Google listing, no SEO markup, stale content, hidden from AI search, thin
site, rating under 4, outside the Maps top 3; minus 12 when an agency is credited on
the site), Intent 25 (Google or Meta ads, hiring, funding, 100+ reviews, and how they
replied). The Sellbird tab lists accounts best first, with the reasons beside the score.

Public bodies (NHS, .gov, universities), chain outlets and listing pages are excluded on
sync and sent to Sellbird's exclude route. Sellbird's own `compliance.do_not_contact` also
carries the public-body domain endings (it refuses one-label entries like `gov`, so US
.gov/.edu are caught by LeadOS). Exclude and Restore on each row overrule the rules; a
restore sticks.

## Mail monitor and one pool of companies

**Foreign Deals > Mail** shows every cold email and reply in one place: drafts to approve
(full text, recipient, title, address grade, step), scheduled, sent, failed, and reply
threads. Approve and Reject there go straight to Sellbird's Outbox (leads only); nothing
sends without that click. LeadOS's own SMTP sends are listed beside Sellbird's.

The engines feed each other: every background sync first hands Sellbird the foreign accounts
LeadOS's engines found (`SELLBIRD_AUTO_PUSH`, on by default), then pulls Sellbird's finds
back. A company both found stays one account, marked Both.

Searches translate common phrasings OpenStreetMap doesn't map ("law firm" becomes
"lawyer"); the estimate lists what it renamed and anything it can't search.

Team-page scrapes can read a website button as a person ("Play Video"). A tick step sets
those aside and rejects any draft already written for them, and a send rule cancels them
as a last line.

## Email checks

`REOON_API_KEY` in Sellbird's `.env` grades every address (the free plan: 20 checks a day
plus 100 one-off credits). LeadOS's own sender uses the same key: each recipient is checked
once, stored on the contact, and only verified addresses are sent (catch-all with
`OUTREACH_SEND_RISKY=true`).

## Claude quota

Sellbird stops thinking at `usage.max_daily_claude_percent` (60 here) of the Claude plan's
window, to leave room for your own Claude Code work, and resumes on its own when the window
resets. Raise it in the config if Sellbird should take more.

Tests: `docker run --rm --entrypoint sh tanz/sellbird:25ec839 -c "pip install -q --user pytest pytest-asyncio; cd /app && PYTHONPATH=/app python -m pytest -q /opt/sellbird-leados/tests"`

## Before the first email goes out

1. **Turn on IMAP** for the mailbox: Zoho Mail > Settings > Mail Accounts > IMAP Access
   (or the Zoho admin console). Until then replies aren't read and follow-ups are held.
2. **Set the postal address**: Sellbird dashboard > Your company (`compliance.postal_address`),
   and `OUTREACH_POSTAL_ADDRESS` in `server/.env` for LeadOS's own sender.
3. **Pick the offer** every first email ends with: dashboard > Your company.
4. The mailbox is the one the Dudestrap **test** server uses; production Dudestrap mail
   goes from `@dudestrap.com`, so cold email here doesn't touch its reputation. The daily
   cap starts at 20 while `tanzcorp.in` warms up: raise `OUTREACH_DAILY_CAP` and Sellbird's
   `channels.email.max_daily_sends` together.

## Production inside the LeadOS app (no extra Coolify resource)

The LeadOS image carries Sellbird too, switched off. To turn it on in the
existing Coolify app:

1. **Claude sign-in.** On the PC, run `claude setup-token` and copy the token.
2. **Coolify, the LeadOS app:**
   - Persistent Storage, + Add: Volume, name `sellbird-home`, destination
     `/data/sellbird`. (The database volume stays as it is.)
   - Environment variables: `SELLBIRD_EMBEDDED=true` and
     `CLAUDE_CODE_OAUTH_TOKEN=<token from step 1>`. Delete any `SELLBIRD_URL`,
     `SELLBIRD_HOST_HEADER` and `SELLBIRD_TOKEN`: the container sets them itself.
   - Redeploy.
3. **Bring the PC's data over** (settings, mailbox details, trained knowledge,
   companies, drafts). On the PC, in PowerShell:
   ```
   docker compose -f integrations/sellbird/compose.yml stop
   docker run --rm -v sellbird_sellbird-home:/d:ro -v "$env:USERPROFILE\Downloads:/out" alpine tar czf /out/sellbird-home.tgz -C /d .
   scp "$env:USERPROFILE\Downloads\sellbird-home.tgz" root@<server>:/root/import.tgz
   ```
   On the server:
   ```
   docker cp /root/import.tgz <app container>:/data/sellbird/import.tgz && rm /root/import.tgz
   ```
   Then Restart the app in Coolify. On boot the container unpacks
   `import.tgz` (under the volume lock, so never beneath a running Sellbird),
   deletes it, and the token LeadOS uses comes from that data. Delete the
   archive on the PC too: it holds the mailbox password. Leave the PC copy
   stopped: two Sellbirds on one mailbox can email someone twice.

The boot log says what happened: `docker logs <app container> | grep sellbird`.
Sellbird's heartbeat starts by itself (`SELLBIRD_AUTOSTART`, default true).
During a redeploy the new container's Sellbird waits for the old one to stop.
Its dashboard listens on port 5556 inside the container: tunnel to it with
`ssh -L 5565:<container IP>:5556 root@<server>` (the IP is in
`docker inspect <app container>`) and open http://127.0.0.1:5565.

## Production as its own Coolify resource

Sellbird must run on the server for the production LeadOS to reach it. Run it
in one place only: two copies sending from one mailbox can email someone twice.

1. **Claude sign-in.** On the PC, run `claude setup-token` and copy the token it
   prints (a long-lived sign-in for the same Claude account).
2. **Coolify: + New Resource, Docker Compose, this repo, branch `main`.**
   Base Directory `/integrations/sellbird`, Docker Compose Location
   `/compose.coolify.yml`. Turn on **Connect To Predefined Network**. Give it
   **no domain**. Set the environment variable `CLAUDE_CODE_OAUTH_TOKEN` to the
   token from step 1. Deploy.
3. **Bring the PC's data over** (settings, mailbox details, trained knowledge,
   companies, drafts). On the PC:
   ```
   docker compose -f integrations/sellbird/compose.yml stop
   docker run --rm -v sellbird_sellbird-home:/d:ro -v "$env:USERPROFILE\Downloads:/out" alpine tar czf /out/sellbird-home.tgz -C /d .
   scp "$env:USERPROFILE\Downloads\sellbird-home.tgz" root@<server>:/root/
   ```
   On the server (the volume name is in `docker volume ls | grep sellbird-home`):
   ```
   docker stop sellbird
   docker run --rm -v <volume>:/d -v /root:/in alpine sh -c 'rm -rf /d/* /d/.[!.]*; tar xzf /in/sellbird-home.tgz -C /d && chown -R 1000:1000 /d'
   docker start sellbird && rm /root/sellbird-home.tgz
   ```
   The archive holds the mailbox password: delete it from both machines.
4. **LeadOS app in Coolify, environment variables**, then redeploy LeadOS:
   ```
   SELLBIRD_URL=http://sellbird:5556
   SELLBIRD_HOST_HEADER=127.0.0.1:5555
   SELLBIRD_TOKEN=<data/dashboard-token from the volume: unchanged by the move>
   SELLBIRD_DASHBOARD_URL=http://127.0.0.1:5565
   ```
5. **The dashboard** is never public. Open it through a tunnel:
   `ssh -L 5565:127.0.0.1:5565 root@<server>`, then http://127.0.0.1:5565 with
   the token. LeadOS's Open Sellbird button points there.

`SELLBIRD_AUTOSTART=true` (set in `compose.coolify.yml`) starts the heartbeat
whenever the container starts. Check it with `docker logs sellbird | grep autostart`.

## Licence

Sellbird is AGPL-3.0-only. `bridge/` extends it, so it is AGPL-3.0-only too
(`bridge/LICENSE`). LeadOS talks to Sellbird over HTTP only and is not part
of it.
