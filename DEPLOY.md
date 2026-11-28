# Deploying ClipForge

This guide covers production deployment of ClipForge on a Linux server using Docker Compose, including HTTPS, PostgreSQL, Bring-Your-Own (BYO) credentials, email configuration, Cloudflare support, and an optional GPU-accelerated transcription worker.

ClipForge's production stack runs as three core services:

- ClipForge Application (`app`)
- PostgreSQL Database (`db`)
- Caddy Reverse Proxy (`caddy`, via the `own-https` profile)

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
| PostgreSQL (`db`) | Users, jobs, metadata, settings, audit/egress records, usage metrics |
| Caddy (`caddy`) | Automatic HTTPS certificates, reverse proxy, security headers |

---

## Server Requirements

ClipForge performs significant CPU- and GPU-intensive work across speech transcription, video rendering, caption generation, clip extraction, and AI processing pipelines.

| Usage | CPU | RAM | Storage |
| --- | --- | --- | --- |
| Personal | 4 Cores | 8 GB | 100 GB |
| Small Team | 8+ Cores | 16 GB | 200+ GB |
| Heavy Usage | 16+ Cores | 32+ GB | 500+ GB |

### Speech Recognition Performance

Expected baseline transcription speed:

```text
4 CPU cores ≈ 10x real-time

```

Example:

```text
60-minute video ≈ 6 minutes transcription

```

Actual performance depends on CPU generation, active model, concurrent workloads, and whether a GPU worker is attached.

---

## Prerequisites

Before deploying on a Linux server, ensure you have:

### Linux Server

Recommended distributions:

- Ubuntu 24.04 LTS
- Ubuntu 22.04 LTS
- Debian 12
- Rocky Linux 9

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

- **Google Cloud:** Required for Google Sign-in and YouTube publishing.
- **SMTP Provider:** Required for password resets, email verification, and account confirmation (e.g., Mailgun, Amazon SES, Postmark, SendGrid, SMTP2GO).

---

## Initial Setup

### Step 1: Get the Source

Clone the repository on the server:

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

At minimum, configure:

```env
CLIPFORGE_DOMAIN=clips.example.com
POSTGRES_PASSWORD=change-me

```

Configure at least one AI provider (such as `OPENAI_API_KEY` or `GEMINI_API_KEY`) and review settings such as `CLIPFORGE_ALLOWED_SITES` and `CLIPFORGE_UPDATE_CHECK`.

### Step 4: Enable Built-In HTTPS

If ClipForge is the only service running on the server:

```env
COMPOSE_PROFILES=own-https

```

This activates the bundled Caddy configuration.

### Step 5: Create Secrets Folder

Create a git-ignored directory for certificate or secret files:

```bash
mkdir -p secrets

```

### Step 6: Start Services

```bash
docker compose up -d --build

```

---

## First Startup

The first startup may take several minutes while ClipForge initializes the database, creates schemas/migrations, sets up storage, and downloads the English speech model (`~480 MB`, downloaded once).

---

## Creating the First Admin

Visit:

```text
https://your-domain

```

Create an account normally (`CLIPFORGE_ACCOUNTS=1` is enabled for server deployments). Every new account begins as a standard user.

### Promote an Account to Admin

Run on the server:

```bash
docker compose exec app python -m app.admin grant you@example.com

```

### Security Model

Administrator access can only be granted through the server CLI. It cannot be granted using browser tools, API calls, database forms, or frontend requests. Non-admin users requesting `/admin` receive `404 Not Found`.

---

## AI, Rights & Publishing Configuration

### AI Configuration

After signing in as an administrator, open **Settings -> AI** (or configure via `.env`) to set the provider, API key, and model. Outbound transcript excerpts and byte counts are tracked in the local privacy ledger (`egress_log`).

### Source Rights & Posting Policy

ClipForge enforces source permissions (`owned`, `authorized`, `unverified`) and autonomy levels (`L0` manual library-only through `L3` full autopilot) alongside daily caps, minimum spacing, quiet hours, veto windows, and a global kill switch. Automated decisions are recorded in `audit_log`, and published posts use idempotency keys plus `remote_handle` reconciliation to prevent duplicate uploads.

Users connect accounts under **Settings -> Connected Apps** using Bring-Your-Own (BYO) developer credentials with no ClipForge-hosted relay.

---

## Platform Setup (BYO Credentials)

### YouTube (YouTube Shorts)

1. In Google Cloud Console, create a Web Application OAuth client and enable **YouTube Data API v3**.
2. Register redirect URI:

```text
https://your-domain/oauth/youtube/callback

```

1. Before Google API verification, users may see warning screens and token/privacy behavior should be verified on your project.

### Instagram (Instagram Reels)

1. Create a Meta app with **Instagram Login** and **Content Publishing API** (Creator or Business accounts).
2. Register HTTPS redirect URI:

```text
https://your-domain/oauth/instagram/callback

```

1. Development mode restricts access to tester accounts before Meta review. Because Instagram downloads media from signed URLs generated by ClipForge, public HTTPS is required and local-only deployments will not work.

### TikTok

1. Create a TikTok for Developers app and enable **Login Kit** and **Content Posting API** (`user.info.basic`, `video.publish`).
2. Register HTTPS redirect URI:

```text
https://your-domain/oauth/tiktok/callback

```

1. Before TikTok approval/audit, posts are restricted to private/self-only visibility and enforced by ClipForge's policy rules.

### Google Sign-In

In the same Google Cloud project as YouTube Data API v3, register:

```text
https://your-domain/auth/google/callback
https://your-domain/oauth/youtube/callback

```

---

## Email Configuration (SMTP)

Configure SMTP credentials in `.env`:

```env
CLIPFORGE_SMTP_HOST=
CLIPFORGE_SMTP_PORT=
CLIPFORGE_SMTP_USER=
CLIPFORGE_SMTP_PASSWORD=
CLIPFORGE_MAIL_FROM=
CLIPFORGE_VERIFY_EMAIL=1

```

Setting `CLIPFORGE_VERIFY_EMAIL=1` requires users to verify email ownership. Without SMTP configured, password resets, email verification, and recovery emails are unavailable.

---

## Data Storage & Backups

ClipForge primarily stores data in two Docker volumes:

| Volume | Contents |
| --- | --- |
| `pgdata` | PostgreSQL database |
| `data` | Videos, clips, AI settings, assets |

### Database Backup

```bash
docker compose exec db pg_dump -U clipforge clipforge > backup.sql

```

### Recommended Backup Strategy

- **Daily:** PostgreSQL dump, `pgdata` snapshot, and `data` snapshot.
- **Weekly:** Offsite backup and periodic restore verification.

---

## Capacity Planning & Single-Server Constraint

- `CLIPFORGE_JOB_WORKERS` — Maximum simultaneous video processing jobs (increase gradually while watching CPU usage).
- `CLIPFORGE_MAX_LIVE` — Maximum concurrent live stream recordings.

**Single-Server Constraint:** ClipForge assumes one application instance, one database, and one shared storage volume. Do not run multiple application containers against the same data volume, as this can cause duplicate jobs, race conditions, and inconsistent state.

---

## YouTube Download Limitations

Some datacenter IP ranges trigger anti-bot checks (`Sign in to confirm you're not a bot`). Downloads may fail on the server while succeeding from residential networks; ClipForge pauses affected sources and retries later while local uploads and non-YouTube workflows continue.

---

## Updating ClipForge

```bash
git pull
docker compose up -d --build

```

- **Jobs:** In-progress jobs pause and resume later.
- **Live Recordings:** Active recordings stop during restart; already detected clips continue processing after recovery.

---

## Public Access & Reverse Proxies

### Public Registration & Access Control

By default, anyone who reaches the site can create an account when `CLIPFORGE_ACCOUNTS=1` is active. Users consume AI credits, storage, CPU, and rendering capacity, so set sensible limits in `.env` and consider Cloudflare Access, Tailscale, Authelia, VPN gateways, or corporate SSO.

### Existing Nginx or Traefik

If another reverse proxy already manages HTTPS, do not enable `COMPOSE_PROFILES=own-https`. ClipForge binds only to `127.0.0.1:8090`, and you can proxy traffic using `infra/nginx-clipforge.conf` or `infra/docker-compose.traefik.yml`.

### Cloudflare Configuration

When Cloudflare Proxy is enabled:

```env
CLIPFORGE_CLIENT_IP_HEADER=CF-Connecting-IP
CLIPFORGE_UPLOAD_PART_MB=40

```

- Only trusted Cloudflare ranges are accepted for accurate rate limiting, IP logging, and auditing.
- Set SSL/TLS to **Full (Strict)**, use `CLIPFORGE_CADDYFILE=Caddyfile.origin`, and store origin certificates in `secrets/`.
- Chunked uploads (`CLIPFORGE_UPLOAD_PART_MB=40`) help handle large files through proxy request limits.

---

## Optional GPU Transcription Worker

A separate NVIDIA machine (with NVIDIA GPU, driver, Docker, and NVIDIA Container Toolkit) can accelerate transcription and reduce server CPU load.

### Start GPU Worker

On the GPU machine:

```bash
CLIPFORGE_ASR_TOKEN=<shared-secret> \
docker compose -f infra/gpu/docker-compose.yml up -d --build

```

Typical defaults: port `9000`, CUDA Parakeet speech model (`~1.1 GB`), `CLIPFORGE_ASR_BATCH=16`, `CLIPFORGE_ASR_COPIES=1`.

### Main Server Configuration

Add to `.env` on the main server:

```env
CLIPFORGE_ASR_URL=[http://10.0.0.12:9000](http://10.0.0.12:9000)
CLIPFORGE_ASR_TOKEN=<shared-secret>

```

**Security Warning:** Never expose port `9000` to the public internet. Restrict access to private networks, VPNs, or internal infrastructure. If the GPU worker becomes unavailable, ClipForge falls back to CPU transcription automatically.

---

## Production Checklist

- [ ] Domain configured
- [ ] HTTPS working
- [ ] PostgreSQL running
- [ ] AI provider configured
- [ ] SMTP configured
- [ ] Backups tested
- [ ] Admin account created
- [ ] Upload testing completed
- [ ] Clip rendering verified
- [ ] Connected apps verified
- [ ] Storage limits configured
- [ ] Resource limits configured
- [ ] Monitoring in place

---

## Final Notes

```text
1 Linux Server
1 PostgreSQL Instance
1 ClipForge Instance
1 HTTPS Reverse Proxy
