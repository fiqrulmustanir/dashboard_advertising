/**
 * Aptana Advertising — Authentication & Session Service
 * Manages user session persistence.
 * Server-verified profiles control navigation; APIs enforce access independently.
 */

const SESSION_KEY = 'aptana_user_session';

/**
 * Retrieve the currently logged in user profile
 */
export function getCurrentUser() {
  try {
    const hasSession = typeof sessionStorage !== 'undefined';
    const hasLocal = typeof localStorage !== 'undefined';
    const raw = (hasSession && sessionStorage.getItem(SESSION_KEY)) || (hasLocal && localStorage.getItem(SESSION_KEY));
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn('[Auth] Gagal membaca user session:', e);
  }
  return null;
}

/**
 * Store the active user profile
 */
export function setCurrentUser(user, remember = false) {
  try {
    const payload = JSON.stringify(user);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SESSION_KEY, payload);
    if (typeof localStorage !== 'undefined') {
      if (remember) localStorage.setItem(SESSION_KEY, payload);
      else localStorage.removeItem(SESSION_KEY);
    }
  } catch (e) {
    console.warn('[Auth] Gagal menyimpan user session:', e);
  }
}

/**
 * Clear user session
 */
export function clearCurrentUser() {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_KEY);
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SESSION_KEY);
  } catch (e) {
    console.warn('[Auth] Gagal menghapus user session:', e);
  }
}

/**
 * Filter navigation using the profile returned by the session API.
 */
export function canAccessPage(page) {
  return getCurrentUser()?.role !== 'performax_viewer' || page === 'promax';
}
