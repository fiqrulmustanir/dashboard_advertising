import { tr } from '../utils/i18n.js';
/**
 * KPI Scorecard Component — Overview Page
 * Overview financial metrics:
 * Title, full-precision currency value, and source count
 * Margin shown alongside GOP
 */
import { formatIDR, formatPercent, formatNumber } from '../utils/formatters.js';
import { t } from '../utils/i18n.js';
import { icon } from '../utils/icons.js';
import { dashboardHref } from '../services/dashboardRoute.js';


/**
 * Create KPI cards grid from metrics.
 * @param {Object} metrics - Computed metrics from metricsCalculator.
 * @returns {HTMLElement}
 */
export function createKpiGrid(metrics) {
  const grid = document.createElement('div');
  grid.className = 'kpi-grid kpi-grid-overview';
  grid.id = 'kpi-grid';

  const usageCount = formatNumber(metrics.revenueUsageRowCount ?? 0);
  const invoiceCount = formatNumber(metrics.revenueInvoiceRowCount ?? metrics.filteredData?.length ?? 0);
  const hppCount = formatNumber(metrics.hppRowCount ?? 0);

  const cards = [
    {
      id: 'kpi-revenue-usage',
      accent: 'blue',
      title: t('kpi.revenueUsage') || 'Revenue Usage',
      value: metrics.revenueUsage,
      formatted: formatIDR(metrics.revenueUsage),
      delta: null,
      subtitle: `${usageCount}${tr(" baris data ditemukan")}`,
      isCurrency: true,
    },
    {
      id: 'kpi-revenue-invoice',
      accent: 'green',
      title: t('kpi.revenueInvoice') || 'Revenue Invoice',
      value: metrics.revenueInvoice,
      formatted: formatIDR(metrics.revenueInvoice),
      delta: null,
      subtitle: `${invoiceCount}${tr(" baris data ditemukan")}`,
      isCurrency: true,
    },
    {
      id: 'kpi-hpp',
      accent: 'orange',
      title: t('kpi.hpp') || 'HPP',
      value: metrics.totalHPP,
      formatted: formatIDR(metrics.totalHPP),
      delta: null,
      subtitle: `${hppCount}${tr(" baris data ditemukan")}`,
      isCurrency: true,
    },
    {
      id: 'kpi-gop',
      accent: 'purple',
      title: t('kpi.gop') || 'GOP',
      value: metrics.gop,
      formatted: formatIDR(metrics.gop),
      delta: metrics.gopMargin,
      subtitle: tr("Dari selisih Revenue Usage & HPP"),
      isCurrency: true,
    },         
  ];

  cards.forEach((card, index) => {
    const el = document.createElement('div');
    el.className = `kpi-card kpi-card-overview kpi-card--${card.accent} animate-fade-in-up stagger-${index + 2}`;
    el.id = card.id;

    let deltaHTML = '';
    if (card.delta !== null && card.delta !== undefined) {
      const cls = card.delta >= 30 ? 'delta-positive' : card.delta >= 15 ? 'delta-neutral' : 'delta-negative';
      deltaHTML = `<span class="kpi-card-delta-badge ${cls}">Margin ${formatPercent(card.delta)}</span>`;
    }

    el.innerHTML = `
      <div class="kpi-card-meta kpi-card-heading">
        <div class="kpi-card-title">${card.title}</div>
        ${deltaHTML}
      </div>
      <div class="kpi-card-right">
        <div class="kpi-card-value" data-target="${card.value}" data-currency="${card.isCurrency}">
          ${card.formatted}
        </div>
      </div>
      <div class="kpi-card-meta kpi-card-description">
        <div class="kpi-card-subtitle" title="${card.subtitle}">${card.subtitle}</div>
      </div>
      <a class="kpi-detail-link" href="${dashboardHref('kpi-details', card.id.slice(4))}" aria-label="${tr('Lihat rincian')} ${card.title}"><span>${tr('Lihat rincian')}</span><span class="kpi-detail-link-icon">${icon('arrowRight')}</span></a>
    `;

    grid.appendChild(el);
  });

  // Animate count-up after DOM insertion
  requestAnimationFrame(() => {
    grid.querySelectorAll('.kpi-card-value').forEach((el) => {
      animateValue(el);
    });
  });

  return grid;
}

/**
 * Update KPI cards with new metrics (in-place update).
 */
export function updateKpiGrid(metrics) {
  const usageCount = formatNumber(metrics.revenueUsageRowCount ?? 0);
  const invoiceCount = formatNumber(metrics.revenueInvoiceRowCount ?? metrics.filteredData?.length ?? 0);
  const hppCount = formatNumber(metrics.hppRowCount ?? 0);

  const updates = {
    'kpi-revenue-usage': {
      value: metrics.revenueUsage,
      formatted: formatIDR(metrics.revenueUsage),
      subtitle: `${usageCount}${tr(" baris data ditemukan")}`,
    },
    'kpi-revenue-invoice': {
      value: metrics.revenueInvoice,
      formatted: formatIDR(metrics.revenueInvoice),
      subtitle: `${invoiceCount}${tr(" baris data ditemukan")}`,
    },
    'kpi-hpp': {
      value: metrics.totalHPP,
      formatted: formatIDR(metrics.totalHPP),
      subtitle: `${hppCount}${tr(" baris data ditemukan")}`,
    },
    'kpi-gop': {
      value: metrics.gop,
      formatted: formatIDR(metrics.gop),
      delta: metrics.gopMargin,
      subtitle: tr("Dari selisih Revenue Usage & HPP"),
    },
  };

  Object.entries(updates).forEach(([id, data]) => {
    const card = document.getElementById(id);
    if (!card) return;

    const valueEl = card.querySelector('.kpi-card-value');
    if (valueEl) {
      valueEl.dataset.target = data.value;
      valueEl.textContent = data.formatted;
      animateValue(valueEl);
    }

    if (data.subtitle) {
      const subEl = card.querySelector('.kpi-card-subtitle');
      if (subEl) {
        subEl.textContent = data.subtitle;
        subEl.title = data.subtitle;
      }
    }

    if (data.delta !== undefined) {
      const deltaEl = card.querySelector('.kpi-card-delta-badge');
      if (deltaEl) {
        deltaEl.textContent = `Margin ${formatPercent(data.delta)}`;
        deltaEl.className = `kpi-card-delta-badge ${data.delta >= 30 ? 'delta-positive' : data.delta >= 15 ? 'delta-neutral' : 'delta-negative'}`;
      }
    }
  });
}

/**
 * Simple animated count-up effect.
 */
function animateValue(element) {
  element.style.animation = 'none';
}
