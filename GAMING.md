That `DEPLOY.md` draft already looks solid and clean—no emojis, aligned with `app/`, `infra/`, and `ui/`, and preserves the Docker Compose, Caddy/Nginx/Traefik, Cloudflare, and optional GPU worker instructions.

Here are a few small polish fixes worth applying before saving it as `DEPLOY.md`:

1. **Fix the markdown-linked URL inside the `.env` block:** Under **Main Server Configuration**, `[http://10.0.0.12:9000](http://10.0.0.12:9000)` renders as markdown link syntax inside a raw `.env` snippet—change it to plain `CLIPFORGE_ASR_URL=[http://10.0.0.12:9000](http://10.0.0.12:9000)`.
2. **Fix the broken numbered list indentation:** Under **YouTube**, **Instagram**, and **TikTok**, the third item (`1. Before Google verification...`) restarted at `1.` because of a blank line; renumber them `3.` cleanly.
3. **Fix grammar:** Change `Create an DNS A record` to `Create a DNS A record`.

### Ready-to-Use `DEPLOY.md`

```markdown
# Deploying ClipForge (Server / Production Guide)

This guide covers production deployment of ClipForge on a Linux server using Docker Compose, including HTTPS, PostgreSQL, Bring-Your-Own (BYO) credentials, email configuration, Cloudflare support, and an optional GPU transcription worker.

In the v2.1 architecture, **Local (SQLite + OS Keychain)** is the default fork-and-run mode, while **Server mode** runs on Linux with PostgreSQL, multi-user accounts (`CLIPFORGE_ACCOUNTS=1`), and Caddy HTTPS—using the exact same pipeline code.

ClipForge's production stack runs as three core services:

- **ClipForge Application** (`app`)
- **PostgreSQL Database** (`db`)
- **Caddy Reverse Proxy** (`caddy`, via the `own-https` profile)

For most server deployments, a single properly sized Linux server is the recommended architecture.

---

## Architecture Overview

```text
                Internet
                    │
                    ▼
               Caddy HTTPS
                    │
                    ▼
             ClipForge App
                    │
                    ▼
               PostgreSQL

```

### Service Responsibilities

| Service | Purpose |
| --- | --- |
| ClipForge (`app`) | FastAPI web UI/API, ingest, scoring/reranking, 9:16 rendering, policy engine, outbox publisher |
| PostgreSQL (`db`) | Users, jobs, clips, settings, audit/egress records, usage metrics |
| Caddy (`caddy`) | Automatic HTTPS certificates, reverse proxy, security headers |

---

## Server Requirements

ClipForge performs CPU- and GPU-intensive work across speech transcription, signal extraction, vertical video rendering, and LLM reranking.

| Usage | CPU | RAM | Storage |
| --- | --- | --- | --- |
| Personal | 4 Cores | 8 GB | 100 GB |
| Small Team | 8+ Cores | 16 GB | 200+ GB |
| Heavy Usage | 16+ Cores | 32+ GB | 500+ GB |

### Speech Recognition Performance

Expected baseline transcription throughput:

```text
4 CPU cores ≈ 10x real-time

```

Example:

```text
60-minute video ≈ 6 minutes transcription

```

Actual performance depends on CPU generation, active ASR model, concurrency settings, and whether a GPU worker is attached.

---

## Prerequisites

Before deploying on a Linux server, prepare:

### Linux Server

Recommended distributions:

* Ubuntu 24.04 LTS
* Ubuntu 22.04 LTS
* Debian 12
* Rocky Linux 9

### Docker & Docker Compose

Verify installation:

```bash
docker --version
docker compose version

```

### Domain Name

A public domain is required for HTTPS certificates, OAuth callbacks, platform integrations, and signed media URLs.

Create a DNS `A` record:

```text
clips.example.com -> SERVER_IP

```

### AI Provider

Configure at least one AI provider via `.env` or **Settings -> AI** (supports Google Gemini, OpenAI, Anthropic Claude, xAI Grok, Groq, OpenRouter, Ollama, or OpenAI-compatible endpoints). Without an AI key, ClipForge can still produce clips using numeric signal and transcript scoring.

### Optional Services

* **Google Cloud:** Required for Google Sign-in and YouTube publishing.
* **SMTP Provider:** Required for email verification, password resets, and account confirmation (e.g., Mailgun, Amazon SES, Postmark, SendGrid, SMTP2GO).

---

## Initial Setup

### Step 1: Clone the Repository

```bash
git clone <repository-url> clipforge
cd clipforge

```

### Step 2: Create `.env`

```bash
cp .env.example .env
nano .env

```

### Step 3: Configure Required Values

At minimum, set your domain and database password in `.env`:

```env
CLIPFORGE_DOMAIN=clips.example.com
POSTGRES_PASSWORD=change-me

```

Set your chosen AI provider key or endpoint (for example, `OPENAI_API_KEY` or `GEMINI_API_KEY`), and review source/privacy settings such as `CLIPFORGE_ALLOWED_SITES` and `CLIPFORGE_UPDATE_CHECK`.

### Step 4: Enable Built-In HTTPS

If Caddy on this server manages HTTPS for ClipForge:

```env
COMPOSE_PROFILES=own-https

```

### Step 5: Create Secrets Folder

Create a git-ignored directory for sensitive files, origin certificates, or credential uploads:

```bash
mkdir -p secrets

```

### Step 6: Start Services

```bash
docker compose up -d --build

```

---

## First Startup

First startup may take several minutes while ClipForge initializes the database, creates tables/migrations, sets up storage, and downloads the English speech model (`~480 MB`, downloaded once).

---

## Creating the First Admin

Visit:

```text
https://your-domain

```

Register a standard user account (`CLIPFORGE_ACCOUNTS=1` is enabled for server deployments). Every new account starts as a standard user.

### Promote an Account to Admin

Run on the server:

```bash
docker compose exec app python -m app.admin grant you@example.com

```

### Security Model

Admin privileges can only be granted via the server CLI—never through API calls, browser tools, or frontend forms. Non-admin users requesting `/admin` receive `404 Not Found`.

---

## AI, Rights & Publishing Configuration

### AI Configuration

Sign in as an administrator and open **Settings -> AI** (or configure via `.env`) to select a provider, model, and API key. Outbound transcript excerpts and byte counts are tracked in the local privacy ledger (`egress_log`).

### Source Rights & Posting Policy

ClipForge enforces source permissions (`owned`, `authorized`, `unverified`) and autonomy levels (`L0` manual library-only through `L3` full autopilot) alongside daily caps, quiet hours, veto windows, and a global kill switch. Automated decisions are recorded in `audit_log`, and published posts use idempotency keys plus `remote_handle` reconciliation to prevent duplicate uploads.

Users connect accounts under **Settings -> Connected Apps** using Bring-Your-Own (BYO) developer credentials (no ClipForge-hosted OAuth relay).

---

## Platform Setup (BYO Credentials)

### YouTube (YouTube Shorts)

1. In Google Cloud Console, enable **YouTube Data API v3** and create an OAuth client.
2. Register redirect URI:

```text
https://your-domain/oauth/youtube/callback

```

1. Before Google verification, users may encounter unverified-app warning screens, and token/privacy behavior should be verified on your project.

### Instagram (Instagram Reels)

1. Create a Meta app with **Instagram Login** and **Content Publishing API** (Creator or Business accounts).
2. Register HTTPS redirect URI:

```text
https://your-domain/oauth/instagram/callback

```

1. Instagram requires public HTTPS URLs for media delivery; development mode restricts access to tester accounts until Meta review completes.

### TikTok

1. Create a TikTok for Developers app with **Login Kit** and **Content Posting API** (`user.info.basic`, `video.publish`).
2. Register HTTPS redirect URI:

```text
https://your-domain/oauth/tiktok/callback

```

1. Unaudited apps are restricted by platform policy (such as private/self-only visibility and `L0` restriction on non-owned/authorized content).

### Google Sign-In

In the same Google Cloud project as YouTube Data API v3, register:

```text
https://your-domain/auth/google/callback
https://your-domain/oauth/youtube/callback

```

---

## Email Configuration (SMTP)

Configure SMTP in `.env`:

```env
CLIPFORGE_SMTP_HOST=
CLIPFORGE_SMTP_PORT=
CLIPFORGE_SMTP_USER=
CLIPFORGE_SMTP_PASSWORD=
CLIPFORGE_MAIL_FROM=
CLIPFORGE_VERIFY_EMAIL=1

```

Without SMTP configured, email verification, password resets, and recovery emails are unavailable.

---

## Data Storage & Backups

ClipForge persists state across Docker volumes (`pgdata` and `data`):

| Volume | Contents |
| --- | --- |
| `pgdata` | PostgreSQL database files |
| `data` | Media, rendered clips, settings, and application artifacts |

### Database Backup

```bash
docker compose exec db pg_dump -U clipforge clipforge > backup.sql

```

### Recommended Backup Cadence

* **Daily:** PostgreSQL dump plus `pgdata` and `data` volume snapshots.
* **Weekly:** Offsite backup copy and periodic restore drills.

---

## Capacity Planning & Single-Server Constraint

Tune worker and live recording limits in `.env` according to server CPU/RAM and disk space:

* `CLIPFORGE_JOB_WORKERS` — Maximum concurrent video processing jobs.
* `CLIPFORGE_MAX_LIVE` — Maximum concurrent live stream recordings.

**Single-Server Constraint:** Do not run multiple application containers against the same shared data volume or database without coordinating locks/leases, as concurrent writers can cause duplicate work or race conditions.

---

## YouTube Download Limitations

Datacenter IP ranges can trigger anti-bot checks on YouTube downloads (`Sign in to confirm you're not a bot`). When this happens, ClipForge pauses affected sources and retries later while allowing local uploads and other workflows to continue.

---

## Updating ClipForge

Pull changes and rebuild containers:

```bash
git pull
docker compose up -d --build

```

* **Jobs:** In-flight work pauses and resumes cleanly across restarts.
* **Live Recordings:** Active recordings stop during container restart; already-detected clips continue processing once services return.

---

## Public Access & Reverse Proxies

### Public Registration & Access Control

When `CLIPFORGE_ACCOUNTS=1` is active, new users can sign up unless restricted. Set sensible resource/storage limits in `.env` and consider putting sensitive instances behind Cloudflare Access, Tailscale, Authelia, a VPN, or corporate SSO.

### Existing Nginx or Traefik

If an external reverse proxy handles TLS, omit `COMPOSE_PROFILES=own-https` so ClipForge binds locally (`127.0.0.1:8090`) and proxy traffic using `infra/nginx-clipforge.conf` or `infra/docker-compose.traefik.yml`.

### Cloudflare Proxy Settings

When proxying through Cloudflare:

```env
CLIPFORGE_CLIENT_IP_HEADER=CF-Connecting-IP
CLIPFORGE_UPLOAD_PART_MB=40

```

* Set Cloudflare SSL/TLS mode to **Full (Strict)**, configure `CLIPFORGE_CADDYFILE=Caddyfile.origin`, and place origin certificates in `secrets/`.
* Chunked uploads (`CLIPFORGE_UPLOAD_PART_MB=40`) help handle large files through proxy limits.

---

## Optional GPU Transcription Worker

Offload speech transcription to a separate machine with an NVIDIA GPU, NVIDIA drivers, Docker, and the NVIDIA Container Toolkit.

### Start GPU Worker

On the GPU machine:

```bash
CLIPFORGE_ASR_TOKEN=<shared-secret> \
docker compose -f infra/gpu/docker-compose.yml up -d --build

```

Typical worker defaults: port `9000`, CUDA Parakeet model (`~1.1 GB`), `CLIPFORGE_ASR_BATCH=16`, `CLIPFORGE_ASR_COPIES=1`.

### Main Server Configuration

In `.env` on the main server:

```env
CLIPFORGE_ASR_URL=[http://10.0.0.12:9000](http://10.0.0.12:9000)
CLIPFORGE_ASR_TOKEN=<shared-secret>

```

**Security Warning:** Never expose port `9000` to the public internet. Restrict access to a private network, VPN, or internal subnet. If the GPU worker becomes unreachable, ClipForge falls back to CPU transcription automatically.

---

## Production Checklist

* [ ] Domain DNS `A` record configured
* [ ] HTTPS active (Caddy `own-https` or external proxy + Cloudflare Full (Strict))
* [ ] PostgreSQL running with `POSTGRES_PASSWORD` set
* [ ] AI provider configured and tested
* [ ] SMTP configured (`CLIPFORGE_VERIFY_EMAIL=1`)
* [ ] Backups scheduled and restore tested
* [ ] First admin account created via CLI
* [ ] Upload, rendering, and connected app OAuth flows verified
* [ ] Worker/live concurrency and disk retention limits configured
