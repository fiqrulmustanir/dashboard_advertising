import { tr } from '../utils/i18n.js';
/**
 * Topbar Header Component
 * Workspace identity, update status, language and theme controls.
 */
import { getCurrentTheme, toggleTheme, THEMES } from '../utils/theme.js';
import { getLanguage, getLocale } from '../utils/i18n.js';
import { icon as lineIcon } from '../utils/icons.js';
import { getCurrentUser } from '../services/authService.js';

function getClockData() {
  const now = new Date();
  const lang = getLanguage();

  const timeStr = now.toLocaleTimeString(getLocale(), { timeZone: 'Asia/Makassar', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-GB', {
    timeZone: 'Asia/Makassar', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });

  return { timeStr, dateStr };
}

export function createTopbar(onLanguageToggle, onUpdateData, dataState = {}) {
  const topbar = document.createElement('header');
  topbar.className = 'app-topbar';
  topbar.id = 'app-topbar';

  const currentTheme = getCurrentTheme();
  const { timeStr, dateStr } = getClockData();
  const user = getCurrentUser() || { username: 'User', name: 'User', role: 'admin' };

  topbar.innerHTML = `
    <div class="topbar-left">
      <div class="topbar-greeting-block">
        <div class="topbar-greeting-text">
          <span class="topbar-greeting-label">Advertising <span class="workspace-divider">/</span> ${tr('Ruang kerja')}</span>
          <span class="topbar-datetime" id="topbar-datetime">
            <span id="topbar-live-clock">${timeStr}</span>
            <span class="topbar-date-sep">•</span>
            <span id="topbar-live-date">${dateStr}</span>
          </span>
        </div>
      </div>
    </div>

    <div class="topbar-right">
      <div class="topbar-data-update">
        <button type="button" class="topbar-pill-btn" id="update-data-btn">↻ Update Data</button>
        <small id="last-data-update" aria-live="polite"></small>
        <small id="data-update-error" role="alert" style="color:var(--color-danger)"></small>
      </div>
      <button class="topbar-pill-btn lang-toggle" id="lang-toggle-btn" title="${tr('Beralih bahasa')}" aria-label="${tr('Beralih bahasa')}">
        <span class="${getLanguage() === 'en' ? 'lang-active' : ''}">EN</span>
        <span class="lang-divider">/</span>
        <span class="${getLanguage() === 'id' ? 'lang-active' : ''}">ID</span>
      </button>

      <button class="topbar-icon-btn theme-toggle-btn" id="theme-toggle-btn" title="${tr('Ubah tema terang / gelap')}" aria-label="${tr('Ubah tema terang / gelap')}">
        <span class="theme-icon-light" style="display:${currentTheme === THEMES.DARK ? 'none' : 'inline-block'};">${lineIcon('moon')}</span>
        <span class="theme-icon-dark" style="display:${currentTheme === THEMES.DARK ? 'inline-block' : 'none'};">${lineIcon('sun')}</span>
      </button>

      <button type="button" class="topbar-user-badge" id="topbar-user-badge" popovertarget="topbar-profile-menu" aria-label="${tr('Profil Pengguna')}" title="${user.username || user.name || 'User'}">
        <span class="topbar-user-avatar">${(user.username || user.name || 'U').slice(0, 2).toUpperCase()}</span>
        <span class="topbar-user-name">${user.username || user.name || 'User'}</span>
      </button>
      <div id="topbar-profile-menu" class="topbar-profile-menu" popover></div>
    </div>
  `;

  topbar.querySelector('#update-data-btn').addEventListener('click', () => {
    if (!topbar.querySelector('#update-data-btn').disabled) onUpdateData?.();
  });
  updateTopbarDataState(dataState, topbar);

  // Theme toggle
  const themeBtn = topbar.querySelector('#theme-toggle-btn');
  themeBtn.addEventListener('click', () => {
    const newTheme = toggleTheme();
    const lightIcon = themeBtn.querySelector('.theme-icon-light');
    const darkIcon = themeBtn.querySelector('.theme-icon-dark');
    if (lightIcon && darkIcon) {
      lightIcon.style.display = newTheme === THEMES.DARK ? 'none' : 'inline-block';
      darkIcon.style.display = newTheme === THEMES.DARK ? 'inline-block' : 'none';
    }
  });

  // Language toggle
  const langBtn = topbar.querySelector('#lang-toggle-btn');
  if (langBtn && typeof onLanguageToggle === 'function') {
    langBtn.addEventListener('click', onLanguageToggle);
  }

  // Live clock — update every second
  startTopbarClock(topbar);

  return topbar;
}

function startTopbarClock(container) {
  const timer = setInterval(() => {
    if (!container.isConnected) { clearInterval(timer); return; }
    const { timeStr, dateStr } = getClockData();
    const clockEl = container.querySelector('#topbar-live-clock');
    const dateEl  = container.querySelector('#topbar-live-date');
    if (clockEl) clockEl.textContent = timeStr;
    if (dateEl)  dateEl.textContent  = dateStr;
  }, 1000);
}

export function updateTopbarDataState({ loading = false, lastUpdatedAt = null, error = '' } = {}, root = document) {
  const errorLabel = root.querySelector('#data-update-error');
  if (errorLabel) errorLabel.textContent = tr(error);
  const button = root.querySelector('#update-data-btn');
  if (button) {
    button.disabled = loading;
    button.setAttribute('aria-busy', String(loading));
    button.textContent = loading ? tr("Memperbarui…") : '↻ Update Data';
  }
  const label = root.querySelector('#last-data-update');
  if (label) {
    const valid = lastUpdatedAt && !Number.isNaN(Date.parse(lastUpdatedAt));
    label.textContent = valid ? tr("Terakhir diperbarui: ") + new Intl.DateTimeFormat(getLocale(), {
      timeZone: 'Asia/Makassar', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).format(new Date(lastUpdatedAt)) + ' WITA' : tr("Belum ada pembaruan berhasil");
    label.title = tr("Waktu terakhir data berhasil dimuat dan dihitung oleh dashboard.");
  }
}
