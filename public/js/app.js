/* =============================================================================
   SEC EDGAR Filing Viewer — Frontend Application
   =============================================================================
   Architecture note:
   - Company metadata  → fetched via /proxy (www.sec.gov blocks browser CORS)
   - Filing metadata   → fetched directly from data.sec.gov (CORS enabled)
   - PDF generation    → server-side via /api/pdf (Puppeteer headless Chrome)
   - ZIP packaging     → client-side via JSZip (no server involvement)
   ============================================================================= */

'use strict';

// ── API constants ─────────────────────────────────────────────────────────────
const DATA_API = 'https://data.sec.gov';
const TICKERS  = 'https://www.sec.gov/files/company_tickers.json';

/** Route a www.sec.gov URL through the local proxy to add the required User-Agent. */
const proxy = (url) => `/proxy?url=${encodeURIComponent(url)}`;

// ── Application state ─────────────────────────────────────────────────────────
let allCompanies    = [];
let allFilings      = [];
let currentFiltered = [];
let selectedCik     = null;
let selectedName    = null;

// ── Initialisation ────────────────────────────────────────────────────────────
async function init() {
  await loadCompanies();

  // Default date range: Oct 2023 → today
  document.getElementById('dateTo').value   = new Date().toISOString().slice(0, 10);
  document.getElementById('dateFrom').value = '2023-10-01';

  ['dateFrom', 'dateTo', 'formFilter'].forEach(id =>
    document.getElementById(id).addEventListener('change', applyFilters)
  );
}

// ── Companies ─────────────────────────────────────────────────────────────────
async function loadCompanies() {
  try {
    const res  = await fetch(proxy(TICKERS));
    const data = await res.json();
    allCompanies = Object.values(data).map(v => ({
      cik   : String(v.cik_str).padStart(10, '0'),
      name  : v.title,
      ticker: v.ticker || '',
    })).sort((a, b) => a.name.localeCompare(b.name));

    renderCompanyList(allCompanies.slice(0, 200));
    document.getElementById('companySearch').addEventListener('input', onCompanySearch);
  } catch {
    document.getElementById('companyList').innerHTML =
      '<div class="placeholder-msg">Failed to load companies.</div>';
  }
}

function onCompanySearch() {
  const q    = this.value.trim().toLowerCase();
  const list = q
    ? allCompanies
        .filter(c => c.name.toLowerCase().includes(q) || c.ticker.toLowerCase().includes(q))
        .slice(0, 100)
    : allCompanies.slice(0, 200);
  renderCompanyList(list);
}

function renderCompanyList(list) {
  const el = document.getElementById('companyList');
  if (!list.length) {
    el.innerHTML = '<div class="placeholder-msg">No companies found.</div>';
    return;
  }
  el.innerHTML = list.map(c => `
    <div class="company-item ${c.cik === selectedCik ? 'active' : ''}"
         onclick="selectCompany('${c.cik}', '${esc(c.name)}')">
      <span class="ticker-badge">${esc(c.ticker) || '—'}</span>
      <div>
        <div class="company-name">${esc(c.name)}</div>
        <div class="company-cik">CIK: ${c.cik}</div>
      </div>
    </div>
  `).join('');
}

// ── Select company ────────────────────────────────────────────────────────────
async function selectCompany(cik, name) {
  selectedCik  = cik;
  selectedName = name;

  document.querySelectorAll('.company-item').forEach(el => el.classList.remove('active'));
  event.currentTarget.classList.add('active');
  document.getElementById('filingsTitle').textContent = `Filings — ${name}`;

  const tbody = document.getElementById('filingsBody');
  tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:#a0aec0">Loading filings…</td></tr>';

  try {
    // data.sec.gov is CORS-enabled — call directly without proxy
    const res  = await fetch(`${DATA_API}/submissions/CIK${cik}.json`);
    const data = await res.json();
    const r    = data.filings?.recent ?? {};

    allFilings = (r.accessionNumber ?? []).map((acc, i) => ({
      accession  : acc,
      date       : r.filingDate?.[i]              ?? '',
      form       : r.form?.[i]                    ?? '',
      document   : r.primaryDocument?.[i]         ?? '',
      description: r.primaryDocDescription?.[i]   ?? '',
    }));

    applyFilters();
  } catch {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:#e53e3e">Failed to load filings.</td></tr>';
  }
}

// ── Filters ───────────────────────────────────────────────────────────────────
function applyFilters() {
  const from = document.getElementById('dateFrom').value;
  const to   = document.getElementById('dateTo').value;
  const form = document.getElementById('formFilter').value.toLowerCase();

  currentFiltered = allFilings.filter(f =>
    (!from || f.date >= from) &&
    (!to   || f.date <= to)   &&
    (!form || f.form.toLowerCase() === form)
  );

  const downloadable = Math.min(currentFiltered.filter(f => f.document).length, 50);
  document.getElementById('bulkCount').textContent    = downloadable;
  document.getElementById('bulkBtn').disabled         = !selectedCik || downloadable === 0;

  renderFilings(currentFiltered);
}

function clearFilters() {
  document.getElementById('dateFrom').value   = '2023-10-01';
  document.getElementById('dateTo').value     = new Date().toISOString().slice(0, 10);
  document.getElementById('formFilter').value = '';
  applyFilters();
}

// ── Render filings ────────────────────────────────────────────────────────────
function renderFilings(list) {
  const tbody = document.getElementById('filingsBody');

  if (!list.length) {
    tbody.innerHTML = `
      <tr><td colspan="5">
        <div class="empty-state">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
            <circle cx="20" cy="20" r="18" stroke="#d1d9e0" stroke-width="2"/>
            <path d="M14 20h12" stroke="#d1d9e0" stroke-width="2" stroke-linecap="round"/>
          </svg>
          <p>No filings match the selected filters</p>
        </div>
      </td></tr>`;
    return;
  }

  const cikInt = parseInt(selectedCik);
  tbody.innerHTML = list.map(f => {
    const accClean  = f.accession.replace(/-/g, '');
    const viewUrl   = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accClean}/${esc(f.document)}`;
    const actions   = f.document ? `
      <div class="btn-actions">
        <a class="btn-view" href="${viewUrl}" target="_blank" rel="noopener">
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path d="M1 10L10 1M10 1H4M10 1v6" stroke="#2b6cb0" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          View
        </a>
        <button class="btn-dl" data-acc="${esc(f.accession)}" data-doc="${esc(f.document)}" onclick="downloadPdf(this)">
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path d="M5.5 1v7M3 5.5l2.5 2.5L8 5.5M1 10h9" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          PDF
        </button>
      </div>` : '<span style="color:#a0aec0;font-size:.8rem">N/A</span>';

    return `
      <tr>
        <td>${f.date}</td>
        <td><span class="form-badge">${esc(f.form)}</span></td>
        <td>${esc(f.description || f.document || '—')}</td>
        <td style="font-size:.78rem;color:#718096;font-family:monospace">${esc(f.accession)}</td>
        <td>${actions}</td>
      </tr>`;
  }).join('');
}

// ── Single PDF download ───────────────────────────────────────────────────────
async function downloadPdf(btn) {
  if (!selectedCik) return;

  const accession = btn.dataset.acc;
  const docFile   = btn.dataset.doc;
  const original  = btn.innerHTML;

  btn.disabled  = true;
  btn.innerHTML = '<span class="spinner"></span>';

  try {
    const buf  = await fetchPdf(selectedCik, accession, docFile);
    triggerDownload(buf, `${accession}.pdf`, 'application/pdf');
    showToast('PDF downloaded');
  } catch (e) {
    showToast('PDF failed: ' + e.message, true);
  } finally {
    btn.disabled  = false;
    btn.innerHTML = original;
  }
}

// ── Bulk download modal ───────────────────────────────────────────────────────
function openBulkModal() {
  if (!selectedCik) return;

  // Pre-fill from current filters
  document.getElementById('bulkFrom').value     = document.getElementById('dateFrom').value;
  document.getElementById('bulkTo').value       = document.getElementById('dateTo').value;
  document.getElementById('bulkFormType').value = document.getElementById('formFilter').value;
  document.getElementById('modalTitle').textContent = `Bulk Download — ${selectedName}`;

  // Reset to form view
  document.getElementById('bulkForm').style.display = '';
  document.getElementById('bulkProgress').classList.remove('active');
  document.getElementById('bulkDone').classList.remove('active');
  document.getElementById('bulkOverlay').classList.add('open');
}

function closeBulkModal() {
  document.getElementById('bulkOverlay').classList.remove('open');
}

function overlayClick(e) {
  if (e.target === document.getElementById('bulkOverlay')) closeBulkModal();
}

async function startBulkDownload() {
  if (!selectedCik) return;

  const from     = document.getElementById('bulkFrom').value;
  const to       = document.getElementById('bulkTo').value;
  const formType = document.getElementById('bulkFormType').value.toLowerCase();

  const queue = allFilings.filter(f =>
    f.document &&
    (!from     || f.date >= from) &&
    (!to       || f.date <= to)   &&
    (!formType || f.form.toLowerCase() === formType)
  ).slice(0, 50);

  if (!queue.length) {
    showToast('No filings match the selected filters', true);
    return;
  }

  // Switch to progress view
  document.getElementById('bulkForm').style.display = 'none';
  const progressEl = document.getElementById('bulkProgress');
  progressEl.classList.add('active');
  document.getElementById('progressFill').style.width         = '0%';
  document.getElementById('progressFraction').textContent     = `0 / ${queue.length}`;
  document.getElementById('progressText').textContent         = 'Generating PDFs…';

  const zip   = new JSZip();
  const total = queue.length;
  let success = 0;

  for (let i = 0; i < total; i++) {
    const f   = queue[i];
    const pct = Math.round(((i + 1) / total) * 100);

    document.getElementById('progressFill').style.width     = pct + '%';
    document.getElementById('progressFraction').textContent = `${i + 1} / ${total}`;
    document.getElementById('progressCurrent').textContent  = f.accession;

    try {
      const buf = await fetchPdf(selectedCik, f.accession, f.document);
      zip.file(`${f.date}_${f.form}_${f.accession}.pdf`, buf);
      success++;
    } catch { /* skip failed filing */ }
  }

  document.getElementById('progressText').textContent = 'Packaging ZIP…';
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  saveAs(blob, `${selectedName.replace(/\s+/g, '_')}_filings.zip`);

  progressEl.classList.remove('active');
  document.getElementById('bulkDone').classList.add('active');
  document.getElementById('doneText').textContent = `${success} of ${total} PDFs packaged`;
  document.getElementById('doneSub').textContent  = 'Your ZIP file has been saved.';
}

// ── Shared helpers ────────────────────────────────────────────────────────────

/** Request a PDF from the server (Puppeteer-generated, text-based). */
async function fetchPdf(cik, accession, docFile) {
  const params = new URLSearchParams({ cik, accession, document: docFile });
  const res    = await fetch(`/api/pdf?${params}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.arrayBuffer();
}

/** Trigger a browser file download from an ArrayBuffer. */
function triggerDownload(buffer, filename, mime) {
  const blob = new Blob([buffer], { type: mime });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** HTML-escape a value for safe insertion into markup. */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

/** Show a temporary toast notification. */
let _toastTimer;
function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent      = msg;
  el.style.background = isError ? '#c53030' : '#1a1a2e';
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────
init();
