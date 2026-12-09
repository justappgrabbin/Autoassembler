# Self-Hosting AutoMind Studio & Autoassembler

AutoMind Studio runs completely self-hosted on your own machine, Linux VPS, home server, Raspberry Pi, or Docker host—with **zero mandatory cloud accounts or LLM API keys**. All multi-agent workspaces, revocable agent tokens, and verified shared learning persist on your own disk.

---

## Option 1: Docker Compose (Recommended)

1. Copy `.env.example` to `.env` and set a strong `MCP_ADMIN_TOKEN` (32+ random characters):
   ```bash
   cp .env.example .env
   echo "MCP_ADMIN_TOKEN=am_admin_$(openssl rand -hex 24)" >> .env
   ```
2. Build and start the container with a persistent `/data` volume:
   ```bash
   docker compose up -d --build
   ```
3. Verify health:
   ```bash
   curl http://127.0.0.1:3000/api/health
   ```
4. Open `http://<your-server-ip>:3000` in your browser, go to **Settings & MCP**, and enter your `MCP_ADMIN_TOKEN` to unlock the admin control plane.

---

## Option 2: Bare-Metal Linux / macOS (Node.js 22+)

1. Ensure Node.js 22 or newer is installed (`node -v`).
2. Run the one-command launcher:
   ```bash
   chmod +x self-host.sh
   ./self-host.sh
   ```
   On first run, `self-host.sh` creates `.env` (permissions `600`) with an auto-generated `MCP_ADMIN_TOKEN`, installs dependencies, builds `dist/`, and starts the production server on port `3000`.
3. For background service management on Linux, see `deploy/automind.service.example`.

---

## Option 3: Custom Domain with Automatic HTTPS (Caddy)

Point your domain DNS `A`/`AAAA` record to your server, bind AutoMind to `HOST=127.0.0.1`, and use `deploy/Caddyfile.example` for automatic Let's Encrypt HTTPS with immediate flush for MCP Streamable HTTP and NDJSON repair streaming.

---

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listen port |
| `HOST` | `0.0.0.0` | Listen address (`127.0.0.1` when behind Caddy/Nginx) |
| `AUTOMIND_DATA_DIR` | `.automind-data` | Disk path for persistent workspaces, agent hashes, and verified learning (`/data` in Docker) |
| `MCP_ENABLED` | `true` (Docker) / `false` (dev) | Enable `/api/mcp` Streamable HTTP on boot |
| `MCP_ADMIN_TOKEN` | auto-generated if empty | Fixed admin Bearer token to lock down Settings & MCP |
| `GEMINI_API_KEY` | *(optional)* | Only needed for With-LLM Chat/Translation/Synthesis; leave blank for 100% Headless (Zero-LLM) mode |
| `TRUST_PROXY` | `1` | Reverse-proxy hop count (`1` for Caddy/Nginx/Cloudflare Tunnel, `false` if direct) |
| `CORS_ALLOWED_ORIGINS` | *(empty)* | Optional comma-separated list of explicit browser origins allowed on `/api/*` |
| `VITE_DISABLE_GOOGLE_DRIVE` | `false` | Set `true` before `npm run build` for fully air-gapped builds without Google Drive sign-in |

---

## Backups & Recovery

- **Filesystem backup:** Back up `AUTOMIND_DATA_DIR` (or the `automind_data` Docker volume). Every workspace, agent hash, and verified learned solution is stored as atomic JSON files.
- **API / UI backup:** Open **Settings & MCP → Self-Hosting & Portable Deployment → Download Data Backup (.json)** (or call `GET /api/system/backup` with your admin Bearer token).

## Connecting External AI Agents (ChatGPT, AutoMind, MCP Clients)

1. Open **Settings & MCP**, issue a separate revocable Bearer token per agent under **Revocable Agent Credentials & Permissions**.
2. Point your MCP Streamable HTTP client to `https://automind.yourdomain.com/api/mcp` with header `Authorization: Bearer <agent-token>`.
