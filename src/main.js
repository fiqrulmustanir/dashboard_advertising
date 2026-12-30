import './styles/main.css';
import './styles/login.css';
import './styles/workspace.css';
import './styles/channel.css';
import './styles/promax.css';
import './styles/interactions.css';
import './styles/askAi.css';

import { tr, setLanguage, getLanguage, t } from './utils/i18n.js';
import { initTheme } from './utils/theme.js';
import { getMonthName } from './utils/formatters.js';
import { createDownloadButton, captureElementAsJpg } from './utils/reportDownloader.js';
import { requireDashboardSession, logoutDashboard } from './components/DashboardLogin.js';
import { fetchRemoteData } from './services/remoteData.js';
import { canAccessPage, getCurrentUser } from './services/authService.js';
import { computeAllMetrics } from './services/metricsCalculator.js';
import { computeChannelMetrics } from './services/channelMetrics.js';
import { extractChannelPeriodOptions } from './services/brandIndexer.js';
import { dashboardHref, parseDashboardHash } from './services/dashboardRoute.js';
import { createSidebar, setActiveNavItem } from './components/Sidebar.js';
import { initAskAiWidget, toggleAskAiWindow } from './components/AskAiWidget.js';
import { createTopbar, updateTopbarDataState } from './components/Topbar.js';
import { createFilterBar, getDefaultFilters } from './components/FilterBar.js';
import { createKpiGrid, updateKpiGrid } from './components/KpiCard.js';
import { createOverviewDetails, updateOverviewDetails, destroyOverviewDetails, openOverviewDetail } from './components/OverviewDetails.js';
import { createSalesRevenue, updateSalesRevenue } from './components/SalesRevenue.js';
import { createDataState } from './components/DataState.js';
import { createPage2View, updatePage2View } from './components/page2/Page2View.js';
import { createPage3View, updatePage3View, getActivePage3Channel } from './components/page3/Page3View.js';
import { createOutstandingView } from './components/page4/OutstandingView.js';
import { createDepositBalanceView } from './components/page5/DepositBalanceView.js';
import { getPromaxView } from './components/promax/PromaxView.js';

const remoteDataEnabled = import.meta.env.VITE_REMOTE_DATA === 'true';

const appState = {
  rekapData: [],
  hppData: [],
  usageData: [],
  metrics: null,
  salesQuery: '',
  selectedSales: [],

  channelData: {
    rekap: [],
    kuponku: [],
    kuponkuChannel: [],
    sms: [],
    medsos: [],
    waba: [],
    summaryKuponku: [],
  },
  channelMetrics: null,
  channelBrand: '',
  wabaCompany: '',
  medsosCompany: '',

  outstandingData: null,
  filters: getDefaultFilters(),
  activePage: parseDashboardHash(window.location.hash).page,
  detailKpi: parseDashboardHash(window.location.hash).kpi,
  initialized: false,
  isRefreshing: false,
  lastUpdatedAt: null,
  dataStatus: 'loading',
  dataMessage: tr('Menyiapkan sumber data…'),
};

async function init() {
  initTheme();
  await new Promise(resolve => setTimeout(resolve, 0));

  try {
    await requireDashboardSession();
    if (getCurrentUser()?.role === 'performax_viewer') {
      appState.activePage = 'promax';
      window.history.replaceState(null, '', dashboardHref('promax'));
      appState.dataStatus = 'ready';
      appState.initialized = true;
      renderApp();
      return;
    }
    renderApp();
    await loadLiveData();
  } catch (error) {
    console.error('[Aptana Dashboard] Failed to load data:', error);
    showError(tr('Gagal memuat data. ') + tr(error.message));
    return;
  }

  recalculateAllMetrics();
  appState.dataStatus = 'ready';
  renderApp();
  appState.initialized = true;
}

function markDataUpdated(timestamp) {
  appState.lastUpdatedAt = timestamp && Number.isFinite(Date.parse(timestamp)) ? timestamp : null;
}

async function refreshData() {
  if (appState.activePage === 'promax') {
    await getPromaxView().refresh();
    return;
  }
  if (appState.activePage === 'deposit') {
    document.querySelector('.deposit-page button')?.click();
    return;
  }
  if (appState.isRefreshing) return;
  appState.isRefreshing = true;
  const isAlreadyReady = appState.dataStatus === 'ready';

  try {
    updateTopbarDataState({ loading: true, lastUpdatedAt: appState.lastUpdatedAt });
    if (!isAlreadyReady) {
      setDataStatus('loading', tr('Memperbarui data dari SharePoint…'));
    }
    await new Promise(resolve => setTimeout(resolve, 0));
    await loadLiveData({ syncRemote: true });

    recalculateAllMetrics();
    appState.initialized = true;
    appState.dataStatus = 'ready';
    updateTopbarDataState({ loading: false, lastUpdatedAt: appState.lastUpdatedAt });

    if (appState.activePage === 'outstanding') {
      renderActiveView(document.getElementById('active-view-container'));
    } else if (appState.activePage === 'campaigns') {
      updatePage2View(appState.channelData);
    } else if (appState.activePage === 'reconciliation') {
      updatePage3View(appState.channelMetrics || appState.channelData, appState.filters);
    } else {
      updateKpiGrid(appState.metrics);
      updateOverviewDetails(appState.rekapData, appState.hppData, appState.filters, appState.channelData);
      updateSalesRevenue(appState.channelData, appState.filters);
    }
    refreshFilterBar();
  } catch (error) {
    console.error('[Aptana Dashboard] Pembaruan gagal:', error);
    updateTopbarDataState({ loading: false, lastUpdatedAt: appState.lastUpdatedAt });
    if (!isAlreadyReady) {
      setDataStatus('error', tr('Pembaruan data gagal. ') + tr(error.message));
    } else {
      appState.dataStatus = 'ready';
      updateTopbarDataState({
        lastUpdatedAt: appState.lastUpdatedAt,
        error: tr(error.message) + tr(' Data sebelumnya tetap ditampilkan.'),
      });
    }
  } finally {
    appState.isRefreshing = false;
  }
}

function recalculateAllMetrics() {
  appState.metrics = computeAllMetrics(
    appState.rekapData,
    appState.hppData,
    appState.filters,
    appState.channelData,
  );
  appState.channelMetrics = computeChannelMetrics(appState.channelData, {
    ...appState.filters,
    brand: appState.channelBrand,
    brandMatch: 'exact',
    kuponkuBrand: '',
    company: appState.wabaCompany,
    medsosCompany: appState.medsosCompany,
  });
}

async function loadLiveData({ syncRemote = false } = {}) {
  if (!canAccessPage('dashboard')) return;
  if (remoteDataEnabled) {
    const snapshot = await fetchRemoteData({ refresh: syncRemote });
    applyLoadedData(snapshot.data, snapshot.updatedAt);
    return;
  }

  let directData = null;
  if (syncRemote) {
    const response = await fetch('/api/update-data', {
      method: 'POST',
      headers: { 'X-Dashboard-Update': '1' },
      cache: 'no-store',
      signal: AbortSignal.timeout(360000),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(tr('Sinkronisasi sumber gagal (status: ') + response.status + tr('). Pastikan SharePoint dapat diakses.'));
    }
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(tr(result.message || 'Sinkronisasi sumber belum berhasil.'));
    if (result.data) directData = result.data;
  }

  let allData = directData;
  if (!allData) {
    if (appState.dataStatus !== 'ready') setDataStatus('loading', tr('Memuat data dashboard…'));
    const { googleSheetsService } = await import('./services/googleSheetsService.js');
    allData = await googleSheetsService.fetchAllData({
      onProgress: message => {
        if (appState.dataStatus !== 'ready') setDataStatus('loading', message);
      },
    });
  }

  const metadata = await fetch('/data-version.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  applyLoadedData(allData, metadata?.updatedAt);
}

function applyLoadedData(allData, updatedAt) {
  appState.outstandingData = {
    outstanding: allData.outstanding,
    bupot: allData.bupot,
    outstandingError: allData.outstandingError,
  };
  appState.rekapData = allData.rekap || [];
  appState.hppData = allData.hpp || [];
  appState.usageData = allData.usage || [];

  appState.channelData = {
    rekap: appState.rekapData,
    kuponku: allData.kuponku || [],
    kuponkuChannel: allData.kuponkuChannel || [],
    sms: allData.sms || [],
    medsos: allData.medsos || [],
    waba: allData.waba || [],
    summaryKuponku: allData.summaryKuponku || [],
  };

  markDataUpdated(updatedAt);
}

let promaxScrollY = 0;
function rememberPromaxScroll() {
  if (document.querySelector('#active-view-container > .promax-page')) promaxScrollY = window.scrollY;
}

function renderApp() {
  rememberPromaxScroll();
  destroyOverviewDetails();
  const app = document.getElementById('app');
  app.innerHTML = '';
  app.className = 'app-layout';

  const sidebar = createSidebar(
    isCollapsed => {
      const mainContainer = document.getElementById('main-container');
      if (mainContainer) mainContainer.classList.toggle('sidebar-collapsed', isCollapsed);
    },
    pageId => navigateToPage(pageId),
    () => toggleAskAiWindow(),
  );
  app.appendChild(sidebar);
  setActiveNavItem(appState.activePage);
  initAskAiWidget({
    getContext: () => ({
      activePage: appState.activePage,
      lastUpdatedAt: appState.lastUpdatedAt,
    }),
  });

  const mainContainer = document.createElement('div');
  mainContainer.className = 'main-container';
  mainContainer.id = 'main-container';

  const topbar = createTopbar(handleLanguageToggle, refreshData, {
    loading: appState.dataStatus === 'loading',
    lastUpdatedAt: appState.lastUpdatedAt,
  });
  const right = topbar.querySelector?.('#topbar-profile-menu');
  if (right) {
    const logout = document.createElement('button');
    logout.type = 'button';
    logout.className = 'topbar-pill-btn topbar-logout-btn';
    logout.textContent = tr('Keluar');
    logout.title = tr('Keluar dari Sesi');
    logout.addEventListener('click', () => {
      logoutDashboard().catch(error => updateTopbarDataState({ lastUpdatedAt: appState.lastUpdatedAt, error: error.message }));
    });
    right.appendChild(logout);
  }
  mainContainer.appendChild(topbar);

  const main = document.createElement('main');
  main.className = 'main-content';
  main.id = 'main-content';

  const filterSlot = document.createElement('div');
  filterSlot.id = 'global-filter-slot';
  main.appendChild(filterSlot);

  const viewContainer = document.createElement('div');
  viewContainer.id = 'active-view-container';
  main.appendChild(viewContainer);

  const footer = document.createElement('footer');
  footer.style.cssText = 'text-align:center; padding:24px 0 12px; color:var(--color-text-muted); font-size:var(--text-xs);';
  footer.innerHTML = '<p>© 2026 PT Aptana Citra Solusindo · Advertising</p>';
  main.appendChild(footer);

  mainContainer.appendChild(main);
  app.appendChild(mainContainer);
  renderActiveView(viewContainer);
}

function navigateToPage(pageId) {
  if (!canAccessPage(pageId)) pageId = 'promax';
  const hash = dashboardHref(pageId, appState.detailKpi);
  if (window.location.hash !== hash) window.location.hash = hash;
}

function handleRouteChange() {
  const route = parseDashboardHash(window.location.hash);
  if (!canAccessPage(route.page)) {
    route.page = 'promax';
    window.history.replaceState(null, '', dashboardHref('promax'));
  }
  if (appState.activePage === route.page && route.page === 'kpi-details') {
    appState.detailKpi = route.kpi;
    openOverviewDetail(route.kpi);
    return;
  }
  if (appState.activePage === route.page) return;
  appState.activePage = route.page;
  appState.detailKpi = route.kpi;
  setActiveNavItem(route.page);
  const viewContainer = document.getElementById('active-view-container');
  if (viewContainer) {
    renderActiveView(viewContainer);
    viewContainer.querySelector('h1')?.focus({ preventScroll: true });
    window.scrollTo({ top: route.page === 'promax' ? promaxScrollY : 0, behavior: 'instant' });
  }
}

function refreshFilterBar() {
  if (['promax', 'deposit', 'outstanding'].includes(appState.activePage) || appState.dataStatus !== 'ready') {
    document.getElementById('filter-bar')?.remove();
    return;
  }
  const isChannelPage = appState.activePage === 'reconciliation';
  const channel = isChannelPage ? getActivePage3Channel() : '';
  const showBrand = isChannelPage && channel !== 'kuponku';
  const companyMode = channel === 'waba' || channel === 'medsos';
  const slot = document.getElementById(isChannelPage ? 'p3-filter-slot' : 'global-filter-slot');
  if (!slot) return;
  document.getElementById('filter-bar')?.remove();

  const brands = showBrand ? extractChannelPeriodOptions(appState.channelData, channel, appState.filters) : [];
  const selectionKey = channel === 'medsos' ? 'medsosCompany' : channel === 'waba' ? 'wabaCompany' : 'channelBrand';
  const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (showBrand && appState[selectionKey] && !brands.some(name => normalize(name) === normalize(appState[selectionKey]))) {
    appState[selectionKey] = '';
    recalculateAllMetrics();
    updatePage3View(appState.channelMetrics || appState.channelData, appState.filters);
  }

  const next = createFilterBar(handleFilterChange, {
    ...appState.filters,
    brand: channel === 'medsos' ? appState.medsosCompany
      : channel === 'waba' ? appState.wabaCompany
      : showBrand ? appState.channelBrand : '',
  }, brands, { showBrand, companyMode });
  next.style.display = appState.activePage === 'campaigns' ? 'none' : '';
  slot.replaceChildren(next);
}

function renderActiveView(container) {
  rememberPromaxScroll();
  destroyOverviewDetails();
  const globalSlot = document.getElementById('global-filter-slot');
  if (globalSlot && container.contains(globalSlot)) container.before(globalSlot);
  container.innerHTML = '';
  if (renderDataState(container)) return;

  if (appState.activePage === 'kpi-details') {
    const details = createOverviewDetails(appState.rekapData, appState.hppData, appState.filters, appState.channelData, appState.detailKpi);
    container.appendChild(details);
    if (globalSlot) details.querySelector('.detail-page-filter').appendChild(globalSlot);
  } else if (appState.activePage === 'promax') {
    container.appendChild(getPromaxView());
    window.scrollTo({ top: promaxScrollY, behavior: 'instant' });
  } else if (appState.activePage === 'deposit') {
    container.appendChild(createDepositBalanceView());
  } else if (appState.activePage === 'outstanding') {
    container.appendChild(createOutstandingView(appState.outstandingData));
  } else if (appState.activePage === 'campaigns') {
    container.appendChild(createPage2View(appState.channelData));
  } else if (appState.activePage === 'reconciliation') {
    container.appendChild(createPage3View(appState.channelMetrics || appState.channelData, appState.filters, handleFilterChange, refreshFilterBar));
  } else {
    const page1 = renderPage1View();
    container.appendChild(page1);
    if (globalSlot) page1.querySelector('.page-header').after(globalSlot);
  }
  refreshFilterBar();
}

function renderPage1View() {
  const container = document.createElement('div');
  container.className = 'page-container page-1-container';
  container.id = 'page-1-container';

  const header = document.createElement('div');
  header.className = 'page-header animate-fade-in-up stagger-1';
  header.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
      <div>
        <h1 style="font-size:var(--text-2xl);font-weight:var(--font-bold);color:var(--color-text);">
          ${t('nav.executive')}
        </h1>
        <p style="color:var(--color-text-muted);font-size:var(--text-sm);margin-top:2px;">
          ${tr('Pendapatan, biaya, dan margin advertising.')}
        </p>
      </div>
    </div>
  `;
  container.appendChild(header);

  const downloadBar = document.createElement('div');
  downloadBar.className = 'report-download-bar';

  const btnKpi = createDownloadButton(tr('Unduh Laporan (JPG)'), async () => {
    const kpiEl = document.getElementById('kpi-grid');
    if (!kpiEl) throw new Error(tr('KPI grid tidak ditemukan'));
    const today = new Date().toISOString().slice(0, 10);
    const yearLabel = appState.filters.year ? `${appState.filters.year}` : tr('Semua Tahun');
    const monthLabel = appState.filters.months?.length ? getMonthName(appState.filters.months[0]) : tr('Semua Bulan');
    const periodLabel = appState.filters.months?.length ? `${monthLabel} ${yearLabel}` : yearLabel;
    const brandLabel = appState.filters.brand || tr('Semua Brand');

    await captureElementAsJpg(kpiEl, `laporan-kpi-overview-${today}`, {
      header: {
        title: t('nav.executive'),
        subtitle: tr('Ringkasan performa finansial dan operasional Advertising'),
        filters: [
          { label: `📅 ${tr('Periode')}`, value: periodLabel },
          { label: '🏷️ Brand / Klien', value: brandLabel },
        ],
      },
    });
  });
  downloadBar.appendChild(btnKpi);
  container.appendChild(downloadBar);

  container.appendChild(createKpiGrid(appState.metrics));
  container.appendChild(createSalesRevenue(
    appState.channelData,
    appState.filters,
    { query: appState.salesQuery, selected: appState.selectedSales },
    ({ query, selected }) => {
      appState.salesQuery = query;
      appState.selectedSales = selected;
    },
  ));

  return container;
}

function handleFilterChange(newFilters) {
  if (appState.dataStatus && appState.dataStatus !== 'ready') return;
  const { brand, ...sharedFilters } = newFilters;
  if (appState.activePage === 'reconciliation' && brand !== undefined) {
    if (getActivePage3Channel() === 'waba') appState.wabaCompany = brand;
    else if (getActivePage3Channel() === 'medsos') appState.medsosCompany = brand;
    else if (getActivePage3Channel() === 'sms') appState.channelBrand = brand;
  }
  appState.filters = {
    ...appState.filters,
    ...sharedFilters,
  };

  recalculateAllMetrics();

  if (appState.activePage === 'campaigns') {
    updatePage2View(appState.channelData);
  } else if (appState.activePage === 'reconciliation') {
    updatePage3View(appState.channelMetrics || appState.channelData, appState.filters);
  } else {
    updateKpiGrid(appState.metrics);
    updateOverviewDetails(appState.rekapData, appState.hppData, appState.filters, appState.channelData);
    updateSalesRevenue(appState.channelData, appState.filters);
  }
  refreshFilterBar();
}

function setDataStatus(status, message) {
  const same = appState.dataStatus === status;
  appState.dataStatus = status;
  appState.dataMessage = message;
  updateTopbarDataState({ loading: status === 'loading', lastUpdatedAt: appState.lastUpdatedAt });
  const detail = document.getElementById('data-state-message');
  if (same && status === 'loading' && detail) {
    detail.textContent = tr(message);
    return;
  }
  const view = document.getElementById('active-view-container');
  if (view) renderActiveView(view);
}

function renderDataState(container) {
  const page = appState.activePage;
  if (page === 'promax' || page === 'deposit') {
    container.removeAttribute('aria-busy');
    return false;
  }
  if (page === 'outstanding' && appState.dataStatus === 'ready') {
    container.removeAttribute('aria-busy');
    return false;
  }
  const titles = {
    dashboard: 'Executive & Financial Overview',
    campaigns: 'Campaign Performance',
    reconciliation: 'Channel',
  };
  const hasData = page === 'campaigns'
    ? appState.channelData.kuponku.length > 0
    : page === 'reconciliation'
      ? ['kuponkuChannel', 'sms', 'waba', 'medsos'].some(key => appState.channelData[key]?.length)
      : appState.rekapData.length + appState.hppData.length > 0
        || ['kuponkuChannel', 'sms', 'waba', 'medsos'].some(key => appState.channelData[key]?.length);

  if (appState.dataStatus === 'ready' && hasData) {
    container.removeAttribute('aria-busy');
    return false;
  }
  document.getElementById('filter-bar')?.remove();
  const status = appState.dataStatus === 'ready' ? 'empty' : appState.dataStatus;
  container.setAttribute('aria-busy', String(status === 'loading'));
  container.appendChild(createDataState({
    status,
    page: titles[page] || 'Dashboard',
    message: status === 'empty'
      ? tr('Sumber data untuk halaman ini belum berisi baris yang dapat ditampilkan.')
      : appState.dataMessage,
    retry: refreshData,
  }));
  return true;
}

function showError(message) {
  setDataStatus('error', message);
}

export function handleLanguageToggle() {
  setLanguage(getLanguage() === 'id' ? 'en' : 'id');
  renderApp();
}

document.addEventListener('DOMContentLoaded', init);
window.addEventListener('hashchange', handleRouteChange);
