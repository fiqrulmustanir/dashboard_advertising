import { icon } from '../utils/icons.js';
import { getCurrentUser } from '../services/authService.js';

const ADMIN_PROMPTS = [
  'Ringkasan revenue bulan ini',
  'Top 5 brand berdasarkan usage',
  'Daftar outstanding terbesar',
  'Cek saldo deposit terbaru',
];

const PERFORMAX_PROMPTS = [
  'Perbandingan campaign Performax terbaru',
  'Ringkasan performa harian Kuponku',
];

const state = {
  isOpen: false,
  isTyping: false,
  messages: [],
  mounted: false,
  getContext: () => ({}),
};

let panelEl = null;
let messagesEl = null;
let inputEl = null;
let sendBtnEl = null;
let typingTimer = null;

function formatTime(date = new Date()) {
  return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(date);
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getPrompts() {
  return getCurrentUser()?.role === 'performax_viewer' ? PERFORMAX_PROMPTS : ADMIN_PROMPTS;
}

function syncSidebarButton() {
  const btn = document.getElementById('sidebar-ask-ai-btn');
  if (!btn) return;
  btn.classList.toggle('active', state.isOpen);
  btn.setAttribute('aria-expanded', String(state.isOpen));
}

function updateSendButton() {
  if (!sendBtnEl || !inputEl) return;
  sendBtnEl.disabled = state.isTyping || !inputEl.value.trim();
}

function autoResizeInput() {
  if (!inputEl) return;
  inputEl.style.height = 'auto';
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 120)}px`;
}

function scrollToBottom() {
  if (!messagesEl) return;
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderMessages() {
  if (!messagesEl) return;

  if (!state.messages.length && !state.isTyping) {
    const prompts = getPrompts();
    const isLimited = getCurrentUser()?.role === 'performax_viewer';
    const scopeLabel = isLimited ? 'Data Kuponku Performax' : 'Revenue, Usage, Outstanding, Deposit & Kuponku';

    messagesEl.innerHTML = `
      <div class="ask-ai-welcome">
        <div class="ask-ai-welcome-icon">${icon('sparkles')}</div>
        <h4>Tanya data dashboard</h4>
        <p>Tanyakan insight dari sumber data aktif (${escapeHtml(scopeLabel)}).</p>
        <div class="ask-ai-chips">
          ${prompts.map(prompt => `
            <button type="button" class="ask-ai-chip" data-prompt="${escapeHtml(prompt)}">
              ${escapeHtml(prompt)}
            </button>
          `).join('')}
        </div>
      </div>
    `;

    messagesEl.querySelectorAll('.ask-ai-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const prompt = chip.getAttribute('data-prompt') || '';
        if (prompt) handleSend(prompt);
      });
    });
    return;
  }

  const bubbles = state.messages.map(msg => `
    <div class="ask-ai-msg ask-ai-msg--${msg.role}">
      ${msg.role === 'assistant' ? `<div class="ask-ai-avatar">${icon('sparkles')}</div>` : ''}
      <div class="ask-ai-bubble-wrap">
        <div class="ask-ai-bubble">${escapeHtml(msg.text).replace(/\n/g, '<br>')}</div>
        <span class="ask-ai-time">${escapeHtml(msg.time)}${msg.meta ? ` · ${escapeHtml(msg.meta)}` : ''}</span>
      </div>
    </div>
  `).join('');

  const typingHtml = state.isTyping ? `
    <div class="ask-ai-msg ask-ai-msg--assistant">
      <div class="ask-ai-avatar">${icon('sparkles')}</div>
      <div class="ask-ai-bubble-wrap">
        <div class="ask-ai-bubble ask-ai-typing" aria-label="Sedang memproses">
          <span></span><span></span><span></span>
        </div>
      </div>
    </div>
  ` : '';

  messagesEl.innerHTML = bubbles + typingHtml;
  scrollToBottom();
}

async function handleSend(rawText) {
  const text = String(rawText ?? inputEl?.value ?? '').trim();
  if (!text || state.isTyping) return;

  const history = state.messages
    .slice(-6)
    .map(m => ({ role: m.role, text: String(m.text || '').slice(0, 300) }));

  state.messages.push({ role: 'user', text, time: formatTime() });
  if (inputEl) {
    inputEl.value = '';
    autoResizeInput();
  }
  state.isTyping = true;
  updateSendButton();
  renderMessages();

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history }),
      signal: AbortSignal.timeout(25000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.ok) {
      throw new Error(body.message || `Gagal memproses pertanyaan (HTTP ${response.status}).`);
    }
    const engineLabel = body.engine ? String(body.engine) : '';
    const sourceLabel = body.source ? String(body.source) : '';
    const meta = [sourceLabel, engineLabel].filter(Boolean).join(' · ');
    state.messages.push({ role: 'assistant', text: body.answer || 'Tidak ada jawaban.', time: formatTime(), meta });
  } catch (error) {
    state.messages.push({
      role: 'assistant',
      text: error.message || 'Gagal terhubung ke layanan Ask AI.',
      time: formatTime(),
      meta: 'Error',
    });
  } finally {
    state.isTyping = false;
    updateSendButton();
    renderMessages();
  }
}

function clearChat() {
  if (typingTimer) {
    clearTimeout(typingTimer);
    typingTimer = null;
  }
  state.isTyping = false;
  state.messages = [];
  updateSendButton();
  renderMessages();
  inputEl?.focus();
}

function setOpen(open) {
  if (!panelEl) return;
  state.isOpen = Boolean(open);
  panelEl.classList.toggle('is-open', state.isOpen);
  panelEl.setAttribute('aria-hidden', String(!state.isOpen));
  syncSidebarButton();
  if (state.isOpen) {
    renderMessages();
    setTimeout(() => inputEl?.focus(), 60);
  }
}

export function toggleAskAiWindow(forceState) {
  ensureMounted();
  const next = typeof forceState === 'boolean' ? forceState : !state.isOpen;
  setOpen(next);
}

export function initAskAiWidget({ getContext } = {}) {
  if (typeof getContext === 'function') state.getContext = getContext;
  ensureMounted();
  syncSidebarButton();
}

function ensureMounted() {
  if (state.mounted && panelEl && document.body.contains(panelEl)) return;

  panelEl = document.createElement('section');
  panelEl.className = 'ask-ai-window';
  panelEl.id = 'ask-ai-window';
  panelEl.setAttribute('role', 'dialog');
  panelEl.setAttribute('aria-label', 'Ask AI Assistant');
  panelEl.setAttribute('aria-hidden', 'true');

  panelEl.innerHTML = `
    <header class="ask-ai-header">
      <div class="ask-ai-header-info">
        <div class="ask-ai-header-icon">${icon('sparkles')}</div>
        <div>
          <div class="ask-ai-title-row">
            <h3>Ask AI</h3>
            <span class="ask-ai-status-dot" title="UI Preview"></span>
          </div>
          <p class="ask-ai-subtitle">Asisten data dashboard Aptana</p>
        </div>
      </div>
      <div class="ask-ai-header-actions">
        <button type="button" class="ask-ai-icon-btn" id="ask-ai-clear" title="Chat baru" aria-label="Chat baru">
          ${icon('trash')}
        </button>
        <button type="button" class="ask-ai-icon-btn" id="ask-ai-minimize" title="Tutup" aria-label="Tutup">
          ${icon('close')}
        </button>
      </div>
    </header>

    <div class="ask-ai-messages" id="ask-ai-messages"></div>

    <footer class="ask-ai-footer">
      <div class="ask-ai-input-wrap">
        <textarea
          id="ask-ai-input"
          class="ask-ai-input"
          rows="1"
          placeholder="Tanyakan sesuatu tentang data…"
          aria-label="Pertanyaan untuk Ask AI"
        ></textarea>
        <button type="button" class="ask-ai-send-btn" id="ask-ai-send" title="Kirim" aria-label="Kirim" disabled>
          ${icon('send')}
        </button>
      </div>
      <div class="ask-ai-footnote">Hybrid Intent-Only · Data dihitung lokal di server</div>
    </footer>
  `;

  document.body.appendChild(panelEl);

  messagesEl = panelEl.querySelector('#ask-ai-messages');
  inputEl = panelEl.querySelector('#ask-ai-input');
  sendBtnEl = panelEl.querySelector('#ask-ai-send');

  panelEl.querySelector('#ask-ai-clear')?.addEventListener('click', clearChat);
  panelEl.querySelector('#ask-ai-minimize')?.addEventListener('click', () => setOpen(false));
  sendBtnEl?.addEventListener('click', () => handleSend());

  inputEl?.addEventListener('input', () => {
    autoResizeInput();
    updateSendButton();
  });

  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  if (!state.mounted) {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.isOpen) setOpen(false);
    });
  }

  state.mounted = true;
  renderMessages();
}
