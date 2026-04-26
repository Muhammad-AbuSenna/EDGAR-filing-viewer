# Deployment Guide

This document provides step-by-step instructions for deploying the **EDGAR Filing Viewer** to free hosting services.

## Option 1: Render (Easiest / Truly Free)

Render's free tier is the best choice if you want a zero-cost solution.

1.  **Push to GitHub**: Ensure your code (including the new `render.yaml`) is pushed to a GitHub repository.
2.  **Connect to Render**:
    *   Go to [dashboard.render.com](https://dashboard.render.com).
    *   Click **New +** and select **Blueprint**.
    *   Connect your GitHub repository.
3.  **Approve**: Render will detect the `render.yaml` file and automatically configure everything (Docker, Ports, Environment Variables). Click **Apply**.
4.  **Wait**: The first build takes about 3–5 minutes.

> [!NOTE]
> Render's free tier "sleeps" after 15 minutes of inactivity. The first person to visit the site after a sleep will wait ~30 seconds for it to wake up.

---

## Option 2: Railway (Best Performance)

Railway is faster and doesn't "sleep," making it feel more premium.

1.  **Push to GitHub**: Push your code to a GitHub repo.
2.  **Deploy**:
    *   Go to [railway.app](https://railway.app).
    *   Click **New Project** > **Deploy from GitHub repo**.
    *   Select your repository.
3.  **Automatic Setup**: Railway will see the `Dockerfile` and start building immediately.
4.  **Networking**: Once built, go to **Settings** > **Networking** and click **Generate Domain** to get your public URL.

---

## Troubleshooting Puppeteer on Free Tiers

If you see "Out of Memory" (OOM) errors in your logs:
1.  **Reduce Filing Size**: Large filings (10MB+) might crash the 512MB RAM limit on free tiers.
2.  **Restart**: Most free tiers will automatically restart the app if it crashes.
3.  **Upgrade**: If you need reliable processing for huge filings, a paid tier with 1GB+ RAM is recommended.
