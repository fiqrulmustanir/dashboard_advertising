/**
 * Sidebar Component
 * Collapsible navigation with Aptana Enterprise branding and crisp iconography.
 */

const LOGO_URL = 'https://supa-site.aptana.co.id/storage/v1/object/public/Aptana-Website/home/Logo%20Aptana%20Only.svg';
import { t, tr } from '../utils/i18n.js';
import { icon } from '../utils/icons.js';
import { dashboardHref } from '../services/dashboardRoute.js';
import { canAccessPage } from '../services/authService.js';

const NAV_ITEMS = [
  { id: 'dashboard', labelKey: 'nav.executive', active: true },
  { id: 'kpi-details', labelKey: 'nav.kpiDetails', active: false },
  { id: 'campaigns', labelKey: 'nav.channel', active: false },
  { id: 'reconciliation', labelKey: 'nav.settlement', active: false },
  { id: 'outstanding', labelKey: 'nav.outstanding', active: false },
  { id: 'deposit', labelKey: 'nav.deposit', active: false },
  { id: 'promax', labelKey: 'nav.promax', active: false },
];

export function createSidebar(onToggle, onNavigate, onOpenAi) {
  const sidebar = document.createElement('aside');
  sidebar.className = 'sidebar';
  sidebar.id = 'app-sidebar';

  sidebar.innerHTML = `
    <div class="sidebar-brand">
      <div class="sidebar-logo-container">
        <img src="${LOGO_URL}" alt="Aptana Logo" class="sidebar-logo-img" onerror="this.onerror=null; this.src='data:image/svg+xml,%3Csvg xmlns=\\'http://www.w3.org/2000/svg\\' viewBox=\\'0 0 40 40\\'%3E%3Crect width=\\'40\\' height=\\'40\\' rx=\\'8\\' fill=\\'%232563EB\\'/ %3E%3Cpath d=\\'M12 28L20 12L28 28H12Z\\' fill=\\'white\\'/ %3E%3C/svg%3E';">
      </div>
      <div class="sidebar-brand-text">
        <div class="sidebar-brand-name">Aptana</div>
        <div class="sidebar-brand-sub">Advertising</div>
      </div>
    </div>

    <nav class="sidebar-nav">
      <div class="sidebar-nav-label">${tr('Ruang kerja')}</div>
      
      ${NAV_ITEMS.filter(item => canAccessPage(item.id)).map((item) => `
        <a href="${dashboardHref(item.id)}" class="nav-item ${item.active ? 'active' : ''}" data-page="${item.id}" id="nav-${item.id}" title="${t(item.labelKey)}" aria-label="${t(item.labelKey)}">
          <span class="nav-item-icon">${icon(item.id)}</span>
          <span class="nav-item-text">${t(item.labelKey)}</span>
        </a>
      `).join('')}

    </nav>

    <div class="sidebar-bottom">
      <button type="button" class="sidebar-ai-btn" id="sidebar-ask-ai-btn" title="Ask AI" aria-label="Ask AI" aria-expanded="false">
        <span class="sidebar-ai-icon">${icon('sparkles')}</span>
        <span class="sidebar-ai-text">Ask AI</span>
        <span class="sidebar-ai-badge">Beta</span>
      </button>

      <div class="sidebar-toggle" id="sidebar-toggle" title="${tr('Tutup menu')}">
        <span class="sidebar-toggle-icon" id="toggle-icon">«</span>
        <span class="sidebar-toggle-text">${t('nav.collapse')}</span>
      </div>
    </div>
  `;

  // Ask AI button
  const aiBtn = sidebar.querySelector('#sidebar-ask-ai-btn');
  if (aiBtn) {
    aiBtn.addEventListener('click', () => {
      if (onOpenAi) onOpenAi();
    });
  }

  // Toggle collapse
  const toggleBtn = sidebar.querySelector('#sidebar-toggle');
  toggleBtn.addEventListener('click', () => {
    const isCollapsed = sidebar.classList.toggle('collapsed');
    const icon = sidebar.querySelector('#toggle-icon');
    icon.textContent = isCollapsed ? '»' : '«';
    if (onToggle) onToggle(isCollapsed);
  });

  // Nav item click handlers
  sidebar.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      const pageId = item.dataset.page;
      sidebar.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('active'));
      item.classList.add('active');
      if (onNavigate) onNavigate(pageId);
    });
  });

  return sidebar;
}

export function setActiveNavItem(pageId) {
  const sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;
  sidebar.querySelectorAll('.nav-item').forEach((n) => {
    n.classList.toggle('active', n.dataset.page === pageId);
  });
}
