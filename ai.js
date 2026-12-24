'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const SETTINGS_KEY = 'tts-ai-settings-v1';
  const QUICK_PROMPTS = [
    '分析当前股票',
    '当前三重过滤网是什么状态？',
    '筛选国资背景的低双低转债',
    '查当前股票最新消息',
  ];

  const state = {
    open: false,
    busy: false,
    messages: [],
    settings: { apiKey: '', model: 'deepseek-chat', webSearch: true },
  };

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        state.settings = {
          apiKey: String(raw.apiKey || ''),
          model: raw.model === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat',
          webSearch: raw.webSearch !== false,
        };
      }
    } catch {
      /* ignore */
    }
  }

  function saveSettingsToStorage() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch {
      /* ignore */
    }
  }

  function fillSettingsForm() {
    const key = $('aiApiKey');
    const model = $('aiModel');
    const web = $('aiWebSearch');
    if (key) key.value = state.settings.apiKey;
    if (model) model.value = state.settings.model;
    if (web) web.checked = state.settings.webSearch;
  }

  function readSettingsForm() {
    state.settings = {
      apiKey: String($('aiApiKey')?.value || '').trim(),
      model: $('aiModel')?.value === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat',
      webSearch: $('aiWebSearch') ? $('aiWebSearch').checked : true,
    };
    saveSettingsToStorage();
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function formatMessage(text) {
    let html = escapeHtml(text);
    // 代码块
    html = html.replace(/```([\s\S]*?)```/g, (_m, code) => `<pre class="ai-code">${code.trim()}</pre>`);
    // 行内代码
    html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    // 粗体
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    // 链接
    html = html.replace(/https?:\/\/[^\s<>"）)]+/g, (url) => {
      const clean = url.replace(/[.,;，。；]+$/, '');
      const tail = url.slice(clean.length);
      return `<a href="#" class="ai-link" data-url="${clean}" rel="noopener">${clean}</a>${tail}`;
    });
    return html.replace(/\n/g, '<br />');
  }

  function welcomeHtml() {
    return (
      `<div class="ai-msg assistant">` +
      `<div class="ai-bubble">我是内置 AI 助手，可以读取当前股票、三重过滤网信号和双低可转债列表，也可以联网搜索最新信息。` +
      `有什么想了解的，直接问我，或点下面的快捷问题。</div>` +
      `<div class="ai-quick">${QUICK_PROMPTS.map((q) => `<button type="button" class="ai-quick-chip" data-prompt="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}</div>` +
      `</div>`
    );
  }

  function renderMessages() {
    const box = $('aiMessages');
    if (!box) return;
    if (!state.messages.length) {
      box.innerHTML = welcomeHtml();
      return;
    }
    const parts = state.messages.map((m) => {
      if (m.role === 'error') {
        return `<div class="ai-msg assistant"><div class="ai-bubble ai-error">${formatMessage(m.content)}</div></div>`;
      }
      if (m.role === 'user') {
        return `<div class="ai-msg user"><div class="ai-bubble">${formatMessage(m.content)}</div></div>`;
      }
      const tools =
        m.tools && m.tools.length
          ? `<div class="ai-tools">${m.tools.map((t) => `<span class="ai-tool-tag">${escapeHtml(t)}</span>`).join('')}</div>`
          : '';
      return `<div class="ai-msg assistant"><div class="ai-bubble">${formatMessage(m.content)}</div>${tools}</div>`;
    });
    box.innerHTML = parts.join('');
    box.scrollTop = box.scrollHeight;
  }

  function setStatus(text) {
    const el = $('aiStatus');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = `<span class="ai-spinner" aria-hidden="true"></span><span>${escapeHtml(text)}</span>`;
  }

  function updateContextBadge() {
    const badge = $('aiContextBadge');
    if (!badge) return;
    const app = typeof window.__ttsAppContext === 'function' ? window.__ttsAppContext() : null;
    const cb = typeof window.__ttsCbContext === 'function' ? window.__ttsCbContext() : null;
    const bits = [];
    if (app && app.stock) bits.push(`${app.stock.name || app.stock.code} ${app.stock.code || ''}`.trim());
    if (cb && cb.loaded) bits.push(`可转债 ${cb.loaded} 只`);
    badge.textContent = bits.length ? bits.join(' · ') : '未打开股票';
  }

  function collectContext() {
    const app = typeof window.__ttsAppContext === 'function' ? window.__ttsAppContext() : null;
    const cb = typeof window.__ttsCbContext === 'function' ? window.__ttsCbContext() : null;
    return {
      page: '三重过滤网',
      time: new Date().toISOString(),
      ...(app || {}),
      cb: cb || null,
    };
  }

  function setBusy(busy) {
    state.busy = busy;
    const sendBtn = $('aiSendBtn');
    const input = $('aiInput');
    if (sendBtn) {
      sendBtn.disabled = busy;
      sendBtn.textContent = busy ? '思考中…' : '发送';
    }
    if (input) input.disabled = busy;
  }

  async function sendMessage(text) {
    const content = String(text || '').trim();
    if (!content || state.busy) return;
    if (!state.settings.apiKey) {
      const settings = $('aiSettings');
      if (settings) settings.classList.remove('hidden');
      state.messages.push({ role: 'error', content: '请先在“设置”中填写 DeepSeek API Key 并保存。' });
      renderMessages();
      $('aiApiKey')?.focus();
      return;
    }
    const input = $('aiInput');
    if (input) input.value = '';
    state.messages.push({ role: 'user', content });
    renderMessages();
    setBusy(true);
    setStatus('正在思考…');

    const history = state.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      if (!window.api || typeof window.api.aiChat !== 'function') {
        throw new Error('当前环境未提供 AI 接口');
      }
      const res = await window.api.aiChat(
        {
          apiKey: state.settings.apiKey,
          model: state.settings.model,
          webSearch: state.settings.webSearch,
          messages: history,
          context: collectContext(),
        },
        (s) => {
          if (s && s.message) setStatus(s.message);
        }
      );
      if (!res || !res.ok) throw new Error((res && res.error) || 'AI 请求失败');
      const data = res.data || {};
      const toolNames = (data.toolCalls || []).map((t) => t.name).filter(Boolean);
      state.messages.push({ role: 'assistant', content: data.content || '（无回复内容）', tools: toolNames });
    } catch (e) {
      state.messages.push({ role: 'error', content: (e && e.message) || 'AI 请求失败，请稍后重试。' });
    } finally {
      setBusy(false);
      setStatus('');
      renderMessages();
      updateContextBadge();
      $('aiInput')?.focus();
    }
  }

  function openPanel() {
    const panel = $('aiPanel');
    if (!panel) return;
    state.open = true;
    panel.classList.remove('hidden');
    $('aiBackdrop')?.classList.remove('hidden');
    updateContextBadge();
    renderMessages();
    if (!state.settings.apiKey) {
      const settings = $('aiSettings');
      if (settings) settings.classList.remove('hidden');
    }
    setTimeout(() => $('aiInput')?.focus(), 50);
  }

  function closePanel() {
    state.open = false;
    $('aiPanel')?.classList.add('hidden');
    $('aiBackdrop')?.classList.add('hidden');
  }

  function bindEvents() {
    $('aiOpenBtn')?.addEventListener('click', () => {
      if (state.open) closePanel();
      else openPanel();
    });
    $('aiCloseBtn')?.addEventListener('click', closePanel);
    $('aiBackdrop')?.addEventListener('click', closePanel);
    $('aiSettingsBtn')?.addEventListener('click', () => {
      const box = $('aiSettings');
      if (!box) return;
      const hidden = box.classList.toggle('hidden');
      if (!hidden) fillSettingsForm();
    });
    $('aiSaveSettings')?.addEventListener('click', () => {
      readSettingsForm();
      $('aiSettings')?.classList.add('hidden');
      setStatus('设置已保存');
      setTimeout(() => {
        if (!state.busy) setStatus('');
      }, 1500);
    });
    $('aiClearBtn')?.addEventListener('click', () => {
      if (state.busy) return;
      state.messages = [];
      setStatus('');
      renderMessages();
    });
    $('aiSendBtn')?.addEventListener('click', () => {
      sendMessage($('aiInput')?.value || '');
    });
    $('aiInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage(e.target.value || '');
      }
    });
    $('aiMessages')?.addEventListener('click', (e) => {
      const chip = e.target.closest('.ai-quick-chip');
      if (chip) {
        sendMessage(chip.dataset.prompt || '');
        return;
      }
      const link = e.target.closest('.ai-link');
      if (link) {
        e.preventDefault();
        const url = link.dataset.url || '';
        if (!/^https?:\/\//i.test(url)) return;
        if (window.api && typeof window.api.openExternal === 'function') {
          window.api.openExternal(url).catch(() => {});
        } else {
          window.open(url, '_blank', 'noopener');
        }
      }
    });
    window.addEventListener('stockchange', updateContextBadge);
    window.addEventListener('cbchange', updateContextBadge);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.open) closePanel();
    });
  }

  function init() {
    if (!$('aiPanel')) return;
    loadSettings();
    fillSettingsForm();
    bindEvents();
    renderMessages();
    updateContextBadge();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
