# ClipForge

![ClipForge App Preview](ui/public/preview.png)

ClipForge turns long-form videos and live streams into `1080 × 1920` (9:16) vertical clips with word-timed captions, hooks, titles, and policy-controlled publishing for YouTube Shorts, Instagram Reels, TikTok, and other short-form platforms.

**Local-first, private, and fork-and-run:** Your media, transcripts, signal tracks, database, and credentials stay on your own machine—no cloud relay or AI markup fees.

- **Ingest:** Paste a YouTube, Twitch, or Kick URL, upload a local recording, or monitor a creator channel live.
- **Score & Rank:** Combines speech transcription, audio intensity, unique-chatter velocity, and optional AI reranking to surface self-contained highlights.
- **Render 9:16:** Produces `1080 × 1920` vertical videos with word-timed captions, gameplay/facecam layouts, hooks, and titles.
- **Review & Publish:** Refine trims and captions in the Clip Inbox, or automate posting with built-in autonomy levels, source rights enforcement, and daily caps.

---

## Why ClipForge?

Most creators produce hours of content but only publish a handful of shareable moments. ClipForge automates the entire repurposing workflow locally:

- **Highlight Detection:** Fuses audio spikes, laughter, unique-chatter velocity, and transcript scoring—with optional LLM reranking.
- **Live Stream Governor:** Monitors streams with a disk-backed ring buffer and automatically defers heavy renders while you are gaming so FPS stays untouched.
- **Safe Automation & Rights Policy:** Enforces source permissions (`owned`, `authorized`, `unverified`), daily posting caps, minimum spacing, quiet hours, veto windows, and a global kill switch.
- **Bring Your Own AI & Credentials:** Connect your own AI keys and platform developer credentials with zero usage markups.
- **Crash-Safe Resume:** Stage-level content-addressed caching and an idempotent posting outbox ensure crashes never duplicate posts or repeat paid AI/ASR work.

---

## Features

### Process Live or Recorded Content

- **Supported Sources:** YouTube videos and live streams, Twitch streams (EventSub WebSocket + IRC), Kick streams, uploaded recordings, and monitored creator channels.
- **Live Ring Buffer:** Captures live streams into rolling 4-second `.ts` segments capped by both disk size and duration (with a free-disk safety margin), flagging any network gaps rather than silently stitching broken footage.
- **Smart Live Triggers:** Detects chat-velocity z-scores (counted by unique chatters to ignore bot spam), audio spikes, laughter, `!clip` commands (broadcaster/mod-restricted), and hotkeys with a 30-second deduplication cooldown.

### Discover the Best Moments

- **Multi-Signal Scoring Core:** Runs fast numeric extractors across the full video, snaps boundaries to sentence edges and silence gaps, and verifies that clips are self-contained without needing prior context.
- **Optional LLM Reranking:** Only candidate windows are sent to your chosen LLM for hook generation, title writing, and final ranking—keeping token costs low. Works completely offline without an AI key using transcript and loudness scoring.
- **Quality Gate:** Evaluated against a labeled golden set (precision@k, recall, mid-sentence boundary rate, cost, and latency per video-hour).

### Gaming Mode & Resource Governor

- **Game-Aware Shorts:** Automatic game detection, game-specific titles and hashtags, chat-participant analysis, and webcam/gameplay split layouts (supporting GTA V/VI, Fortnite, Minecraft, Valorant, League of Legends, Counter-Strike, Rocket League, Apex Legends, Elden Ring, Call of Duty, and more).
- **Zero-Impact Live Governor:** Continuously samples CPU, GPU (NVML), and fullscreen game state with 30-second hysteresis:
  - `IDLE` / `STREAM_LIGHT`: Runs signals, live ASR, and low-priority rendering.
  - `STREAM_HEAVY`: Collects lightweight audio/chat triggers only and automatically defers heavy ASR/rendering until `POST_STREAM`.

Learn more in [GAMING.md](GAMING.md).

### Create & Refine Platform-Ready Vertical Clips

- Generates `1080 × 1920` (9:16) vertical videos with word-timed captions, multiple caption styles, facecam/gameplay layouts, and editable trims, hooks, and titles in the **Clip Inbox**.

### Policy-Controlled Publishing

- **Autonomy Levels (`L0`–`L3`):** Choose between manual library-only (`L0`), inbox review (`L1`), auto-post with a timed veto window (`L2`), or full autopilot (`L3`).
- **Hard Rights Ceilings:** Maximum allowed autonomy is enforced in pure code by `(source_rights, platform)` pairs—`unverified` sources are restricted to `L0`, `authorized` sources cap at `L1` (or `L0` on TikTok), and `owned` sources unlock up to `L3` where permitted.
- **Platform Support:** Direct resumable uploads to **YouTube Shorts** and **Instagram Reels**, with **TikTok** and **Facebook Reels** supported through ClipForge's extensible platform adapter layer.
- **Exactly-Once Outbox:** Tracks `idempotency_key` and persists `remote_handle` before final commit so retries or crashes reconcile cleanly and never double-post.

### Bring Your Own AI & Credentials

- **AI Providers:** Google Gemini, OpenAI, Anthropic Claude, xAI Grok, Groq, OpenRouter, local **Ollama** (100% on-device), or any OpenAI-compatible endpoint.
- **No Hosted Relay:** You create your own developer/OAuth apps once (YouTube Data API v3, Twitch, Meta, TikTok). Tokens are stored locally in your **OS Keychain** (`keyring`)—never in plaintext config files.

---

## How It Works

```text
[URL / Upload / Live Stream]
       │
       ▼
1. Ingest & Ring Buffer ──► 2. Signals & ASR (Whisper / Local / Remote GPU)
                                     │
                                     ▼
4. Render 9:16 + Captions ◄── 3. Pure Scoring Core + Optional LLM Rerank
       │
       ▼
5. Policy Engine (Rights × Autonomy × Caps × Kill Switch)
       │
       ├──► Clip Inbox (Manual Review / Trim / Edit)
       └──► Publishing Outbox (Scheduled / Veto Window / Auto-Post)

```

---

## Quick Start (Local Setup)

### Requirements

- **Python 3.10+** (Python 3.11 recommended)
- **FFmpeg** (with NVENC support optional for hardware-accelerated rendering)
- **Git**

> **Windows Tip:** Install into a short path such as `C:\clipforge` to avoid Windows 260-character path limits during media processing.

### 1. Clone & Run Setup

```bash
# Windows (Git Bash) — install prerequisites if needed:
# winget install Gyan.FFmpeg Python.Python.3.11 Git.Git

git clone <your-fork-url> C:/clipforge
cd C:/clipforge
bash scripts/setup.sh

```

The setup script creates `.venv`, installs pinned dependencies, downloads the English speech model (`~480 MB`, one-time download with SHA-256 verification), and runs environment self-checks (Python version, FFmpeg/NVENC availability, free disk space, path length, and writable data directory).

*(Manual setup alternative: `python -m venv .venv && pip install -r requirements.txt`)*

### 2. Launch ClipForge

```bash
python -m app.server

```

Open **`http://127.0.0.1:8090`** in your browser and follow the setup wizard to:

1. Add an AI provider in **Settings -> AI** (optional—ClipForge runs without AI using numeric signal scoring).
2. Connect your platform credentials using Bring-Your-Own developer apps (e.g., Google Cloud desktop OAuth `client_secret.json` for YouTube Data API v3, Twitch client ID/secret for live streams).
3. Configure source rights (`owned` / `authorized` / `unverified`) and posting autonomy levels.

---

## Deployment Modes

ClipForge runs the exact same pipeline across three deployment configurations:

| Mode | Database | Auth & Network | Best For |
| --- | --- | --- | --- |
| **Local (Default)** | SQLite (WAL mode) | Bound to `127.0.0.1`, OS Keychain | Single streamer running on one PC |
| **Local + GPU Worker** | SQLite (WAL mode) | Token-authenticated remote `asr_worker` | Gaming PC + secondary machine for ASR |
| **Server / Production** | PostgreSQL | User accounts enabled (`CLIPFORGE_ACCOUNTS=1`) + Caddy HTTPS | Multi-user or dedicated Linux host (`docker compose`) |

For full Linux server and Docker Compose deployment instructions, see [DEPLOY.md](DEPLOY.md).

---

## Privacy & Security

- **Local by Default:** Raw video, audio, transcripts, signal tracks, and SQLite databases never leave your machine.
- **Minimal Egress:** Only short candidate transcript excerpts are sent to your configured LLM provider (or stay 100% on-device if using Ollama).
- **Privacy Ledger:** Every outbound network request (provider, purpose, byte count) is recorded locally in `egress_log` and visible in Settings. Zero telemetry is collected by default.
- **OS Keychain Storage:** OAuth refresh tokens and API keys are stored via the system credential manager (`keyring`), never committed to git or stored in plaintext JSON.
- **Prompt & Network Hardening:** Untrusted video/chat text is sanitized before/after LLM prompts (`_safe` / `_text`), URL ingestion is restricted to allowlisted domains with private IP ranges blocked, and mutating requests enforce `Host`/`Origin` checks on `127.0.0.1`.

---

## Architecture & Project Layout

```text
clipforge/
├─ app/                 # Active backend runtime (server, ingest, ASR, live, scoring, rendering, publishing)
├─ ui/                  # Frontend UI (Clip Inbox, Live Console, Settings, Autopilot views)
├─ infra/               # Reverse proxy configs (Nginx, Traefik) and GPU ASR worker Docker setup
├─ tools/               # Maintenance, evaluation, and developer utility scripts
├─ tests/               # End-to-end, unit, golden-set, and regression test suites
├─ Dockerfile           # Application container build definition
├─ docker-compose.yml   # Production multi-service stack (app, PostgreSQL, Caddy)
├─ pyproject.toml       # Project metadata, linter, and import-linter layer rules
├─ requirements.txt     # Pinned Python dependencies
├─ .env.example         # Environment variable template
├─ ARCHITECTURE.md      # System architecture, ADRs, data model, and strangler migration plan
├─ AGENTS.md            # Contributor and AI assistant coding conventions
├─ DEPLOY.md            # Linux server Docker Compose deployment guide
├─ GAMING.md            # Gaming Mode detection, layouts, and stream behavior
└─ README.md            # Project overview and quick-start guide

```

---

## Configuration

Copy `.env.example` to `.env` to customize runtime behavior:

```bash
cp .env.example .env

```

Key configuration categories include:

- **Database & Storage:** SQLite path or PostgreSQL connection, render retention TTL (default 14 days), ring buffer byte/duration caps
- **Live & Resource Governor:** CPU/GPU throttling thresholds, remote `CLIPFORGE_ASR_URL` and `CLIPFORGE_ASR_TOKEN` worker settings
- **Security & Networking:** Allowed source domains (`CLIPFORGE_ALLOWED_SITES`), multi-user account mode (`CLIPFORGE_ACCOUNTS`), update check toggle (`CLIPFORGE_UPDATE_CHECK`), and `secrets/` directory for local credentials
- **Publishing Limits:** Default daily posting caps, minimum spacing, quiet hours, and rate-limit controls

---

## Documentation

| Document | Description |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System architecture, ADRs, data model, and strangler migration plan |
| [AGENTS.md](AGENTS.md) | Contributor guidelines, coding standards, and AI assistant conventions |
| [DEPLOY.md](DEPLOY.md) | Production Linux Docker Compose deployment guide (App + PostgreSQL + Caddy) |
| [GAMING.md](GAMING.md) | Gaming Mode detection, layouts, and stream behavior |
| [LICENSE](https://www.google.com/search?q=LICENSE) | MIT License |

---

## Contributing

Contributions are welcome. Before opening a pull request, ensure all checks pass:

```bash
# Run end-to-end test suite
python tests/run.py

# Run pure scoring & policy unit and property tests
pytest tests/unit

# Verify architectural layer boundaries
lint-imports

# Run frontend checks (if modifying ui/)
cd ui && npm run lint && npm run build

```

See [AGENTS.md](AGENTS.md) for architecture rules, golden-set evaluation gates, and project conventions.

---

## Development Principles

ClipForge prioritizes:

1. Reliability
2. User data safety
3. Predictable behavior
4. Maintainability
5. Performance
6. Feature growth

Every contribution should preserve existing user workflows and avoid introducing unnecessary complexity.

---

## License & Responsible Use

ClipForge is open-source software released under the [MIT License](https://www.google.com/search?q=LICENSE). You are free to use, modify, distribute, self-host, and commercially use the software under its terms.

Only clip, repurpose, or publish content that you own or have explicit authorization to use. Always comply with platform Terms of Service, copyright laws, and creator permissions—responsibility for published content remains with the user.

---

### Built for creators who would rather create than spend hours searching for clips
