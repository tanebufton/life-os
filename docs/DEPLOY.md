# Deploying LifeOS

Docker Compose on any always-on machine, a Cloudflare Tunnel in front (no open ports), Cloudflare Access for login.

## What you need

Measured on the production build. "Idle" is a freshly started container; "after use" is after browsing every page on a dev machine:

| Piece | Memory idle | Memory after use | Notes |
|---|---|---|---|
| `web` | ~110 MB | ~240 MB | Next.js server |
| `worker` | ~70 MB | ~140 MB | reminders, scheduled backups, calendar sync, email polling |
| `mcp` (optional) | ~90 MB | ~150 MB | only if you connect Claude / MCP clients |
| `cloudflared` | small | not measured |

- **Runtime:** about **400 MB** for web + worker, about **550 MB** with MCP. A **1 GB** machine is fine, **2 GB** is comfortable.
- **Building the image on the server** peaked at **~800 MB**, so on a 1 GB machine let GitHub build it and download it instead (see *Updating* below).
- **CPU:** any modern single core is enough. One user, mostly idle. ARM works (Raspberry Pi 4/5, 64-bit OS): the image builds on `linux/arm64` too.
- **Disk:** the image is **1.55 GB unpacked (302 MB to download)**, so allow **4 GB** for Docker plus the volume. The database itself is small (the seeded demo is ~240 KB; a few years of heavy use is tens of MB). SQLite needs a real disk (not a network share).
- **Network:** outbound only. No inbound ports, no public IP, no TLS to manage.
- **Cost:** a Raspberry Pi or old laptop you own is $0; a small VPS (1–2 GB) is roughly $4–6 a month. Cloudflare Tunnel and Access (free plan, up to 50 users) cost nothing. R2 backups are effectively free at this size.
- **Does not work:** Cloudflare Workers/Pages, Vercel or other serverless hosts (it needs a long-running process and a local disk).

## 1. On the server

```bash
# Docker + Compose installed. Then:
git clone https://github.com/<you>/life-os.git && cd life-os
cp .env.example .env        # fill in the values as you go below
```

## 2. Cloudflare Tunnel
Zero Trust → **Networks → Tunnels → Create tunnel (Cloudflared)**. Copy the token into `.env` as `CLOUDFLARE_TUNNEL_TOKEN`. Add a **public hostname** (e.g. `life.example.com`) with service **HTTP → `web:3000`**. Put `LIFEOS_BASE_URL=https://life.example.com` in `.env`.

## 3. Cloudflare Access (the login)
Zero Trust → **Access → Applications → Add → Self-hosted**, for the same hostname, with a policy that allows only your email. Then:
- Copy the **Application Audience (AUD) tag** to `LIFEOS_CF_AUD`, and your team name (`<team>.cloudflareaccess.com`) to `LIFEOS_CF_TEAM_DOMAIN`. With these set, LifeOS verifies the signed Access token on every request, so nothing that reaches the app by another route can pretend to be you.
- **Only you:** set `LIFEOS_ADMIN_EMAIL` to your address. LifeOS then also requires the token's email to match, which matters if one Access application (and so one AUD tag) covers several of your sites: Cloudflare alone lets everyone on that policy reach every site. Set `LIFEOS_FAIL_CLOSED=1` too and LifeOS refuses all requests whenever the Access settings are missing, instead of running open. An admin email without the team name and AUD tag also refuses everything.
- **Session length:** set the application's session duration to what you like. When it ends, LifeOS keeps what you were typing, shows "Your session has expired", and saves automatically once you sign in again (it opens a new tab for that).
- **The most secure setup opens nothing.** Leave the Cloudflare hostname fully behind Access, add **no Bypass policies**, and use the options below for everything that can't sign in through a login page:

| Need | Don't open it publicly. Instead |
|---|---|
| Chrome extension, iOS Shortcuts, scripts, REST API | Use them over **Tailscale** (see below). `/api/v1/*` is blocked at Cloudflare Access (no policy), and reachable only on your tailnet |
| Telegram bot | Leave it on **Polling** (the default). The worker asks Telegram for messages, so no inbound URL exists |
| Email to tasks | Use **IMAP** (`LIFEOS_IMAP_*`), which is outbound only |
| Claude / MCP | Tailscale (already the recommended route) |
| Calendar in Google Calendar | Needs a public URL (Google fetches it). Either skip it, or open `/api/ical/*` alone. Apple/Outlook on a device that's on your tailnet can use the tailnet address |

If you do need a public path (Telegram webhook, the inbound email webhook, a public calendar feed), add a Bypass policy for **that one path only**. Every such path is protected as follows:

| Path | Protected by | Extra hardening |
|---|---|---|
| `/api/v1/*` | API token: stored hashed, scoped (read-only or read & write, limited to chosen areas), optional expiry, 120 requests/min per token | 10 bad tokens from an address locks it out for 10 minutes; 1 MB body cap; revocable |
| `/api/telegram/*` | URL secret **and** Telegram's secret-token header (both must match), only the linked chat is obeyed | webhook mode only; throttled; 200 KB cap |
| `/api/inbound/*` | secret (send it in the `x-lifeos-secret` header, not the URL) or a write-scoped token | throttled; 10 MB cap |
| `/api/ical/*` | secret in the URL, read-only | throttled; `Referrer-Policy: no-referrer`, `no-store` |

Responses are generic (a wrong secret is always a plain 404), nothing is allowed cross-origin, and every page sends `nosniff`, `no-referrer`, `frame-deny` and a microphone-only permissions policy.

## 4. Start
```bash
docker compose up -d --build          # or just `up -d` with a prebuilt image
docker compose ps                     # web should become "healthy"
docker compose --profile mcp up -d    # optional: the MCP server
```
Open your hostname, sign in through Access, then **Settings**: switch off features you don't want, set your timezone, and set up **Backup to Cloudflare R2** (press *Back up now & verify*). The worker runs the schedule.

## Lock it to the tunnel (recommended)
This makes Cloudflare the **only** way in. Nothing on the server listens on a public, LAN or tailnet address, and the app itself refuses any request that didn't come through Cloudflare Access, so even someone already on your network, your tailnet or the server gets a 403.

There are five layers; each one alone would stop a stray request, together they mean one mistake can't open it.

**1. No ports on the host.** `docker-compose.yml` publishes nothing: `cloudflared` reaches `web` (and `mcp`) over Docker's own network. Check with `docker compose ps` (the PORTS column shows only `3000/tcp`, no `0.0.0.0:` or `127.0.0.1:`) and `sudo ss -tlnp` (nothing on 3000 or 3737). If you used `tailscale serve` for LifeOS before, turn it off: `sudo tailscale serve reset`.

*Shared tunnel on the host?* If one cloudflared on the host (not the one in this compose file) serves all your apps and LifeOS's hostname points at `http://localhost:3000`, add `COMPOSE_FILE=docker-compose.yml:docker-compose.localhost.yml` to `.env`. That publishes the ports on 127.0.0.1 only, and layer 2 still refuses anything there without an Access token. It also stops starting the bundled `cloudflared` (so `CLOUDFLARE_TUNNEL_TOKEN` isn't needed), as two connectors would split the tunnel's traffic.

**2. The app checks Cloudflare's signature on every request.** In `.env`:
```bash
LIFEOS_CF_TEAM_DOMAIN=<team>            # as in step 3
LIFEOS_CF_AUD=<Application Audience tag>
LIFEOS_ADMIN_EMAIL=<your email>
LIFEOS_TUNNEL_ONLY=1
LIFEOS_CF_SERVICE_TOKEN_IDS=<client id>.access   # see 4; comma separated if several
LIFEOS_MCP_TOKEN=<openssl rand -hex 24>          # if you run MCP
```
With `LIFEOS_TUNNEL_ONLY=1` every path, `/api/v1`, `/api/inbound`, `/api/ical` and `/api/telegram` included, needs a valid, signed Cloudflare Access token for your application (on top of the API token or secret those paths already need). Only `/api/health` is exempt, for Docker's health check; it says nothing but "ok". Missing Access settings refuse everything rather than leaving the app open. The MCP server checks the same token, and won't start without `LIFEOS_MCP_TOKEN`.

**3. cloudflared checks it too.** Zero Trust → Networks → Tunnels → your tunnel → **Public hostname** → edit → *Additional application settings* → **Access** → turn on **Protect with Access** (enforce Access JWT validation), with your team name and the same AUD tag. Now the tunnel itself drops anything without a valid Access token before it reaches LifeOS.

**4. Cloudflare Access covers everything, with no Bypass.** One self-hosted Access application for the LifeOS hostname (and the MCP hostname, below), with:
- an **Allow** policy for your email only, and
- a **Service Auth** policy for a service token (Access → Service credentials → **Service tokens** → Create; copy the Client ID and Secret, and put the Client ID in `LIFEOS_CF_SERVICE_TOKEN_IDS`).
- **No Bypass policies** on any path.

A service token reaches only the API and MCP, never the web pages, and only if its Client ID is listed.

**Your tools, through the tunnel:**
- **Chrome extension:** use `https://life.example.com` as the address, and in its options fill in the *Cloudflare Access service token* (Client ID and Secret).
- **Scripts, iOS Shortcuts:** send `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers with each request, plus `Authorization: Bearer <API token>` as before.
- **Claude / MCP:** add a second public hostname on the tunnel, e.g. `lifeos-mcp.example.com` → `http://mcp:3737`, covered by the same Access application (add it to the application's hostnames, so the AUD tag is the same), with *Protect with Access* on. Then:
  ```bash
  claude mcp add --transport http lifeos https://lifeos-mcp.example.com/mcp \
    --header "Authorization: Bearer <LIFEOS_MCP_TOKEN>" \
    --header "CF-Access-Client-Id: <client id>" --header "CF-Access-Client-Secret: <secret>"
  ```
- **Telegram:** polling mode (the default) works; webhook mode can't.
- **Email to tasks:** IMAP works; the inbound webhook can't.
- **Calendar feed (`/api/ical`):** Google Calendar and phone calendar apps can't sign in to Access, so the feed only works from tools that can send the service-token headers.

**5. The server's firewall.** Nothing needs to come in (the tunnel is outbound only), so refuse all inbound traffic and keep SSH on Tailscale:
```bash
sudo ufw default deny incoming && sudo ufw default allow outgoing
sudo ufw allow in on tailscale0 to any port 22 proto tcp
sudo ufw enable && sudo ufw status verbose
```
(Docker's published ports skip ufw, which is one more reason layer 1 publishes none.) In your VPS provider's panel, a cloud firewall with no inbound rules does the same one level up.

**Check it.** From a machine on your tailnet: `curl -sS -m 5 http://<server>:3000/` should fail to connect. From anywhere: `curl -sS -o /dev/null -w '%{http_code}\n' https://life.example.com/api/v1/tasks` should be a redirect to the Access login (302) or 403, never 200 or 401. On the server: `docker compose exec web node -e "fetch('http://127.0.0.1:3000/api/v1/tasks').then(r=>console.log(r.status))"` prints `403`.

## Tailscale for the API, extension and MCP
Not with *Lock it to the tunnel* above: use this only if you'd rather reach the API and MCP over your tailnet. Publish the ports on the host's loopback by adding `COMPOSE_FILE=docker-compose.yml:docker-compose.localhost.yml` to `.env`, run `./update.sh`, install Tailscale on the host, then:
```bash
tailscale serve --bg --https=443 http://127.0.0.1:3000      # the app, on your tailnet only
```
Use `https://<machine>.<tailnet>.ts.net` as the address in the Chrome extension and in scripts. Requests that arrive this way carry no Cloudflare login token, so with `LIFEOS_CF_*` set **the web UI refuses them (403) while the token-authenticated `/api/v1/*` paths work**. That is intended: the UI is only reachable through Cloudflare Access, the API only through your tailnet. Use Tailscale ACLs to limit which devices can reach the host.
Don't skip Cloudflare Access and rely on the tailnet alone for the UI unless you trust every device on it: without `LIFEOS_CF_*` the UI has no login of its own.

## MCP (Claude and other bots) over Tailscale
With *Lock it to the tunnel*, use the MCP steps there instead. Otherwise set `LIFEOS_MCP_TOKEN` (`openssl rand -hex 24`), start the `mcp` profile, then on the host:
```bash
tailscale serve --bg --https=8443 http://127.0.0.1:3737
claude mcp add --transport http lifeos https://<machine>.<tailnet>.ts.net:8443/mcp --header "Authorization: Bearer <token>"
```

## Updating
Before LifeOS changes your database's structure for a new version it **saves a complete copy next to it** (`lifeos.db.pre-upgrade-v<old>-<time>`, the newest three are kept), then upgrades in place. If an upgrade ever misbehaves, stop the app and copy that file over `lifeos.db`. Your R2 backup is the second safety net. New versions only add to the database; they never delete or rewrite your existing tasks, notes or settings. The tests include upgrading a real database from the previous release and checking every row survives.

Run `./update.sh`. It pulls the code, gets the image for that commit, restarts what changed and clears the previous image.

**Let GitHub build the image (recommended).** Every push to `main` runs `.github/workflows/image.yml`, which builds the image natively for Intel (`linux/amd64`) and ARM (`linux/arm64`) and publishes it to GitHub's registry as `ghcr.io/<you>/life-os:sha-<commit>`. The server then only downloads it: an update takes well under a minute, uses no CPU or build memory (so a 1 GB machine is fine), and needs no build cache on disk. One-time setup:

1. After the first run of the workflow (repo → **Actions** → *Image*), open the package (your profile → **Packages** → *life-os* → **Package settings**) and make sure its visibility is **Private**. The image is built from public code, but it contains the Next.js Server Actions key, so keep it to yourself.
2. Create a token for the server: GitHub → Settings → Developer settings → **Personal access tokens (classic)** → scope **`read:packages`** only, no expiry or a long one.
3. On the server: `docker login ghcr.io -u <your GitHub user>` and paste the token as the password (Docker keeps it in `~/.docker/config.json`).
4. Add `LIFEOS_REGISTRY_IMAGE=ghcr.io/<your GitHub user, lower case>/life-os` to `.env`.

If you run `./update.sh` straight after pushing, it waits for GitHub to finish (checking every 15s, up to 15 minutes, `LIFEOS_PULL_WAIT` in seconds to change that). If the image can't be downloaded (not signed in, the workflow failed, no network to ghcr.io), it says why and builds on the server instead, so an update never gets stuck. `./update.sh --build` always builds on the server.

**Or build on the server.** Leave `LIFEOS_REGISTRY_IMAGE` unset and `./update.sh` builds the image itself (cached, so usually a minute or two on a small machine). By hand: `git pull && docker compose up -d --build`.

Database migrations run automatically on start. The data lives in the `lifeos-data` volume and survives updates.

## Encryption at rest
Set `LIFEOS_DB_KEY` in `.env` to a long random secret (`openssl rand -base64 32`), save the same value in your password manager, and run `./update.sh` (or `docker compose up -d`). On that start LifeOS:

1. writes an encrypted copy of the database, checks it opens with the key, passes the integrity check and holds exactly the same rows,
2. only then swaps it in, keeping the unencrypted original as `lifeos.db.pre-encryption-<time>` for 7 days (then it's deleted automatically; delete it sooner once you're happy),
3. encrypts the existing upgrade and restore safety copies in place.

If any step fails, the original is left as it was and the app stops with the reason in `docker compose logs web`. From then on, the safety copies and backup snapshots are encrypted too, and Settings → Sign-in & security shows ✓ next to *Database encrypted on disk*.

What it protects: a copy of the disk, a VPS snapshot or the Docker volume is unreadable without the key. What it doesn't: someone who gets into the running server, since the key is in `.env` there.

- **Missing or wrong key:** the app refuses to start and says so (it never opens an empty database in place of yours). Put the right key back in `.env`.
- **Inspecting the file by hand:** it's standard SQLCipher 4, so `sqlcipher lifeos.db` then `PRAGMA key = '<your key>';` opens it.
- **Turning it off** isn't automatic. Restore a backup onto an install without a key instead.

## Backups and recovery
Primary protection is the R2 backup (encrypted with your passphrase, verified after every upload). Put `LIFEOS_BACKUP_SECRET` and `LIFEOS_BACKUP_PASSPHRASE` in `.env` rather than Settings; LifeOS then never keeps them in the database, and removes a copy typed into Settings earlier. The worker log warns at start-up if the passphrase or the database key is missing.

**To recover on a new machine** you need two secrets from your password manager: `LIFEOS_DB_KEY` and the backup passphrase. Install as above, put `LIFEOS_DB_KEY` and `LIFEOS_BACKUP_ENDPOINT/BUCKET/KEY_ID/SECRET/PASSPHRASE` in `.env`, start it, open Settings → Data → Backup, and **Restore**. Backups made before encryption was turned on restore too (they only need the passphrase).

**Practise it once:** check that both secrets in your password manager match `.env` on the server, then press **Verify** next to the newest backup in Settings → Data → Backup. It downloads that backup, decrypts it with the passphrase and integrity-checks it with the database key, without touching your live data.

Local copy any time: `docker compose exec web node -e "const D=require('better-sqlite3-multiple-ciphers'),d=new D('/data/lifeos.db');if(process.env.LIFEOS_DB_KEY){d.pragma(\"cipher='sqlcipher'\");d.pragma('legacy=4');d.key(Buffer.from(process.env.LIFEOS_DB_KEY))}d.exec(\"VACUUM INTO '/data/copy.db'\")"` (the copy is encrypted with the same key).

## Troubleshooting
- **403 Forbidden on every page:** the Access token isn't being verified. Check `LIFEOS_CF_TEAM_DOMAIN` (just the team name or the full `team.cloudflareaccess.com`) and `LIFEOS_CF_AUD`, and that the hostname is protected by that Access application.
- **"Invalid Server Actions request" / saves failing:** `LIFEOS_BASE_URL` must match the public hostname exactly.
- **Chrome extension can't reach it:** with *Lock it to the tunnel*, check the service token in its options and that its Client ID is in `LIFEOS_CF_SERVICE_TOKEN_IDS`. Otherwise use the Tailscale address (above).
- **403 on the API or MCP in tunnel-only mode:** the request had no Access token. Check the Service Auth policy, the `CF-Access-Client-*` headers, and `LIFEOS_CF_SERVICE_TOKEN_IDS`.
- **Telegram bot silent:** the worker must be running (polling mode). Check `docker compose logs worker`.
- **"Too many requests" (429):** an address was locked out after 10 bad credentials, or a token passed 120 requests a minute (`LIFEOS_RATE_LIMIT_PER_MIN`). It clears by itself.
- **Container restarts, "unable to open database":** the volume must be writable by uid 1000 (`node`). With a bind mount: `chown 1000:1000 ./data`.
- **Logs:** `docker compose logs -f web worker`.
