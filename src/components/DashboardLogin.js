import { tr, getLanguage, setLanguage } from '../utils/i18n.js';
import { getCurrentTheme, toggleTheme, THEMES } from '../utils/theme.js';
import { icon } from '../utils/icons.js';
import { setCurrentUser, clearCurrentUser } from '../services/authService.js';

const LOGO_URL = 'https://supa-site.aptana.co.id/storage/v1/object/public/Aptana-Website/home/Logo%20Aptana%20Only.svg';

/**
 * Ensures an active authenticated session exists before loading dashboard datasets.
 * Direct authentication via User ID (Username) and Password.
 */
export async function requireDashboardSession() {
  try {
    const response = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' });
    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      if (data.user) setCurrentUser(data.user);
      return;
    }
    if (response.status !== 401) {
      throw new Error(tr('Layanan login belum tersedia. Hubungi administrator.'));
    }
  } catch (err) {
    if (err.message?.includes(tr('Layanan login belum tersedia'))) throw err;
    console.warn('[Session] Pemeriksaan awal sesi:', err.message);
  }

  const app = document.getElementById('app');
  app.className = 'dashboard-login';

  const currentTheme = getCurrentTheme();

  app.innerHTML = `
    <div class="login-header-utils">
      <button type="button" class="login-util-btn" id="login-theme-toggle" title="${tr('Ubah tema terang / gelap')}" aria-label="${tr('Ubah tema terang / gelap')}">
        <span class="theme-icon-light" style="display:${currentTheme === THEMES.DARK ? 'none' : 'inline-block'};">${icon('moon')}</span>
        <span class="theme-icon-dark" style="display:${currentTheme === THEMES.DARK ? 'inline-block' : 'none'};">${icon('sun')}</span>
      </button>
      <button type="button" class="login-util-btn" id="login-language-toggle" aria-label="${tr('Beralih bahasa')}">
        ${getLanguage() === 'id' ? 'English' : 'Bahasa Indonesia'}
      </button>
    </div>

    <form class="dashboard-login-card" id="dashboard-login-form">
      <div class="dashboard-login-header">
        <div class="dashboard-login-logo-wrap">
          <img src="${LOGO_URL}" alt="Aptana Logo" class="dashboard-login-logo" onerror="this.onerror=null; this.src='data:image/svg+xml,%3Csvg xmlns=\\'http://www.w3.org/2000/svg\\' viewBox=\\'0 0 40 40\\'%3E%3Crect width=\\'40\\' height=\\'40\\' rx=\\'8\\' fill=\\'%232563EB\\'/ %3E%3Cpath d=\\'M12 28L20 12L28 28H12Z\\' fill=\\'white\\'/ %3E%3C/svg%3E';" />
        </div>
        <p class="dashboard-login-brand">APTANA ADVERTISING</p>
        <h1 id="login-heading">${tr('Masuk ke dashboard')}</h1>
        <p class="dashboard-login-subtitle" id="login-subheading">${tr('Masukkan ID Pengguna dan kata sandi akses.')}</p>
      </div>

      <div class="login-fields-container">
        <div class="login-field-group">
          <label for="dashboard-username">${tr('ID Pengguna')}</label>
          <div class="login-input-wrap">
            <input id="dashboard-username" type="text" autocomplete="username" placeholder="${tr('Masukkan ID Pengguna...')}" maxlength="128" />
          </div>
        </div>

        <div class="login-field-group">
          <label for="dashboard-password">${tr('Kata sandi')}</label>
          <div class="login-input-wrap">
            <input id="dashboard-password" type="password" autocomplete="current-password" required maxlength="256" placeholder="${tr('Masukkan kata sandi...')}" />
            <button type="button" class="login-input-icon" id="toggle-password-visibility" title="${tr('Tampilkan kata sandi')}" aria-label="${tr('Tampilkan kata sandi')}">
              ${icon('eye')}
            </button>
          </div>
        </div>

        <div class="login-options-row">
          <label class="login-remember-wrap">
            <input type="checkbox" id="login-remember" checked />
            <span>${tr('Ingat sesi saya')}</span>
          </label>
        </div>
      </div>

      <p class="dashboard-login-error" role="alert"></p>

      <button type="submit" id="btn-submit-login" class="login-btn-primary">
        <span>${tr('Masuk')}</span>
      </button>

      <div class="dashboard-login-footer">
        <span class="login-footer-copy">© 2026 PT Aptana Citra Solusindo · Advertising</span>
      </div>
    </form>
  `;

  return new Promise(resolve => {
    const form = app.querySelector('#dashboard-login-form');
    const inputUsername = form.querySelector('#dashboard-username');
    const inputPassword = form.querySelector('#dashboard-password');
    const submitBtn = form.querySelector('#btn-submit-login');
    const errorEl = form.querySelector('[role=alert]');
    const rememberCheckbox = form.querySelector('#login-remember');
    const languageBtn = app.querySelector('#login-language-toggle');
    const themeBtn = app.querySelector('#login-theme-toggle');

    // Language toggle
    const updateLanguageTexts = () => {
      languageBtn.textContent = getLanguage() === 'id' ? 'English' : 'Bahasa Indonesia';
      languageBtn.setAttribute('aria-label', tr('Beralih bahasa'));
      form.querySelector('#login-heading').textContent = tr('Masuk ke dashboard');
      form.querySelector('#login-subheading').textContent = tr('Masukkan ID Pengguna dan kata sandi akses.');
      form.querySelector('label[for="dashboard-username"]').textContent = tr('ID Pengguna');
      form.querySelector('label[for="dashboard-password"]').textContent = tr('Kata sandi');
      submitBtn.querySelector('span').textContent = tr(submitBtn.disabled ? 'Memeriksa...' : 'Masuk');
      if (errorEl.textContent) errorEl.textContent = tr(errorEl.textContent);
    };

    languageBtn.addEventListener('click', () => {
      setLanguage(getLanguage() === 'id' ? 'en' : 'id');
      updateLanguageTexts();
    });

    // Theme toggle
    themeBtn.addEventListener('click', () => {
      const newTheme = toggleTheme();
      const lightIcon = themeBtn.querySelector('.theme-icon-light');
      const darkIcon = themeBtn.querySelector('.theme-icon-dark');
      if (lightIcon && darkIcon) {
        lightIcon.style.display = newTheme === THEMES.DARK ? 'none' : 'inline-block';
        darkIcon.style.display = newTheme === THEMES.DARK ? 'inline-block' : 'none';
      }
    });

    // Toggle password visibility
    const togglePassBtn = form.querySelector('#toggle-password-visibility');
    togglePassBtn?.addEventListener('click', () => {
      const isPassword = inputPassword.type === 'password';
      inputPassword.type = isPassword ? 'text' : 'password';
      togglePassBtn.innerHTML = isPassword ? icon('eyeOff') : icon('eye');
      togglePassBtn.title = isPassword ? tr('Sembunyikan kata sandi') : tr('Tampilkan kata sandi');
    });

    // Form submit listener
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submitBtn.disabled) return;

      const username = inputUsername.value.trim();
      const password = inputPassword.value;

      if (!password) {
        errorEl.textContent = tr('Kata sandi diperlukan.');
        return;
      }

      errorEl.textContent = '';
      submitBtn.disabled = true;
      submitBtn.querySelector('span').textContent = tr('Memeriksa...');

      try {
        const response = await fetch('/api/session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });

        const body = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(body.message || tr('ID Pengguna atau Kata sandi tidak sesuai.'));
        }

        const user = body.user || {
          username: username || 'admin',
          name: username || 'admin',
        };
        setCurrentUser(user, rememberCheckbox?.checked ?? false);

        inputPassword.value = '';
        resolve();
      } catch (err) {
        errorEl.textContent = tr(err.message || 'Login gagal. Silakan coba lagi.');
        submitBtn.disabled = false;
        submitBtn.querySelector('span').textContent = tr('Masuk');
      }
    });

    updateLanguageTexts();
    if (inputUsername.value) inputPassword.focus();
    else inputUsername.focus();
  });
}

/**
 * Logout handler: terminates server session and clears client credentials
 */
export async function logoutDashboard() {
  clearCurrentUser();
  try {
    await fetch('/api/session', { method: 'DELETE', credentials: 'same-origin' });
  } catch (e) {
    console.warn('[Auth] Gagal logout remote:', e);
  }
  window.location.reload();
}
