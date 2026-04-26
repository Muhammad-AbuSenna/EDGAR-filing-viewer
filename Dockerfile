# ─────────────────────────────────────────────────────────────────────────────
# SEC EDGAR Filing Viewer — Production Dockerfile
#
# Strategy: use the system-managed Chromium package instead of Puppeteer's
# bundled binary. apt handles all shared-library dependencies automatically,
# which avoids the manual chrome-libs/ bootstrap required on bare Ubuntu.
# ─────────────────────────────────────────────────────────────────────────────

FROM node:20-slim

# ---------------------------------------------------------------------------
# 1. System dependencies
#    chromium         – the browser used by Puppeteer to generate PDFs
#    fonts-liberation – metric-compatible replacements for Arial / Times New Roman
#    fonts-noto       – broad Unicode coverage for filings with special characters
# ---------------------------------------------------------------------------
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
        chromium \
        fonts-liberation \
        fonts-noto \
 && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------------------
# 2. Puppeteer configuration
#    SKIP_CHROMIUM_DOWNLOAD – do not download a second Chromium during npm install
#    EXECUTABLE_PATH        – point Puppeteer at the system Chromium we just installed
# ---------------------------------------------------------------------------
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production \
    PORT=3000

# ---------------------------------------------------------------------------
# 3. Application
# ---------------------------------------------------------------------------
WORKDIR /app

# Copy manifests first so npm ci is cached unless dependencies change
COPY package*.json ./
RUN npm ci --omit=dev

# Copy only the files the server needs at runtime
COPY server.js   ./
COPY public/     ./public/

# ---------------------------------------------------------------------------
# 4. Security — run as a non-root user
# ---------------------------------------------------------------------------
RUN groupadd --system appuser \
 && useradd  --system --gid appuser appuser \
 && chown -R appuser:appuser /app

USER appuser

# ---------------------------------------------------------------------------
# 5. Runtime
# ---------------------------------------------------------------------------
EXPOSE 3000

# Health check: passes when Express responds 200 on /
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "server.js"]
