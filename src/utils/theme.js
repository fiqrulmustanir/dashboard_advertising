const STORAGE_KEY = 'aptana_dashboard_theme';
export const THEMES = {
  LIGHT: 'light',
  DARK: 'dark',
};

export function getCurrentTheme() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === THEMES.LIGHT || saved === THEMES.DARK) {
    return saved;
  }
  return THEMES.LIGHT;
}

export function setTheme(theme) {
  const nextTheme = theme === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
  document.documentElement.setAttribute('data-theme', nextTheme);
  localStorage.setItem(STORAGE_KEY, nextTheme);

  window.dispatchEvent(
    new CustomEvent('aptana-theme-change', {
      detail: { theme: nextTheme },
    }),
  );
}

export function toggleTheme() {
  const next = getCurrentTheme() === THEMES.LIGHT ? THEMES.DARK : THEMES.LIGHT;
  setTheme(next);
  return next;
}

export function initTheme() {
  setTheme(getCurrentTheme());
}
