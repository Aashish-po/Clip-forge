# syntax=docker/dockerfile:1.6

# Stage 1: Build the frontend UI (ui/)
FROM node:22-alpine AS ui-builder
WORKDIR /build/ui

COPY ui/package*.json ./
RUN npm ci

COPY ui/ ./
RUN npm run lint && npm run build

# Stage 2: Python runtime with FFmpeg and ClipForge backend (app/)
FROM python:3.11-slim-bookworm AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CLIPFORGE_HOST=0.0.0.0 \
    CLIPFORGE_PORT=8090 \
    CLIPFORGE_DATA=/data

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libpq5 \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY --from=ui-builder /build/ui/dist ./ui/dist

RUN mkdir -p /data /app/secrets \
    && useradd --system --uid 10001 --create-home clipforge \
    && chown -R clipforge:clipforge /app /data

USER clipforge
EXPOSE 8090

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${CLIPFORGE_PORT:-8090}/health" || exit 1

CMD ["python", "-m", "app.server"]