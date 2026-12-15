import { tr, getLocale } from './i18n.js';

let _html2canvasModule = null;

async function getHtml2Canvas() {
  if (!_html2canvasModule) {
    _html2canvasModule = (await import('html2canvas')).default;
  }
  return _html2canvasModule;
}

async function renderReportCanvas(html2canvas, element, options) {
  // html2canvas 1.4 measures font baselines in the LIVE document, outside the
  // cloned export. Our img display:block reset moves its 1px probe to a new
  // line, making every canvas text baseline too low. Only reset that probe.
  const metricStyle = element.ownerDocument.createElement('style');
  metricStyle.textContent = `
    body > div[style*="visibility: hidden"] > img[width="1"][height="1"] {
      display: inline !important;
      max-width: none !important;
    }
  `;
  element.ownerDocument.head.appendChild(metricStyle);
  try {
    return await html2canvas(element, options);
  } finally {
    metricStyle.remove();
  }
}

export async function captureElementAsJpg(element, filename, opts = {}) {
  const {
    scale   = 2,
    quality = 0.92,
    bgColor,
    padding = '24px 28px',
    header  = null,
    footer  = true,
  } = opts;

  const html2canvas = await getHtml2Canvas();
  if (!element?.isConnected) throw new Error(tr("KPI sudah tidak tersedia. Buka halaman KPI lalu coba lagi."));
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  await doc.fonts?.ready;
  if (!element.isConnected || !element.getBoundingClientRect().width) {
    throw new Error(tr("KPI belum tampil. Tunggu hingga data selesai dimuat."));
  }
  const background = bgColor || view.getComputedStyle(doc.documentElement).getPropertyValue('--color-bg-body').trim() || '#ffffff';
  const canvas = await renderReportCanvas(html2canvas, element, {
      scale,
      useCORS: true,
      allowTaint: false,
      backgroundColor: background,
      logging: false,
      // Preserve responsive layout; let html2canvas measure the cloned target.
      windowWidth: view.innerWidth,
      windowHeight: view.innerHeight,
      onclone: async (clonedDoc, clonedElement) => {
        clonedElement.setAttribute('data-report-export', '');
        const style = clonedDoc.createElement('style');
        style.textContent = `
          *, *::before, *::after { animation: none !important; transition: none !important; }
          .animate-fade-in-up, .animate-fade-in, .kpi-card-value { opacity: 1 !important; transform: none !important; }
          /* Use local font metrics consistently in both clone layout and canvas text. */
          [data-report-export], [data-report-export] * {
            font-family: Arial, Helvetica, sans-serif !important;
          }
          [data-report-export] { height: auto !important; max-height: none !important; overflow: visible !important; }
          [data-report-export] summary { list-style: none !important; display: block !important; }
          [data-report-export] summary::-webkit-details-marker { display: none !important; }
          [data-report-export] summary::marker { content: '' !important; display: none !important; }
          [data-report-export] .kpi-card { height: auto !important; gap: 0 !important; }
          [data-report-export] .kpi-card > * { flex-shrink: 0; }
          [data-report-export] .kpi-card-header { margin-bottom: 12px !important; }
          [data-report-export] .kpi-card-value {
            line-height: 1.4 !important; margin: 8px 0 6px !important;
            padding-bottom: 4px; overflow-wrap: anywhere; white-space: normal;
          }
          [data-report-export] .kpi-card-title,
          [data-report-export] .kpi-card-subtitle,
          [data-report-export] .p3-status-period,
          [data-report-export] .p3-bak-breakdown dt,
          [data-report-export] .p3-bak-breakdown dd { line-height: 1.6 !important; }
          [data-report-export] .p3-status-filters { margin: 16px 0 !important; }
          [data-report-export] .export-field-value {
            display: block; min-width: 0; padding: 8px 10px; line-height: 1.6;
            font-size: 14px; color: var(--color-text); background: var(--color-surface);
            border: 1px solid var(--color-border); border-radius: 6px; overflow-wrap: anywhere;
          }
          [data-report-export] .export-report-header,
          [data-report-export] .export-report-footer { line-height: 1.6; }
          [data-report-export] .export-report-header h2 { line-height: 1.4; }
          [data-report-export] .export-filter-pill { max-width: 100%; overflow-wrap: anywhere; line-height: 1.8; }
          @media (max-width: 700px) {
            [data-report-export] .p3-kuponku-secondary,
            [data-report-export] .p3-bak-breakdown { grid-template-columns: 1fr !important; }
          }
        `;
        clonedDoc.head?.appendChild(style);
        if (clonedElement.style) {
          clonedElement.style.backgroundColor = background;
          clonedElement.style.padding = typeof padding === 'number' ? `${padding}px` : (padding || '24px 28px');
          clonedElement.style.boxSizing = 'border-box';
          clonedElement.style.borderRadius = '14px';
        }

        if (header && typeof clonedElement.insertBefore === 'function') {
          const headerNode = createExportHeaderNode(clonedDoc, header);
          clonedElement.insertBefore(headerNode, clonedElement.firstChild);

          if (footer !== false && typeof clonedElement.appendChild === 'function') {
            const footerNode = createExportFooterNode(clonedDoc);
            clonedElement.appendChild(footerNode);
          }
        }
        // Native date/month inputs are clipped by html2canvas; export readable text instead.
        for (const input of clonedElement.querySelectorAll('input, select, textarea')) {
          if (input.closest('[data-html2canvas-ignore]')) continue;
          const value = clonedDoc.createElement('div');
          value.className = 'export-field-value';
          value.textContent = formatExportField(input);
          input.replaceWith(value);
        }
        await clonedDoc.fonts?.ready;
        // Flush layout after adding the header and replacing controls before canvas measurement.
        clonedElement.getBoundingClientRect();
      },
  });

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(new Error(tr("Gambar KPI gagal dibuat."))), 'image/jpeg', quality);
  });
  _triggerDownload(blob, `${filename}.jpg`);
}

function formatExportField(input) {
  if (input.tagName === 'SELECT') return input.selectedOptions[0]?.textContent || '—';
  const value = input.value || '';
  if ((input.type === 'month' || input.type === 'date') && /^\d{4}-\d{2}(?:-\d{2})?$/.test(value)) {
    const [year, month, day = '1'] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(getLocale(), {
      timeZone: 'UTC', year: 'numeric', month: 'long', ...(input.type === 'date' ? { day: 'numeric' } : {}),
    }).format(new Date(Date.UTC(year, month - 1, day)));
  }
  return value || '—';
}

function escapeExportText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function createExportHeaderNode(doc, { title = tr("Laporan KPI"), subtitle = '', filters = [], timestamp = null } = {}) {
  const header = doc.createElement('div');
  header.className = 'export-report-header';
  header.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'gap:12px',
    'margin-bottom:20px',
    'padding-bottom:16px',
    'border-bottom:2px solid var(--color-border, #cbd5e1)',
    'width:100%',
    'grid-column:1 / -1',
    'box-sizing:border-box',
    'font-family:inherit',
  ].join(';');

  const now = timestamp || new Intl.DateTimeFormat(getLocale(), {
    timeZone: 'Asia/Makassar',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date()) + ' WITA';

  const filterPills = Array.isArray(filters) && filters.length > 0 ? `
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px;">
      <span style="font-size:12px;font-weight:600;color:var(--color-text-muted,#64748b);margin-right:2px;">🔍 ${tr("Filter Aktif:")}</span>
      ${filters.filter(f => f && f.value).map(f => `
        <div class="export-filter-pill" style="background:var(--color-bg-card,#ffffff);border:1px solid var(--color-border,#cbd5e1);padding:6px 10px;border-radius:8px;font-size:12px;">
          <span style="color:var(--color-text-muted,#64748b);font-size:11px;">${escapeExportText(f.label)}:</span>
          <strong style="color:var(--color-text,#0f172a);font-weight:600;">${escapeExportText(f.value)}</strong>
        </div>
      `).join('')}
    </div>
  ` : '';

  header.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
      <div style="flex:1 1 300px;min-width:0;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
          <span style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--color-primary,#2563eb);background:rgba(37,99,235,0.12);padding:2px 8px;border-radius:6px;">
            APTANA ADVERTISING
          </span>
          <span style="font-size:11px;color:var(--color-text-muted,#64748b);">• ${tr("Laporan Kinerja KPI")}</span>
        </div>
        <h2 style="margin:0;font-size:22px;font-weight:700;color:var(--color-text,#0f172a);letter-spacing:-0.02em;">
          ${escapeExportText(title)}
        </h2>
        ${subtitle ? `<p style="margin:6px 0 0;font-size:13px;color:var(--color-text-muted,#64748b);">${escapeExportText(subtitle)}</p>` : ''}
      </div>
      <div style="text-align:right;font-size:11px;color:var(--color-text-muted,#64748b);">
        <div>${tr("Waktu Ekspor:")}</div>
        <strong style="color:var(--color-text,#0f172a);font-size:12px;">${escapeExportText(now)}</strong>
      </div>
    </div>
    ${filterPills}
  `;

  return header;
}

function createExportFooterNode(doc) {
  const footer = doc.createElement('div');
  footer.className = 'export-report-footer';
  footer.style.cssText = [
    'display:flex',
    'justify-content:space-between',
    'align-items:center',
    'flex-wrap:wrap',
    'gap:8px 16px',
    'margin-top:20px',
    'padding-top:12px',
    'border-top:1px dashed var(--color-border,#cbd5e1)',
    'font-size:11px',
    'color:var(--color-text-muted,#64748b)',
    'width:100%',
    'grid-column:1 / -1',
    'box-sizing:border-box',
    'font-family:inherit',
  ].join(';');

  footer.innerHTML = `
    <span>© PT Aptana Citra Solusindo • Advertising Department</span>
    <span>${tr('Laporan Internal Dashboard')}</span>
  `;

  return footer;
}

function _triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    // Give the browser time to consume the JPG before releasing its memory.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

export function createDownloadButton(label, onClickAsync, extraClass = '') {
  const btn = document.createElement('button');
  btn.className = `btn-download-report ${extraClass}`.trim();
  btn.innerHTML = label;
  btn.type = 'button';
  let errorMessage = null;

  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    errorMessage?.remove();
    const originalHTML = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="btn-spinner"></span> ${tr('Memproses…')}`;
    try {
      await onClickAsync();
    } catch (err) {
      console.error('[ReportDownloader] Gagal download:', err);
      errorMessage = document.createElement('span');
      errorMessage.setAttribute('role', 'alert');
      errorMessage.style.color = 'var(--color-danger)';
      errorMessage.textContent = `${tr("Gagal mengunduh: ")}${err.message || tr("Silakan coba lagi.")}`;
      btn.after(errorMessage);
      btn.innerHTML = originalHTML;
      btn.disabled = false;
      return;
    }
    btn.innerHTML = tr("✅ Selesai");
    setTimeout(() => { btn.innerHTML = originalHTML; btn.disabled = false; }, 1500);
  });

  return btn;
}
