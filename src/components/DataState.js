import { tr } from '../utils/i18n.js';
export function createDataState({ status, message, page, retry }) {
  const section = document.createElement('section');
  section.className = 'data-state';
  section.setAttribute('aria-busy', String(status === 'loading'));
  const heading = document.createElement('h1');
  heading.textContent = page;
  const panel = document.createElement('div');
  panel.className = 'data-state-panel';
  const title = document.createElement('h2');
  title.textContent = status === 'loading' ? tr("Sedang menyiapkan data") : status === 'error' ? tr("Data belum dapat dimuat") : tr("Belum ada data");
  const detail = document.createElement('p');
  detail.id = 'data-state-message';
  detail.setAttribute('role', status === 'error' ? 'alert' : 'status');
  detail.setAttribute('aria-live', 'polite');
  detail.textContent = tr(message);
  panel.append(title, detail);
  if (status === 'loading') {
    const skeleton = document.createElement('div');
    skeleton.className = 'data-state-skeleton';
    skeleton.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) skeleton.appendChild(document.createElement('div'));
    panel.appendChild(skeleton);
  } else {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'data-state-retry';
    button.textContent = tr("Muat ulang data");
    button.addEventListener('click', retry);
    panel.appendChild(button);
  }
  section.append(heading, panel);
  return section;
}
