const express = require('express');
const https = require('https');
const path = require('path');
const puppeteer = require('puppeteer');

const app = express();
const PORT = process.env.PORT || 3000;

// ── SEC proxy ─────────────────────────────────────────────────────────────────
// Only forwards requests to *.sec.gov, adding the required User-Agent header.
const SEC_RE = /^https:\/\/([a-z0-9-]+\.)*sec\.gov\//i;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/proxy', (req, res) => {
  const target = req.query.url;
  if (!target || !SEC_RE.test(target)) return res.status(400).send('Only sec.gov URLs allowed');

  let parsed;
  try { parsed = new URL(target); } catch { return res.status(400).send('Invalid URL'); }

  const upstream = https.get(
    {
      hostname: parsed.hostname, path: parsed.pathname + parsed.search,
      headers: {
        'User-Agent': 'EDGAR Filing Viewer app@example.com',
        'Accept': req.headers['accept'] || '*/*'
      }
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode);
      res.setHeader('Access-Control-Allow-Origin', '*');
      const ct = proxyRes.headers['content-type'];
      if (ct) res.setHeader('Content-Type', ct);
      proxyRes.pipe(res);
    }
  );
  upstream.on('error', err => { if (!res.headersSent) res.status(502).send(err.message); });
  upstream.setTimeout(30_000, () => { upstream.destroy(); if (!res.headersSent) res.status(504).send('Timeout'); });
});

// ── Puppeteer browser (single reused instance) ────────────────────────────────
let _browser = null;

async function getBrowser() {
  if (!_browser || !_browser.connected) {
    const opts = {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage', // prevents /dev/shm exhaustion in containers
        '--disable-gpu',
        '--no-zygote',             // saves memory by not using a zygote process
        '--disable-extensions',    // ensures no extra overhead from extensions
        '--disable-crash-reporter',
        '--disable-features=Crashpad',
      ],
      env: {
        ...process.env,
        XDG_CONFIG_HOME: '/tmp' // Provides a writable directory for crashpad
      }
    };

    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
      // Docker: system Chromium installed via apt — all libs resolved by the OS.
      opts.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
    } else {
      // Bare WSL2 / Ubuntu without system packages: use the .so files extracted
      // into chrome-libs/ (no sudo required — see README for setup steps).
      const CHROME_LIBS = path.join(__dirname, 'chrome-libs');
      opts.env = {
        ...process.env,
        LD_LIBRARY_PATH: `${CHROME_LIBS}:${process.env.LD_LIBRARY_PATH || ''}`,
      };
    }

    _browser = await puppeteer.launch(opts);
  }
  return _browser;
}

// ── PDF cache (keyed by accession + document filename) ────────────────────────
const _pdfCache = new Map(); // key → Buffer

// ── PDF endpoint ──────────────────────────────────────────────────────────────
app.get('/api/pdf', async (req, res) => {
  const { cik, accession, document: doc } = req.query;
  if (!cik || !accession || !doc) return res.status(400).json({ error: 'Missing params' });

  const cacheKey = `${accession}::${doc}`;
  if (_pdfCache.has(cacheKey)) {
    const cached = _pdfCache.get(cacheKey);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${accession}.pdf"`);
    res.setHeader('X-Cache', 'HIT');
    return res.send(cached);
  }

  const cikInt = parseInt(cik);
  const accClean = accession.replace(/-/g, '');
  const url = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accClean}/${doc}`;

  let page;
  try {
    const browser = await getBrowser();
    page = await browser.newPage();

    // Use a normal browser UA so SEC doesn't block the request
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    );

    await page.goto(url, { waitUntil: 'networkidle2', timeout: 45_000 });

    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: false,           // text-only, no backgrounds → small files
      margin: { top: '15mm', right: '15mm', bottom: '15mm', left: '15mm' },
    });

    _pdfCache.set(cacheKey, pdfBuffer);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${accession}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('PDF generation failed:', err.message);
    if (!res.headersSent) res.status(500).json({ error: err.message });
  } finally {
    if (page) await page.close();
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => console.log(`EDGAR Filing Viewer → http://localhost:${PORT}`));
