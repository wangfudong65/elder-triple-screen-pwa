'use strict';

// 仓位与思路记录：登录用户共享，支持新增/编辑/删除，管理员可管理全部记录
(() => {
  const $ = (id) => document.getElementById(id);
  const ACTIONS = ['', '观察', '买入', '加仓', '持有', '减仓', '卖出'];

  const state = {
    open: false,
    entries: [],
    filter: 'all',
    formOpen: false,
    editingId: null,
    loading: false,
    busy: false,
    message: '',
    error: '',
  };

  const e = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const auth = () => window.__ttsAuth || { getToken: () => '', getUser: () => null, openAccount: () => {} };

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function msgHtml() {
    return (
      (state.error ? `<div class="account-msg error">${e(state.error)}</div>` : '') +
      (state.message ? `<div class="account-msg ok">${e(state.message)}</div>` : '')
    );
  }

  function formHtml() {
    const entry = state.editingId ? state.entries.find((x) => x.id === state.editingId) : null;
    const v = entry || {};
    const type = v.type || 'idea';
    const actionOptions = ACTIONS.map((a) => `<option value="${e(a)}" ${a === (v.action || '') ? 'selected' : ''}>${e(a || '不选')}</option>`).join('');
    return (
      `<form id="journalForm" class="journal-form">` +
      `<div class="journal-form-head"><h3>${entry ? '编辑记录' : '新增记录'}</h3>` +
      `<button type="button" id="journalCancelEdit" class="btn-ghost">取消</button></div>` +
      `<div class="journal-form-grid">` +
      `<label>类型<select id="jfType"><option value="position" ${type === 'position' ? 'selected' : ''}>仓位记录</option><option value="idea" ${type === 'idea' ? 'selected' : ''}>思路记录</option></select></label>` +
      `<label>日期<input id="jfDate" type="date" value="${e(v.date || todayStr())}" required /></label>` +
      `<label>标的代码<input id="jfSymbol" type="text" maxlength="20" value="${e(v.symbol || '')}" placeholder="如 600519 / 510300 / 110081" /></label>` +
      `<label>标的名称<input id="jfName" type="text" maxlength="40" value="${e(v.name || '')}" placeholder="如 贵州茅台" /></label>` +
      `<label>操作<select id="jfAction">${actionOptions}</select></label>` +
      `<label>仓位比例（%）<input id="jfPositionPct" type="number" min="0" max="100" step="0.01" value="${v.positionPct != null ? e(v.positionPct) : ''}" placeholder="0-100" /></label>` +
      `<label>价格<input id="jfPrice" type="number" min="0" step="0.001" value="${v.price != null ? e(v.price) : ''}" placeholder="成交价/成本价" /></label>` +
      `<label>可见范围<select id="jfVisibility"><option value="shared" ${(v.visibility || 'shared') === 'shared' ? 'selected' : ''}>共享（所有登录用户可见）</option><option value="private" ${v.visibility === 'private' ? 'selected' : ''}>仅自己可见</option></select></label>` +
      `</div>` +
      `<label class="journal-full">标题<input id="jfTitle" type="text" maxlength="100" value="${e(v.title || '')}" placeholder="一句话概括这次操作或想法" /></label>` +
      `<label class="journal-full">思路 / 备注<textarea id="jfContent" rows="4" maxlength="5000" placeholder="为什么买/卖/持有？关键逻辑、止损位、后续计划…">${e(v.content || '')}</textarea></label>` +
      `<div class="journal-form-actions"><button class="btn-primary" type="submit" ${state.busy ? 'disabled' : ''}>${entry ? '保存修改' : '保存记录'}</button></div>` +
      `</form>`
    );
  }

  function cardHtml(entry) {
    const typeLabel = entry.type === 'position' ? '仓位' : '思路';
    const visLabel = entry.visibility === 'private' ? '仅自己可见' : '共享';
    const meta = [];
    if (entry.symbol || entry.name) meta.push(`<span class="journal-symbol">${e(entry.symbol || '')} ${e(entry.name || '')}</span>`);
    if (entry.action) meta.push(`<span class="journal-action action-${e(entry.action)}">${e(entry.action)}</span>`);
    if (entry.positionPct != null) meta.push(`<span>仓位 ${Number(entry.positionPct).toFixed(2)}%</span>`);
    if (entry.price != null) meta.push(`<span>价格 ${Number(entry.price)}</span>`);
    const canEdit = !!entry.canEdit;
    return (
      `<article class="journal-card" data-id="${e(entry.id)}">` +
      `<div class="journal-card-top">` +
      `<div class="journal-badges"><span class="journal-badge type-${e(entry.type)}">${typeLabel}</span>` +
      `<span class="journal-badge vis-${e(entry.visibility)}">${visLabel}</span><span class="journal-date">${e(entry.date || '')}</span></div>` +
      `<div class="journal-owner">${e(entry.username || '')}</div>` +
      `</div>` +
      (entry.title ? `<h4 class="journal-title">${e(entry.title)}</h4>` : '') +
      (meta.length ? `<div class="journal-meta">${meta.join('')}</div>` : '') +
      (entry.content ? `<div class="journal-content">${e(entry.content)}</div>` : '') +
      `<div class="journal-card-foot">` +
      `<span class="journal-time">更新于 ${e((entry.updatedAt || entry.createdAt || '').slice(0, 16).replace('T', ' '))}</span>` +
      (canEdit
        ? `<span class="journal-actions"><button class="btn-ghost journal-edit" type="button">编辑</button><button class="btn-ghost danger journal-delete" type="button">删除</button></span>`
        : '') +
      `</div>` +
      `</article>`
    );
  }

  function render() {
    const body = $('journalBody');
    if (!body) return;
    const user = auth().getUser();
    if (!user) {
      body.innerHTML =
        `<div class="journal-empty"><p>请先登录后查看仓位与思路记录。</p>` +
        `<button id="journalLoginBtn" class="btn-primary" type="button">去登录</button></div>`;
      $('journalLoginBtn') && ($('journalLoginBtn').onclick = () => {
        closeModal();
        auth().openAccount();
      });
      return;
    }
    const isAdmin = user.role === 'admin';
    const filtered = state.entries.filter((x) => state.filter === 'all' || x.type === state.filter);
    const list = filtered.length
      ? filtered.map(cardHtml).join('')
      : `<div class="journal-empty"><p>${state.loading ? '加载中…' : isAdmin ? '还没有记录，点击「新建记录」开始记录仓位与思路。' : '管理员还没有共享记录。'}</p></div>`;
    body.innerHTML =
      msgHtml() +
      (isAdmin ? '' : `<div class="account-hint">当前为普通用户（只读），只能查看管理员共享的仓位与思路记录。</div>`) +
      `<div class="journal-toolbar">` +
      `<div class="journal-filters">` +
      `<button type="button" class="journal-filter ${state.filter === 'all' ? 'active' : ''}" data-jfilter="all">全部</button>` +
      `<button type="button" class="journal-filter ${state.filter === 'position' ? 'active' : ''}" data-jfilter="position">仓位</button>` +
      `<button type="button" class="journal-filter ${state.filter === 'idea' ? 'active' : ''}" data-jfilter="idea">思路</button>` +
      `</div>` +
      (isAdmin ? `<button id="journalNewBtn" class="btn-primary" type="button">${state.formOpen ? '收起表单' : '新建记录'}</button>` : '') +
      `</div>` +
      (isAdmin && state.formOpen ? formHtml() : '') +
      `<div class="journal-list">${list}</div>`;
    bindBody();
  }

  function bindBody() {
    const body = $('journalBody');
    if (!body) return;

    body.querySelectorAll('[data-jfilter]').forEach((btn) => {
      btn.onclick = () => {
        state.filter = btn.dataset.jfilter || 'all';
        render();
      };
    });

    const newBtn = $('journalNewBtn');
    if (newBtn) {
      newBtn.onclick = () => {
        state.formOpen = !state.formOpen;
        if (!state.formOpen) state.editingId = null;
        state.error = '';
        state.message = '';
        render();
      };
    }

    const cancelBtn = $('journalCancelEdit');
    if (cancelBtn) {
      cancelBtn.onclick = () => {
        state.formOpen = false;
        state.editingId = null;
        render();
      };
    }

    const form = $('journalForm');
    if (form) {
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        if (state.busy) return;
        state.busy = true;
        state.error = '';
        state.message = '';
        const payload = {
          type: $('jfType').value,
          date: $('jfDate').value,
          symbol: $('jfSymbol').value.trim(),
          name: $('jfName').value.trim(),
          action: $('jfAction').value,
          positionPct: $('jfPositionPct').value === '' ? null : Number($('jfPositionPct').value),
          price: $('jfPrice').value === '' ? null : Number($('jfPrice').value),
          visibility: $('jfVisibility').value,
          title: $('jfTitle').value.trim(),
          content: $('jfContent').value.trim(),
        };
        const token = auth().getToken();
        const res = state.editingId
          ? await window.api.accountCall(`/api/journal/${encodeURIComponent(state.editingId)}`, 'PATCH', payload, token)
          : await window.api.accountCall('/api/journal', 'POST', payload, token);
        state.busy = false;
        if (!res.ok) {
          state.error = res.error || '保存失败';
        } else {
          state.message = state.editingId ? '记录已更新' : '记录已保存';
          state.formOpen = false;
          state.editingId = null;
          await load(false);
        }
        render();
      };
    }

    body.querySelectorAll('.journal-edit').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.closest('.journal-card')?.dataset.id;
        if (!id) return;
        state.editingId = id;
        state.formOpen = true;
        state.error = '';
        state.message = '';
        render();
        $('journalForm')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    });

    body.querySelectorAll('.journal-delete').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.closest('.journal-card')?.dataset.id;
        if (!id) return;
        if (!window.confirm('确定删除这条记录吗？')) return;
        const res = await window.api.accountCall(`/api/journal/${encodeURIComponent(id)}`, 'DELETE', null, auth().getToken());
        if (!res.ok) {
          state.error = res.error || '删除失败';
        } else {
          state.message = '记录已删除';
          await load(false);
        }
        render();
      };
    });
  }

  async function load(showLoading = true) {
    const user = auth().getUser();
    if (!user) {
      render();
      return;
    }
    if (showLoading) state.loading = true;
    state.error = '';
    const res = await window.api.accountCall('/api/journal', 'GET', null, auth().getToken());
    state.loading = false;
    if (!res.ok) {
      state.error = res.error || '加载记录失败';
    } else {
      state.entries = res.data.entries || [];
    }
    render();
  }

  function openModal() {
    const modal = $('journalModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    state.open = true;
    state.error = '';
    state.message = '';
    render();
    if (auth().getUser()) load();
  }

  function closeModal() {
    const modal = $('journalModal');
    if (!modal) return;
    modal.classList.add('hidden');
    state.open = false;
    if ($('accountModal')?.classList.contains('hidden') && $('bottomModal')?.classList.contains('hidden') && $('cbModal')?.classList.contains('hidden')) {
      document.body.classList.remove('cb-open');
    }
  }

  function init() {
    $('journalOpenBtn')?.addEventListener('click', openModal);
    $('journalCloseBtn')?.addEventListener('click', closeModal);
    $('journalRefreshBtn')?.addEventListener('click', () => load());
    $('journalModal')?.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-journal-close]')) closeModal();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && state.open) closeModal();
    });
    window.addEventListener('authchange', () => {
      state.entries = [];
      state.formOpen = false;
      state.editingId = null;
      state.message = '';
      state.error = '';
      if (!state.open) return;
      if (auth().getUser()) load();
      else render();
    });
    window.addEventListener('openjournal', openModal);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
