import { PROMAX_PLATFORMS, summarizePromax, comparePromax, PROMAX_COST_METRICS, PROMAX_USER_METRICS } from '../../services/promaxMetrics.js';
import { getLocale, getLanguage } from '../../utils/i18n.js';
import { attachTableExcel } from '../../utils/tableExcel.js';
import { createDownloadButton, captureElementAsJpg } from '../../utils/reportDownloader.js';

const state = { brand: '', campaign: '', comparison: '', metric: 'spent', mode: 'auto', dailyPlatforms: [] };
const copy = {
  brand: ['Brand / Merchant', 'Brand / Merchant'], main: ['Campaign utama', 'Primary campaign'], other: ['Campaign pembanding', 'Comparison campaign'],
  none: ['Tanpa pembanding', 'No comparison'], apply: ['Terapkan', 'Apply'], loading: ['Memuat data campaign…', 'Loading campaign data…'],
  changed: ['Pilihan berubah. Terapkan untuk memperbarui hasil.', 'Selection changed. Apply to update results.'],
  failed: ['Data belum dapat dimuat. Silakan coba lagi.', 'Unable to load data. Please try again.'],
  empty: ['Belum ada campaign untuk brand ini.', 'No campaigns available for this brand.'],
  chooseBrand: ['Pilih brand terlebih dahulu.', 'Select a brand first.'],
  chooseCampaign: ['Pilih campaign', 'Select a campaign'],
  loadingCatalog: ['Memuat daftar brand dan campaign…', 'Loading brands and campaigns…'],
  emptyCatalog: ['Daftar brand dan campaign belum tersedia. Coba muat ulang.', 'No brands or campaigns are available yet. Try reloading.'],
  retry: ['Muat ulang', 'Reload'],
  noData: ['Belum ada data untuk periode ini.', 'No data available for this period.'],
  method: ['Metode perbandingan', 'Comparison method'], auto: ['Otomatis', 'Automatic'], aligned: ['Jumlah hari yang sama', 'Equal number of days'], total: ['Total periode', 'Period total'],
  days: ['hari', 'days'], through: ['hingga', 'through'], primary: ['Utama', 'Primary'], comparison: ['Pembanding', 'Comparison'],
  spent: ['Belanja iklan', 'Ad spend'], redeem: ['Kupon ditukar', 'Coupons redeemed'], release: ['Kupon diterbitkan', 'Coupons released'],
  costPerRedeem: ['Cost per Redeem', 'Cost per Redeem'],
  costPerRelease: ['Cost per Release', 'Cost per Release'],
  uniqueRelease: ['User unik release', 'Unique release users'],
  uniqueRedeem: ['User unik redeem', 'Unique redeem users'],
  newUsers: ['User baru', 'New users'],
  uniqueUsers: ['Pengguna redeem', 'Redeeming users'],
  uniqueNote: ['User baru: pertama kali redeem di brand ini berdasarkan riwayat yang tersedia. Total pengguna dihitung lintas platform tanpa duplikasi.', 'New users: first redeem at this brand based on available history. User totals are deduplicated across platforms.'],
  campaignCosts: ['Biaya per kupon · total campaign', 'Cost per coupon · campaign totals'],
  platform: ['Performa platform', 'Platform performance'], metric: ['Metrik', 'Metric'], change: ['Perubahan', 'Change'],
  detail: ['Rincian semua metrik', 'All metric details'], daily: ['Rincian harian', 'Daily details'], date: ['Tanggal', 'Date'], sum: ['Total tersedia', 'Available total'],
  note: ['— = data tidak tersedia.', '— = data unavailable.'],
  day: ['Hari ke-', 'Day'],
  allPlatforms: ['Semua platform (total)', 'All platforms (total)'],
  selectPlatform: ['Platform yang ditampilkan', 'Displayed platform'],
  higher: ['Lebih tinggi dari utama', 'Higher than primary'],
  lower: ['Lebih rendah dari utama', 'Lower than primary'],
  equal: ['Sama dengan utama', 'Equal to primary'],
  pending: ['Belum ada hari penuh.', 'No completed days yet.'], expired: ['Di luar riwayat API 180 hari.', 'Outside the 180-day API history.'],
  partial: ['Sebagian sumber data tidak tersedia; hasil dapat belum lengkap.', 'Some data sources are unavailable; results may be incomplete.'],
  summaryTitle: ['Ringkasan campaign', 'Campaign summary'],
  downloadJpg: ['Unduh JPG', 'Download JPG'],
};
const text = key => copy[key][getLanguage() === 'en' ? 1 : 0];
const metrics = ['spent', 'redeem', 'release'];
const costMetrics = Object.keys(PROMAX_COST_METRICS);
const platformMetrics = [...metrics, ...PROMAX_USER_METRICS, ...costMetrics];
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const format = (value, key) => !Number.isFinite(value) ? '—' : new Intl.NumberFormat(getLocale(), { ...(key === 'spent' || costMetrics.includes(key) ? { style: 'currency', currency: 'IDR' } : {}), maximumFractionDigits: costMetrics.includes(key) ? 2 : 0 }).format(value);
const date = value => new Date(`${value}T00:00:00`).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const period = (start, end) => end ? `${date(start)} – ${date(end)}` : text('pending');
const change = value => value === null ? '<span class="promax-muted">—</span>' : `<span class="promax-change">${value > 0 ? '+' : ''}${value.toLocaleString(getLocale(), { maximumFractionDigits: 1 })}%</span>`;

function formatDailyPlatformsLabel(selected) {
  const list = Array.isArray(selected) ? selected.filter(Boolean) : (selected ? [selected] : []);
  if (!list.length || list.length === PROMAX_PLATFORMS.length) return text('allPlatforms');
  return list.map(id => PROMAX_PLATFORMS.find(p => p.id === id)?.name || id).join(', ');
}
const slugify = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'promax';

async function capturePromaxSectionAsJpg(sectionEl, filename, header) {
  const doc = sectionEl.ownerDocument;
  const view = doc.defaultView;
  const ignoredNodes = [
    ...sectionEl.querySelectorAll('.table-excel-toolbar'),
    ...sectionEl.querySelectorAll('details:not([open])'),
    ...sectionEl.querySelectorAll('.promax-multiselect-menu'),
  ];
  const prevIgnore = ignoredNodes.map(node => node.getAttribute('data-html2canvas-ignore'));
  ignoredNodes.forEach(node => node.setAttribute('data-html2canvas-ignore', 'true'));

  const hasWideTable = [...sectionEl.querySelectorAll('.promax-table-wrap')].some(wrap => {
    const closedDetails = wrap.closest('details:not([open])');
    return !closedDetails && wrap.scrollWidth > wrap.clientWidth + 1;
  });

  try {
    if (!hasWideTable) {
      await captureElementAsJpg(sectionEl, filename, { header });
      return;
    }
    await doc.fonts?.ready;
    const wrapper = doc.createElement('div');
    wrapper.className = 'promax-page promax-export-wrapper';
    wrapper.style.cssText = [
      'position:fixed',
      'top:0',
      'left:0',
      'z-index:-9999',
      'pointer-events:none',
      'overflow:visible',
      'width:max-content',
      'max-width:none',
      'background:' + (view.getComputedStyle(doc.documentElement).getPropertyValue('--color-bg-body').trim() || '#ffffff'),
    ].join(';');

    const clone = sectionEl.cloneNode(true);
    clone.style.cssText = 'width:max-content;max-width:none;overflow:visible;';
    clone.querySelectorAll('.promax-table-wrap').forEach(wrap => {
      wrap.style.overflow = 'visible';
      wrap.style.maxWidth = 'none';
    });
    const origSelects = [...sectionEl.querySelectorAll('select')];
    const cloneSelects = [...clone.querySelectorAll('select')];
    origSelects.forEach((sel, idx) => {
      if (cloneSelects[idx]) cloneSelects[idx].value = sel.value;
    });
    clone.querySelectorAll('.promax-multiselect-menu').forEach(menu => menu.remove());
    clone.querySelectorAll('.promax-multiselect-trigger').forEach(btn => {
      btn.style.whiteSpace = 'normal';
      btn.style.height = 'auto';
      btn.style.overflow = 'visible';
      btn.style.textOverflow = 'clip';
    });

    wrapper.appendChild(clone);
    doc.body.appendChild(wrapper);
    try {
      await captureElementAsJpg(wrapper, filename, { header });
    } finally {
      wrapper.remove();
    }
  } finally {
    ignoredNodes.forEach((node, idx) => {
      if (prevIgnore[idx] === null) node.removeAttribute('data-html2canvas-ignore');
      else node.setAttribute('data-html2canvas-ignore', prevIgnore[idx]);
    });
  }
}

// Keep this view in memory for the current login/tab, never in browser storage.
let retainedView;
export function getPromaxView() {
  retainedView ||= createPromaxView();
  retainedView.updateLanguage();
  return retainedView;
}

export function createPromaxView() {
  let renderedLanguage = getLanguage();
  let campaigns = [], brands = [], catalogLoaded = false, primary, comparison, requestId = 0;
  const root = document.createElement('div');
  root.className = 'page-container promax-page';
  root.innerHTML = `<header class="page-header promax-heading"><div><h1>Kuponku Performax</h1></div></header>
    <form class="promax-panel promax-filters" novalidate>
      <label>${text('brand')}<select name="brand" required></select></label>
      <label class="promax-campaign-filter">${text('main')}<select name="campaign" required></select><small class="promax-selected-period"></small></label>
      <label class="promax-campaign-filter">${text('other')}<select name="comparison"></select><small class="promax-comparison-period"></small></label>
      <button type="submit" class="promax-apply">${text('apply')}</button>
    </form>
    <div class="promax-source-status promax-muted" role="status"></div>
    <p class="promax-error" role="alert" hidden></p><div class="promax-results" aria-live="polite"></div>`;
  const results = root.querySelector('.promax-results'), status = root.querySelector('[role="status"]'), error = root.querySelector('[role="alert"]');
  const brandSelect = root.querySelector('[name="brand"]'), campaignSelect = root.querySelector('[name="campaign"]'), comparisonSelect = root.querySelector('[name="comparison"]');
  const button = root.querySelector('button');
  function render() {
    const model = comparePromax(primary, comparison, state.mode);
    const { current, before } = model;
    const platforms = PROMAX_PLATFORMS.filter(p => [current, before].some(data => platformMetrics.some(k => data.platforms[p.id][k] !== null)));
    const summary = (item, data, label) => `<div><span>${text(label)}</span><strong>${escapeHtml(item.campaign.campaign_name)}</strong><small>${period(data.start, data.end)} · ${data.days} ${text('days')}</small></div>`;
    const row = (name, now, previous, id) => `<tr><th scope="row">${name}</th>${platformMetrics.map(key => `<td>${format(now[key], key)}</td>${comparison ? `<td>${format(previous[key], key)}</td>${costMetrics.includes(key) ? '' : `<td>${change(model.growth(key, id))}</td>`}` : ''}`).join('')}</tr>`;
    results.innerHTML = `<section class="promax-panel promax-context">
      <div class="promax-period-summary">${summary(primary, current, 'primary')}${comparison ? summary(comparison, before, 'comparison') : ''}</div>
      ${comparison ? `<label>${text('method')}<select name="mode">${['auto', 'aligned', 'total'].map(key => `<option value="${key}" ${state.mode === key ? 'selected' : ''}>${text(key)}</option>`).join('')}</select></label>` : ''}
    </section>
    ${platforms.length ? '' : `<p class="promax-notice">${text('noData')}</p>`}
    <section class="promax-panel promax-summary">
      <div class="promax-section-heading promax-summary-heading"><h2>${text('summaryTitle')}</h2><div class="promax-section-actions" data-export-slot="summary" data-html2canvas-ignore="true"></div></div>
      <div class="promax-kpis">${metrics.map(key => `<article class="promax-kpi"><span>${text(key)}</span><strong>${format(current.total[key], key)}</strong>${comparison ? `<div>${change(model.growth(key))}<small>${text('comparison')}: ${format(before.total[key], key)}</small></div>` : ''}</article>`).join('')}</div>
    <div class="promax-users" aria-label="${text('uniqueUsers')}">
      <div class="promax-user-summary">${['uniqueRedeem', 'newUsers'].map(key => `<article class="promax-user-card"><h3>${text(key)}</h3><strong>${format(current.total[key], key)}</strong>${comparison ? `<div>${change(model.growth(key))}<small>${text('comparison')}: ${format(before.total[key], key)}</small></div>` : ''}</article>`).join('')}</div>
      <p class="promax-footnote">${text('uniqueNote')}</p></div>
      <div class="promax-cost-summary" aria-label="${text('campaignCosts')}">${costMetrics.map(key => `<article class="promax-cost-card"><h3>${text(key)}</h3><dl><div><dt>${text('primary')}</dt><dd>${format(current.total[key], key)}</dd></div>${comparison ? `<div><dt>${text('comparison')}</dt><dd>${format(before.total[key], key)}</dd></div>` : ''}</dl></article>`).join('')}</div>
    </section>
    ${platforms.length ? `<section class="promax-panel promax-platform-section"><div class="promax-section-heading"><h2>${text('platform')}</h2><div class="promax-section-actions"><label>${text('metric')}<select name="metric">${platformMetrics.map(key => `<option value="${key}" ${key === state.metric ? 'selected' : ''}>${text(key)}</option>`).join('')}</select></label><div data-export-slot="platform" data-html2canvas-ignore="true"></div></div></div>
      <div class="promax-legend"><span><i></i>${text('primary')}</span>${comparison ? `<span><i class="promax-before"></i>${text('comparison')}</span>` : ''}</div><div class="promax-bars"></div>
      <details class="promax-details"><summary>${text('detail')}</summary><div class="promax-table-wrap"><table><thead><tr><th rowspan="2" scope="col">Platform</th>${platformMetrics.map(key => `<th colspan="${comparison ? (costMetrics.includes(key) ? 2 : 3) : 1}" scope="colgroup">${text(key)}</th>`).join('')}</tr><tr>${platformMetrics.map(key => `<th scope="col">${text('primary')}</th>${comparison ? `<th scope="col">${text('comparison')}</th>${costMetrics.includes(key) ? '' : `<th scope="col">${text('change')}</th>`}` : ''}`).join('')}</tr></thead><tbody>${platforms.map(p => row(p.name, current.platforms[p.id], before.platforms[p.id], p.id)).join('')}</tbody><tfoot>${row(text('sum'), current.total, before.total)}</tfoot></table></div></details>
      <p class="promax-footnote">${text('note')}</p></section>` : ''}
    <details class="promax-panel promax-details promax-daily" open><summary>${text('daily')}</summary>
      <div class="promax-section-heading"><div class="promax-multiselect-field"><span class="promax-field-label">${text('selectPlatform')}</span><div class="promax-multiselect"><button type="button" class="promax-multiselect-trigger" aria-haspopup="listbox" aria-expanded="false">${escapeHtml(formatDailyPlatformsLabel(state.dailyPlatforms))}</button><div class="promax-multiselect-menu" role="listbox" aria-multiselectable="true" data-html2canvas-ignore="true" hidden><label class="promax-multiselect-option promax-multiselect-all"><input type="checkbox" value="" ${!state.dailyPlatforms.length ? 'checked' : ''} /><span>${text('allPlatforms')}</span></label>${PROMAX_PLATFORMS.map(p => `<label class="promax-multiselect-option"><input type="checkbox" value="${p.id}" ${state.dailyPlatforms.includes(p.id) ? 'checked' : ''} /><span>${p.name}</span></label>`).join('')}</div></div></div><div class="promax-section-actions" data-export-slot="daily" data-html2canvas-ignore="true"></div></div>
      <div class="promax-daily-content"></div></details>`;
    const brandLabel = brands.find(b => b.id === state.brand)?.name || state.brand;
    const primaryName = primary.campaign.campaign_name;
    const comparisonName = comparison?.campaign.campaign_name || '';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const campaignSlug = slugify(primaryName);
    const baseFilters = [
      { label: text('brand'), value: brandLabel },
      { label: text('main'), value: `${primaryName} (${period(current.start, current.end)} · ${current.days} ${text('days')})` },
      ...(comparison ? [
        { label: text('other'), value: `${comparisonName} (${period(before.start, before.end)} · ${before.days} ${text('days')})` },
        { label: text('method'), value: text(state.mode) },
      ] : []),
    ];

    const summarySection = results.querySelector('.promax-summary');
    const platformSection = results.querySelector('.promax-platform-section');
    const dailySection = results.querySelector('.promax-daily');

    const exportSummary = () => capturePromaxSectionAsJpg(
      summarySection,
      `promax-ringkasan-${campaignSlug}-${dateStamp}`,
      {
        title: `Kuponku Performax — ${text('summaryTitle')}`,
        subtitle: primaryName + (comparison ? ` vs ${comparisonName}` : ''),
        filters: baseFilters,
      },
    );

    const exportPlatform = () => capturePromaxSectionAsJpg(
      platformSection,
      `promax-platform-${campaignSlug}-${dateStamp}`,
      {
        title: `Kuponku Performax — ${text('platform')}`,
        subtitle: primaryName + (comparison ? ` vs ${comparisonName}` : ''),
        filters: [...baseFilters, { label: text('metric'), value: text(state.metric) }],
      },
    );

    const exportDaily = async () => {
      const wasOpen = dailySection.open;
      dailySection.open = true;
      const menu = dailySection.querySelector('.promax-multiselect-menu');
      const trigger = dailySection.querySelector('.promax-multiselect-trigger');
      if (menu) menu.hidden = true;
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
      const platformName = formatDailyPlatformsLabel(state.dailyPlatforms);
      const platformSlug = !state.dailyPlatforms.length || state.dailyPlatforms.length === PROMAX_PLATFORMS.length
        ? 'semua-platform'
        : slugify(state.dailyPlatforms.join('-'));
      try {
        await capturePromaxSectionAsJpg(
          dailySection,
          `promax-harian-${campaignSlug}-${platformSlug}-${dateStamp}`,
          {
            title: `Kuponku Performax — ${text('daily')}`,
            subtitle: primaryName + (comparison ? ` vs ${comparisonName}` : ''),
            filters: [...baseFilters, { label: text('selectPlatform'), value: platformName }],
          },
        );
      } finally {
        dailySection.open = wasOpen;
      }
    };

    results.querySelector('[data-export-slot="summary"]')?.appendChild(
      createDownloadButton(text('downloadJpg'), exportSummary),
    );
    results.querySelector('[data-export-slot="platform"]')?.appendChild(
      createDownloadButton(text('downloadJpg'), exportPlatform),
    );
    results.querySelector('[data-export-slot="daily"]')?.appendChild(
      createDownloadButton(text('downloadJpg'), exportDaily),
    );
    results.querySelectorAll('table').forEach(table => attachTableExcel(table, {
      title: `Performax ${table.caption?.textContent?.trim() || text('platform')}`,
    }));
    const drawDaily = () => {
      const target = results.querySelector('.promax-daily-content');
      const dailySlot = results.querySelector('[data-export-slot="daily"]');
      dailySlot?.querySelectorAll('.btn-export-excel, .table-excel-error').forEach(node => node.remove());
      const daily = dailyTable(current, comparison ? before : null, state.dailyPlatforms, primary.campaign.campaign_name, comparison?.campaign.campaign_name);
      target.innerHTML = daily.html;
      const table = target.querySelector('table');
      if (table) {
        const excelBtn = attachTableExcel(table, { title: daily.title, getData: () => daily.exportData });
        const toolbar = excelBtn?.parentElement;
        if (dailySlot && excelBtn) {
          dailySlot.appendChild(excelBtn);
          if (toolbar?.classList?.contains('table-excel-toolbar') && !toolbar.childElementCount) toolbar.remove();
        }
      }
    };
    const multiWrap = results.querySelector('.promax-multiselect');
    const multiTrigger = multiWrap?.querySelector('.promax-multiselect-trigger');
    const multiMenu = multiWrap?.querySelector('.promax-multiselect-menu');
    const syncMultiSelect = () => {
      if (!multiMenu || !multiTrigger) return;
      const allBox = multiMenu.querySelector('.promax-multiselect-all input');
      const itemBoxes = [...multiMenu.querySelectorAll('input[type="checkbox"]')].filter(cb => cb !== allBox);
      if (allBox) allBox.checked = !state.dailyPlatforms.length;
      itemBoxes.forEach(cb => { cb.checked = state.dailyPlatforms.includes(cb.value); });
      multiTrigger.textContent = formatDailyPlatformsLabel(state.dailyPlatforms);
    };
    if (multiTrigger && multiMenu) {
      multiTrigger.addEventListener('click', event => {
        event.stopPropagation();
        const nextOpen = multiMenu.hidden;
        multiMenu.hidden = !nextOpen;
        multiTrigger.setAttribute('aria-expanded', String(nextOpen));
      });
      multiMenu.addEventListener('click', event => event.stopPropagation());
      multiMenu.addEventListener('change', event => {
        const cb = event.target;
        if (!cb || cb.type !== 'checkbox') return;
        if (!cb.value) {
          state.dailyPlatforms = [];
        } else {
          const next = new Set(state.dailyPlatforms);
          if (cb.checked) next.add(cb.value);
          else next.delete(cb.value);
          state.dailyPlatforms = PROMAX_PLATFORMS.map(p => p.id).filter(id => next.has(id));
          if (state.dailyPlatforms.length === PROMAX_PLATFORMS.length) state.dailyPlatforms = [];
        }
        syncMultiSelect();
        drawDaily();
      });
      const closeMenu = () => {
        if (!multiMenu.hidden) {
          multiMenu.hidden = true;
          multiTrigger.setAttribute('aria-expanded', 'false');
        }
      };
      results.ownerDocument?.addEventListener('click', event => {
        if (multiWrap && !multiWrap.contains(event.target)) closeMenu();
      });
      multiWrap.addEventListener('keydown', event => {
        if (event.key === 'Escape') { closeMenu(); multiTrigger.focus(); }
      });
    }
    drawDaily();
    const drawBars = () => {
      const key = state.metric, target = results.querySelector('.promax-bars');
      if (!target) return;
      const visible = platforms.filter(p => current.platforms[p.id][key] !== null || (comparison && before.platforms[p.id][key] !== null));
      const max = Math.max(1, ...visible.flatMap(p => [current.platforms[p.id][key] || 0, before.platforms[p.id][key] || 0]));
      target.innerHTML = visible.length ? visible.map(p => `<div class="promax-platform"><strong>${p.name}</strong><div>${(comparison ? [current, before] : [current]).map((data, index) => `<div class="promax-bar-row" aria-label="${p.name}: ${text(index ? 'comparison' : 'primary')}"><span class="promax-track" aria-hidden="true"><span class="promax-bar ${index ? 'promax-before' : ''}" style="width:${Math.max(0, data.platforms[p.id][key] || 0) / max * 100}%"></span></span><span>${format(data.platforms[p.id][key], key)}</span></div>`).join('')}</div>${comparison && !costMetrics.includes(key) ? `<span>${change(model.growth(key, p.id))}</span>` : ''}</div>`).join('') : `<p class="promax-muted">${text('noData')}</p>`;
    };
    const metricSelect = results.querySelector('[name="metric"]');
    if (metricSelect) metricSelect.onchange = event => { state.metric = event.target.value; drawBars(); };
    const modeSelect = results.querySelector('[name="mode"]');
    if (modeSelect) modeSelect.onchange = event => { state.mode = event.target.value; render(); results.querySelector('[name="mode"]').focus(); };
    drawBars();
  }
  function setCampaigns() {
    const options = campaigns.filter(c => c.brand_id === state.brand).sort((a, b) => b.start_date.localeCompare(a.start_date));
    if (!options.some(c => c.campaign_id === state.campaign)) state.campaign = options[0]?.campaign_id || '';
    const others = options.filter(c => c.campaign_id !== state.campaign);
    if (!others.some(c => c.campaign_id === state.comparison)) state.comparison = '';
    const option = c => `<option value="${escapeHtml(c.campaign_id)}">${escapeHtml(c.campaign_name)} (#${escapeHtml(c.campaign_id)})</option>`;
    campaignSelect.innerHTML = `<option value="">${text('chooseCampaign')}</option>` + options.map(option).join('');
    comparisonSelect.innerHTML = `<option value="">${text('none')}</option>` + others.map(option).join('');
    campaignSelect.value = state.campaign; comparisonSelect.value = state.comparison;
    for (const [selector, id] of [['.promax-selected-period', state.campaign], ['.promax-comparison-period', state.comparison]]) {
      const item = campaigns.find(c => c.campaign_id === id);
      root.querySelector(selector).textContent = item ? period(item.start_date.slice(0, 10), item.end_date.slice(0, 10)) : '';
    }
  }
  function selectionMessage() {
    if (!brands.length) return text('emptyCatalog');
    if (!state.brand) return text('chooseBrand');
    return text(state.campaign ? 'changed' : 'empty');
  }
  function updateControls() {
    brandSelect.disabled = !catalogLoaded || !brands.length;
    campaignSelect.disabled = !catalogLoaded || !state.brand || !campaigns.some(c => c.brand_id === state.brand);
    comparisonSelect.disabled = campaignSelect.disabled || !state.campaign;
    button.textContent = text(!catalogLoaded || !brands.length ? 'retry' : 'apply');
    button.disabled = catalogLoaded && brands.length > 0 && !state.campaign;
  }
  function changed() {
    ++requestId; setCampaigns(); results.replaceChildren(); results.removeAttribute('aria-busy'); error.hidden = true; status.textContent = selectionMessage(); updateControls();
  }
  brandSelect.onchange = () => { state.brand = brandSelect.value; state.campaign = ''; state.comparison = ''; changed(); };
  campaignSelect.onchange = () => { state.campaign = campaignSelect.value; changed(); };
  comparisonSelect.onchange = () => { state.comparison = comparisonSelect.value; changed(); };
  root.querySelector('form').onsubmit = event => { event.preventDefault(); load(); };
  async function getData(query) {
    const response = await fetch('/api/kuponku-promax?' + new URLSearchParams(query), { credentials: 'same-origin' });
    const data = await response.json();
    if (!response.ok || !data.ok) throw Error(text('failed'));
    return data;
  }
  async function load() {
    const id = ++requestId;
    results.replaceChildren(); error.hidden = true; button.disabled = true; status.textContent = text(catalogLoaded ? 'loading' : 'loadingCatalog'); results.setAttribute('aria-busy', 'true');
    if (!catalogLoaded) {
      brandSelect.innerHTML = `<option value="">${text('loadingCatalog')}</option>`;
      brandSelect.disabled = campaignSelect.disabled = comparisonSelect.disabled = true;
    }
    try {
      if (!catalogLoaded || !brands.length) {
        const data = await getData({ action: 'campaigns' });
        if (id !== requestId) return;
        if (!Array.isArray(data.campaigns) || !Array.isArray(data.brands)) throw Error(text('failed'));
        campaigns = data.campaigns.map(c => ({ ...c, campaign_id: String(c.campaign_id), brand_id: String(c.brand_id) }));
        brands = data.brands.map(b => ({ ...b, id: String(b.id) }));
        catalogLoaded = true;
        brandSelect.innerHTML = `<option value="">${text('chooseBrand')}</option>` + brands.map(b => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('');
        if (!brands.some(b => b.id === state.brand)) state.brand = '';
        brandSelect.value = state.brand; setCampaigns();
      }
      if (!state.brand || !state.campaign) { status.textContent = selectionMessage(); return; }
      const data = await getData({ campaign_id: state.campaign, comparison_campaign_id: state.comparison });
      if (id !== requestId) return;
      primary = data.primary; comparison = data.comparison;
      status.textContent = [primary, comparison].filter(Boolean).map((item, index) => {
        const message = item.period.pending ? text('pending') : item.period.expired ? text('expired') : item.warnings?.length ? text('partial') : '';
        return message ? `${text(index ? 'comparison' : 'primary')}: ${message}` : '';
      }).filter(Boolean).join(' ');
      render();
    } catch (err) {
      console.error("[Promax]", err);
      if (id === requestId) {
        if (!catalogLoaded) brandSelect.innerHTML = `<option value="">${text('chooseBrand')}</option>`;
        status.textContent = ''; error.textContent = text('failed'); error.hidden = false;
      }
    } finally { if (id === requestId) { results.removeAttribute('aria-busy'); updateControls(); } }
  }
  root.refresh = () => load();
  root.updateLanguage = () => {
    if (renderedLanguage === getLanguage()) return;
    const previousIndex = renderedLanguage === 'en' ? 1 : 0;
    renderedLanguage = getLanguage();
    for (const [select, key] of [[brandSelect, 'brand'], [campaignSelect, 'main'], [comparisonSelect, 'other']]) {
      select.parentElement.firstChild.textContent = text(key);
    }
    // Translate status messages without changing the current loading/error state.
    const translations = Object.entries(copy).sort((a, b) => b[1][previousIndex].length - a[1][previousIndex].length);
    for (const node of [status, error]) {
      let value = node.textContent;
      for (const [key, variants] of translations) value = value.split(variants[previousIndex]).join(text(key));
      node.textContent = value;
    }
    brandSelect.options[0].textContent = text(catalogLoaded ? 'chooseBrand' : 'loadingCatalog');
    if (catalogLoaded) setCampaigns();
    button.textContent = text(!catalogLoaded || !brands.length ? 'retry' : 'apply');
    if (primary && results.childElementCount) {
      const expanded = [...results.querySelectorAll('details')].map(node => node.open);
      const scrolls = [...results.querySelectorAll('.promax-table-wrap')].map(node => node.scrollLeft);
      render();
      results.querySelectorAll('details').forEach((node, i) => { node.open = expanded[i]; });
      results.querySelectorAll('.promax-table-wrap').forEach((node, i) => { node.scrollLeft = scrolls[i] || 0; });
    }
  };
  load();
  return root;
}

export function dailyTable(current, before, platform, primaryName, comparisonName) {
  const dailyMetrics = [...metrics, 'uniqueRedeem', 'newUsers'];
  const sides = before ? [current, before] : [current];
  const selectedList = Array.isArray(platform)
    ? [...new Set(platform.filter(Boolean))]
    : (platform ? [platform] : []);
  const isAll = selectedList.length === 0 || selectedList.length === PROMAX_PLATFORMS.length;
  const singleId = !isAll && selectedList.length === 1 ? selectedList[0] : '';
  const selectedSet = new Set(selectedList);
  const platformName = formatDailyPlatformsLabel(selectedList);
  const title = `Performax ${text('daily')} - ${platformName}`;
  const count = Math.max(...sides.map(data => data.days));
  const valueFor = (data, start, end) => {
    if (isAll) {
      const summary = summarizePromax(data.rows, start, end);
      const userRow = data.dailyUsers?.find(row => row.date === start && row.platform === '');
      return { ...summary.total, uniqueRedeem: userRow?.uniqueRedeem ?? null, newUsers: userRow?.newUsers ?? null };
    }
    if (singleId) {
      const summary = summarizePromax(data.rows, start, end);
      const userRow = data.dailyUsers?.find(row => row.date === start && row.platform === singleId);
      return { ...summary.platforms[singleId], uniqueRedeem: userRow?.uniqueRedeem ?? null, newUsers: userRow?.newUsers ?? null };
    }
    const filteredRows = (data.rows || []).filter(row => selectedSet.has(row.platform));
    const summary = summarizePromax(filteredRows, start, end);
    return { ...summary.total, uniqueRedeem: null, newUsers: null };
  };
  const records = Array.from({ length: count }, (_, index) => ({
    day: index + 1,
    sides: sides.map(data => {
      const day = index < data.days ? new Date(Date.parse(data.start) + index * 86400000).toISOString().slice(0, 10) : '';
      return { date: day, values: valueFor(data, day, day) };
    }),
  }));
  const totals = sides.map(data => {
    if (!isAll && !singleId) {
      return { values: valueFor(data, data.start, data.end) };
    }
    const aggregate = singleId ? data.platforms?.[singleId] : data.total;
    return { values: { ...valueFor(data, data.start, data.end), uniqueRedeem: aggregate?.uniqueRedeem ?? null, newUsers: aggregate?.newUsers ?? null } };
  });
  const numericValues = items => dailyMetrics.flatMap(key => items.map(item => item.values[key]));
  const headers = [text('day'), ...sides.map((_, i) => `${text('date')} · ${i ? comparisonName : primaryName}`), ...dailyMetrics.flatMap(key => sides.map((_, i) => `${text(key)}${key === 'spent' ? ' (IDR)' : ''} · ${i ? comparisonName : primaryName}`))];
  const exportData = { title, headers, rows: [...records.map(record => [record.day, ...record.sides.map(item => item.date || null), ...numericValues(record.sides)]), [text('total'), ...sides.map(() => null), ...numericValues(totals)]] };
  if (!count) return { title, exportData, html: `<p class="promax-muted">${text('noData')}</p>` };
  const cells = items => dailyMetrics.map(key => items.map((item, index) => {
    const value = item.values[key];
    const primary = items[0].values[key];
    let indicator = '';
    if (index === 1 && Number.isFinite(value) && Number.isFinite(primary)) {
      const direction = value > primary ? 'higher' : value < primary ? 'lower' : 'equal';
      const symbol = direction === 'higher' ? '▲' : direction === 'lower' ? '▼' : '=';
      indicator = `<span class="promax-daily-delta promax-daily-${direction}" role="img" aria-label="${text(direction)}" title="${text(direction)}" data-export-ignore>${symbol}</span>`;
    }
    return `<td><span class="promax-daily-value">${indicator}<span>${format(value, key)}</span></span></td>`;
  }).join('')).join('');
  const caption = `${platformName} · ${text('primary')}: ${primaryName}${before ? ` · ${text('comparison')}: ${comparisonName}` : ''}`;
  const html = `<div class="promax-table-wrap"><table class="promax-daily-table promax-daily-users-table">
    <caption>${escapeHtml(caption)}</caption>
    <thead><tr><th rowspan="2" scope="col">${text('day')}<small>${text('date')}</small></th>${dailyMetrics.map(key => `<th colspan="${sides.length}" scope="colgroup">${text(key)}${key === 'spent' ? ' (IDR)' : ''}</th>`).join('')}</tr>
    <tr>${dailyMetrics.map(() => sides.map((_, i) => `<th scope="col">${text(i ? 'comparison' : 'primary')}</th>`).join('')).join('')}</tr></thead>
    <tbody>${records.map(record => `<tr><th scope="row">${text('day')} ${record.day}<small>${record.sides.map(item => item.date ? date(item.date) : '—').join(' / ')}</small></th>${cells(record.sides)}</tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">${text('total')}</th>${cells(totals)}</tr></tfoot>
  </table></div>`;
  return { html, title, exportData };
}
