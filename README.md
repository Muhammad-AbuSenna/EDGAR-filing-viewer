# EDGAR Filing Viewer

A web application for browsing and downloading public company filings from the SEC EDGAR database as clean, text-based PDFs.

---

## System Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                           Browser                                │
│                                                                  │
│  public/index.html     ← HTML structure only                    │
│  public/css/styles.css ← all styles                             │
│  public/js/app.js      ← all application logic                  │
│         │                                                        │
│         ├─ data.sec.gov/submissions/*  ─────────────────────────►  SEC (CORS ✓)
│         ├─ /proxy?url=...  ────────────────────────────────────►│
│         └─ /api/pdf?...   ─────────────────────────────────────►│
└──────────────────────────────────────────────────────────────────┘
                               │
                     ┌─────────▼──────────┐
                     │    server.js        │
                     │   (Express.js)      │
                     │                    │
                     │  GET /proxy        │──► www.sec.gov  (adds User-Agent)
                     │  GET /api/pdf      │──► Puppeteer (headless Chromium)
                     │  static /public/   │
                     └────────────────────┘
```

### Why a server is required

`www.sec.gov` returns **HTTP 403** to any browser request that carries an `Origin` header, blocking all direct browser calls. The server's sole mandatory role is injecting the `User-Agent: <name> <email>` header that SEC requires for identification.

| Request | Route | Reason |
|---------|-------|--------|
| Company list | Browser → `/proxy` → SEC | `www.sec.gov` blocks CORS |
| Filing metadata | Browser → `data.sec.gov` directly | `data.sec.gov` allows CORS |
| PDF generation | Server → SEC via Puppeteer | Server-side; no CORS constraint |
| ZIP packaging | Browser (JSZip) | No server involvement |

### PDF generation

PDFs are rendered server-side by **Puppeteer** (headless Chromium), producing the same output as `File → Print → Save as PDF` — fully text-based, searchable, and typically **100–400 KB** per filing. A single browser instance is reused across requests and each PDF is cached in memory.

---

## Project Structure

```
EDGAR-filing-viewer/
├── Dockerfile             # Production container definition
├── .dockerignore
├── server.js              # Express: static files, SEC proxy, PDF endpoint
├── package.json
├── package-lock.json
├── .gitignore
├── chrome-libs/           # .so files for bare WSL2 (gitignored, not used in Docker)
└── public/
    ├── index.html         # HTML structure only
    ├── css/
    │   └── styles.css     # All styles
    └── js/
        └── app.js         # All application logic
```

---

## Local Development (without Docker)

### Prerequisites

- Node.js 18+
- npm 8+

### Install and run

```bash
git clone <repo-url>
cd EDGAR-filing-viewer
npm install
```

**Ubuntu 24.04 / WSL2 — one-time Chrome library bootstrap** (no sudo needed):

```bash
mkdir -p chrome-libs && cd chrome-libs
apt-get download libnspr4 libnss3 libasound2t64
for deb in *.deb; do dpkg-deb --extract "$deb" "extracted_${deb%.deb}"; done
find extracted_* -name "*.so*" -exec cp {} . \;
rm -rf extracted_* *.deb
cd ..
```

```bash
npm start       # http://localhost:3000
npm run dev     # same, with auto-restart on file changes
```

---

## Docker

Docker is the recommended deployment method. It installs Chromium via `apt` inside the image so the chrome-libs workaround is not needed, and the result is identical on every machine.

### Prerequisites

Install Docker Desktop (Mac / Windows) or Docker Engine (Linux):

- **Mac / Windows:** download from [docs.docker.com/get-docker](https://docs.docker.com/get-docker/)
- **Ubuntu / Debian:**

  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER   # allow running docker without sudo
  # log out and back in for the group change to take effect
  ```

Verify the installation:

```bash
docker --version
# Docker version 26.x.x, build ...
```

---

### Step 1 — Clone the repository

```bash
git clone <repo-url>
cd EDGAR-filing-viewer
```

---

### Step 2 — Build the image

```bash
docker build -t EDGAR-filing-viewer .
```

This command:
1. Pulls the `node:20-slim` base image (Debian-based, ~80 MB)
2. Installs `chromium`, `fonts-liberation`, and `fonts-noto` via `apt`
3. Runs `npm ci --omit=dev` to install only production dependencies
4. Copies `server.js` and `public/` into the image
5. Creates a non-root user (`appuser`) and sets file ownership
6. Tags the final image as `EDGAR-filing-viewer`

Expected output (first build, ~2–3 minutes):

```
[+] Building 142.3s
 => [1/7] FROM docker.io/library/node:20-slim
 => [2/7] RUN apt-get update && apt-get install -y chromium ...
 => [3/7] WORKDIR /app
 => [4/7] COPY package*.json ./
 => [5/7] RUN npm ci --omit=dev
 => [6/7] COPY server.js public/ ./
 => [7/7] RUN groupadd appuser ...
 => exporting to image
Successfully built a1b2c3d4e5f6
Successfully tagged EDGAR-filing-viewer:latest
```

Subsequent builds are fast because Docker caches each layer. Only the layers after a changed file are rebuilt.

---

### Step 3 — Run the container

```bash
docker run -p 3000:3000 EDGAR-filing-viewer
```

Open **http://localhost:3000**.

**Useful flags:**

```bash
# Run in the background (detached)
docker run -d -p 3000:3000 --name EDGAR-filing-viewer EDGAR-filing-viewer

# View logs from a detached container
docker logs -f EDGAR-filing-viewer

# Stop and remove the container
docker stop EDGAR-filing-viewer && docker rm EDGAR-filing-viewer
```

---

### Step 4 (optional) — Docker Compose

For a single-command start/stop workflow, create `docker-compose.yml` in the project root:

```yaml
services:
  app:
    build: .
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - PORT=3000
    restart: unless-stopped
```

Then:

```bash
docker compose up -d        # build (if needed) and start in background
docker compose logs -f      # stream logs
docker compose down         # stop and remove
docker compose up -d --build  # rebuild and restart after code changes
```

---

## Deployment

### Option A — Railway (free tier, recommended)

Railway builds and runs your Docker image automatically with no manual server management.

**Steps:**

1. Push your repository to GitHub.

2. Go to [railway.app](https://railway.app) and sign in with GitHub.

3. Click **New Project** → **Deploy from GitHub repo** → select your repository.

4. Railway auto-detects the `Dockerfile` and starts building. No configuration needed.

5. Once deployed, click the generated URL (e.g. `https://EDGAR-filing-viewer-production.up.railway.app`).

**Custom domain (optional):**

In the Railway dashboard → your service → **Settings** → **Networking** → **Custom Domain**, enter your domain and add the provided CNAME record to your DNS.

---

### Option B — Render (free tier)

1. Push to GitHub.

2. Go to [render.com](https://render.com) → **New** → **Web Service**.

3. Connect your repository.

4. Under **Deploy**, select **Docker** as the environment.

5. Leave all other settings as defaults and click **Create Web Service**.

6. Render builds the image and provides a public URL.

> **Free tier note:** Render free services spin down after 15 minutes of inactivity. The first request after a cold start takes ~30 seconds. A paid plan ($7/month) keeps the service always on.

---

### Option C — Your own VPS (DigitalOcean, Hetzner, Linode, etc.)

A **1 vCPU / 1 GB RAM** server is sufficient. Ubuntu 24.04 LTS is recommended.

#### 1. Provision and SSH into your server

```bash
ssh root@YOUR_SERVER_IP
```

#### 2. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
```

#### 3. Clone the repository

```bash
git clone <repo-url> /opt/EDGAR-filing-viewer
cd /opt/EDGAR-filing-viewer
```

#### 4. Build the image on the server

```bash
docker build -t EDGAR-filing-viewer .
```

#### 5. Run as a systemd service

Create `/etc/systemd/system/EDGAR-filing-viewer.service`:

```ini
[Unit]
Description=SEC EDGAR Filing Viewer
Requires=docker.service
After=docker.service

[Service]
Restart=always
RestartSec=5
ExecStartPre=-/usr/bin/docker stop EDGAR-filing-viewer
ExecStartPre=-/usr/bin/docker rm   EDGAR-filing-viewer
ExecStart=/usr/bin/docker run \
  --name EDGAR-filing-viewer \
  -p 3000:3000 \
  -e NODE_ENV=production \
  EDGAR-filing-viewer
ExecStop=/usr/bin/docker stop EDGAR-filing-viewer

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
systemctl daemon-reload
systemctl enable --now EDGAR-filing-viewer
systemctl status EDGAR-filing-viewer
```

To deploy a code update:

```bash
cd /opt/EDGAR-filing-viewer
git pull
docker build -t EDGAR-filing-viewer .
systemctl restart EDGAR-filing-viewer
```

#### 6. Reverse proxy with Nginx + HTTPS

Install Nginx and Certbot:

```bash
apt-get install -y nginx certbot python3-certbot-nginx
```

Create `/etc/nginx/sites-available/EDGAR-filing-viewer`:

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass         http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;

        # PDF generation can take up to 45 seconds for large filings
        proxy_read_timeout 60s;
    }
}
```

Enable and obtain a free TLS certificate:

```bash
ln -s /etc/nginx/sites-available/EDGAR-filing-viewer /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d your-domain.com
```

Certbot auto-renews the certificate. Your app is now live at `https://your-domain.com`.

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Port the Express server listens on |
| `PUPPETEER_EXECUTABLE_PATH` | _(unset)_ | Path to Chromium. Set automatically in Docker via the `ENV` directive in the Dockerfile. Leave unset for local WSL2 (uses `chrome-libs/` instead). |
| `PUPPETEER_SKIP_CHROMIUM_DOWNLOAD` | _(unset)_ | Set to `true` in Docker to skip downloading Puppeteer's bundled Chromium (system Chromium is used instead). |

---

## Rate Limits

The SEC EDGAR API enforces **10 requests per second** per IP. The application makes requests sequentially for bulk downloads. For high-volume use, add a delay between requests or use a dedicated IP.

---

## License

MIT
