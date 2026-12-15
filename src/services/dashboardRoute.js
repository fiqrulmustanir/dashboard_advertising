const pages = new Set(['dashboard', 'kpi-details', 'campaigns', 'reconciliation', 'outstanding', 'deposit', 'promax']);
const kpis = new Set(['revenue-usage', 'revenue-invoice', 'hpp', 'gop']);

export function dashboardHref(page = 'dashboard', kpi = 'revenue-usage') {
  if (!pages.has(page)) page = 'dashboard';
  return page === 'kpi-details' ? `#kpi-details/${kpis.has(kpi) ? kpi : 'revenue-usage'}` : `#${page}`;
}

export function parseDashboardHash(hash = '') {
  // Keep links from the former inline details working.
  const value = hash.replace(/^#/, '');
  if (value.startsWith('detail-kpi-') && kpis.has(value.slice(11))) {
    return { page: 'kpi-details', kpi: value.slice(11) };
  }
  const [page, kpi] = value.split('/');
  return { page: pages.has(page) ? page : 'dashboard', kpi: kpis.has(kpi) ? kpi : 'revenue-usage' };
}
