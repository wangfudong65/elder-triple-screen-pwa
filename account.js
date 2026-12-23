'use strict';

// 账户登录/注册 + 管理员用户管理
(() => {
  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'tts-auth-token-v1';
  const URL_KEY = 'tts-backend-url-v1';

  const state = {
    open: false,
    token: '',
    user: null,
    mode: 'login',
    desktop: false,
    backendUrl: '',
    users: [],
    message: '',
    error: '',
    busy: false,
  };

  const e = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  function loadToken() {
    try {
      state.token = localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      state.token = '';
    }
  }

  function saveToken(token) {
    state.token = token || '';
    try {
      if (state.token) localStorage.setItem(TOKEN_KEY, state.token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  }

  function setBackendUrl(url) {
    state.backendUrl = String(url || '').trim().replace(/\/$/, '');
    if (state.desktop) return;
    try {
      if (state.backendUrl) localStorage.setItem(URL_KEY, state.backendUrl);
      else localStorage.removeItem(URL_KEY);
    } catch {
      /* ignore */
    }
  }

  async function call(path, method = 'GET', body = null) {
    return window.api.accountCall(path, method, body, state.token);
  }

  function emitAuthChange() {
    window.dispatchEvent(new CustomEvent('authchange', { detail: { user: state.user } }));
  }

  function updateAccountBtn() {
    const btn = $('accountBtn');
    if (!btn) return;
    btn.textContent = state.user ? state.user.username : '登录';
    btn.classList.toggle('logged-in', !!state.user);
    btn.title = state.user ? `${state.user.username}（${state.user.role === 'admin' ? '管理员' : '用户'}）` : '登录 / 注册';
  }

  async function refreshMe() {
    if (!state.token) {
      state.user = null;
      updateAccountBtn();
      return null;
    }
    const res = await call('/api/auth/me', 'GET');
    if (res.ok && res.data?.user) {
      state.user = res.data.user;
    } else {
      if (res.status === 401 || res.status === 403 || res.code === 'UNAUTHORIZED' || res.code === 'ACCOUNT_EXPIRED') {
        saveToken('');
        state.user = null;
        state.error = res.code === 'ACCOUNT_EXPIRED' ? '账号已过期，请联系管理员续期' : '';
      }
    }
    updateAccountBtn();
    return state.user;
  }

  function messageHtml() {
    return (
      (state.error ? `<div class="account-msg error">${e(state.error)}</div>` : '') +
      (state.message ? `<div class="account-msg ok">${e(state.message)}</div>` : '')
    );
  }

  function backendSettingsHtml() {
    if (state.desktop) {
      return `<div class="account-backend">桌面端后端服务：<code>${e(state.backendUrl || '本地服务')}</code>（数据保存在本机，局域网/公网共享需单独部署 server）</div>`;
    }
    return (
      `<div class="account-backend-box">` +
      `<label>后端服务地址（PWA 需要能访问到运行中的 server）` +
      `<div class="account-inline"><input id="backendUrlInput" type="url" value="${e(state.backendUrl)}" placeholder="https://your-server.example.com" />` +
      `<button id="backendUrlSave" class="btn-ghost" type="button">保存地址</button></div></label>` +
      `<div class="account-hint">默认 http://127.0.0.1:8787（仅本机）。要让别人登录后看到共享记录，请把 server 部署到公网/局域网并填写其地址。</div>` +
      `</div>`
    );
  }

  function loginHtml() {
    return (
      `<div class="account-tabs">` +
      `<button type="button" class="account-tab ${state.mode === 'login' ? 'active' : ''}" data-auth-mode="login">登录</button>` +
      `<button type="button" class="account-tab ${state.mode === 'register' ? 'active' : ''}" data-auth-mode="register">注册</button>` +
      `</div>` +
      messageHtml() +
      `<form id="authForm" class="account-form">` +
      `<label>用户名<input id="authUsername" type="text" autocomplete="username" maxlength="20" placeholder="2-20 位字母/数字/中文" required /></label>` +
      `<label>密码<input id="authPassword" type="password" autocomplete="${state.mode === 'login' ? 'current-password' : 'new-password'}" maxlength="64" placeholder="至少 6 位" required /></label>` +
      (state.mode === 'register'
        ? `<label>确认密码<input id="authPassword2" type="password" autocomplete="new-password" maxlength="64" placeholder="再次输入密码" required /></label>` +
          `<div class="account-hint">注册后默认有效期 30 天，管理员可在用户管理中调整有效期或删除账号。</div>`
        : '') +
      `<button class="btn-primary account-submit" type="submit" ${state.busy ? 'disabled' : ''}>${state.mode === 'login' ? '登录' : '注册并登录'}</button>` +
      `</form>` +
      backendSettingsHtml()
    );
  }

  function profileHtml() {
    const u = state.user;
    const roleText = u.role === 'admin' ? '管理员（最高权限）' : '普通用户';
    const expiry = u.expiresAt ? `${u.expiresAt}${u.expired ? '（已过期）' : ''}` : '永久有效';
    return (
      `<div class="account-profile">` +
      `<div class="account-profile-main">` +
      `<div class="account-avatar">${e(u.username.slice(0, 1).toUpperCase())}</div>` +
      `<div><b>${e(u.username)}</b><span>${roleText} · 有效期：${e(expiry)}</span></div>` +
      `</div>` +
      `<button id="logoutBtn" class="btn-ghost" type="button">退出登录</button>` +
      `</div>` +
      messageHtml() +
      `<div class="account-grid">` +
      `<div class="account-card">` +
      `<h3>修改密码</h3>` +
      `<form id="changePwdForm" class="account-form compact">` +
      `<label>原密码<input id="oldPassword" type="password" autocomplete="current-password" required /></label>` +
      `<label>新密码<input id="newPassword" type="password" autocomplete="new-password" minlength="6" required /></label>` +
      `<button class="btn-ghost" type="submit">更新密码</button>` +
      `</form>` +
      `<div class="account-hint">首次使用默认管理员 admin / admin123456，请立即修改密码。</div>` +
      `</div>` +
      `<div class="account-card">` +
      `<h3>我的记录</h3>` +
      `<div class="account-hint">登录后可在顶栏「记录」中新增仓位和思路；共享记录其他登录用户可见，仅自己可见的记录只有本人和管理员可见。</div>` +
      `<button id="openJournalBtn" class="btn-primary" type="button">打开仓位与思路记录</button>` +
      `</div>` +
      `</div>` +
      backendSettingsHtml()
    );
  }

  function adminHtml() {
    if (!state.user || state.user.role !== 'admin') return '';
    const today = new Date().toISOString().slice(0, 10);
    const rows = state.users
      .map(
        (u) =>
          `<tr data-uid="${e(u.id)}">` +
          `<td><b>${e(u.username)}</b>${u.id === state.user.id ? ' <em class="account-self">当前</em>' : ''}</td>` +
          `<td><select class="admin-role" data-field="role" ${u.id === state.user.id ? 'disabled' : ''}>` +
          `<option value="user" ${u.role === 'user' ? 'selected' : ''}>普通用户</option>` +
          `<option value="admin" ${u.role === 'admin' ? 'selected' : ''}>管理员</option></select></td>` +
          `<td><input type="date" class="admin-expiry" data-field="expiresAt" value="${e(u.expiresAt || '')}" /></td>` +
          `<td>${u.expired ? '<span class="account-badge expired">已过期</span>' : u.expiresAt ? '<span class="account-badge">有效</span>' : '<span class="account-badge">永久</span>'}</td>` +
          `<td class="admin-actions">` +
          `<button class="btn-ghost admin-save" type="button">保存</button>` +
          `<button class="btn-ghost admin-reset" type="button">重置密码</button>` +
          (u.id === state.user.id ? '' : `<button class="btn-ghost danger admin-delete" type="button">删除</button>`) +
          `</td></tr>`
      )
      .join('');
    return (
      `<div class="account-card admin-card">` +
      `<div class="account-card-head"><h3>用户管理（管理员）</h3><span>共 ${state.users.length} 个账号</span></div>` +
      `<form id="createUserForm" class="account-form inline-admin">` +
      `<label>新用户名<input id="newUsername" type="text" maxlength="20" required placeholder="用户名" /></label>` +
      `<label>初始密码<input id="newUserPassword" type="text" maxlength="64" required placeholder="至少 6 位" /></label>` +
      `<label>角色<select id="newUserRole"><option value="user">普通用户</option><option value="admin">管理员</option></select></label>` +
      `<label>有效期至<input id="newUserExpiry" type="date" value="${today}" /></label>` +
      `<button class="btn-primary" type="submit" ${state.busy ? 'disabled' : ''}>添加用户</button>` +
      `</form>` +
      `<div class="account-hint">有效期留空表示永久有效；到期后该用户无法登录，可在此处修改日期续期；删除用户会同时删除其记录。</div>` +
      `<div class="admin-table-wrap"><table class="admin-table">` +
      `<thead><tr><th>用户名</th><th>角色</th><th>有效期至</th><th>状态</th><th>操作</th></tr></thead>` +
      `<tbody>${rows || '<tr><td colspan="5" class="admin-empty">暂无用户</td></tr>'}</tbody>` +
      `</table></div>` +
      `</div>`
    );
  }

  function render() {
    const body = $('accountBody');
    if (!body) return;
    if (state.user) {
      body.innerHTML = profileHtml() + adminHtml();
    } else {
      body.innerHTML = loginHtml();
    }
    bindBody();
  }

  function bindBody() {
    const body = $('accountBody');
    if (!body) return;

    body.querySelectorAll('[data-auth-mode]').forEach((btn) => {
      btn.onclick = () => {
        state.mode = btn.dataset.authMode === 'register' ? 'register' : 'login';
        state.error = '';
        state.message = '';
        render();
      };
    });

    const authForm = $('authForm');
    if (authForm) {
      authForm.onsubmit = async (ev) => {
        ev.preventDefault();
        if (state.busy) return;
        const username = $('authUsername').value.trim();
        const password = $('authPassword').value;
        if (state.mode === 'register' && password !== $('authPassword2').value) {
          state.error = '两次输入的密码不一致';
          render();
          return;
        }
        state.busy = true;
        state.error = '';
        state.message = '';
        render();
        try {
          const res = await window.api.accountCall(
            state.mode === 'register' ? '/api/auth/register' : '/api/auth/login',
            'POST',
            { username, password },
            ''
          );
          if (!res.ok) {
            state.error = res.error || '操作失败';
          } else {
            saveToken(res.data.token);
            state.user = res.data.user;
            state.message = state.mode === 'register' ? '注册成功，已自动登录' : '登录成功';
            updateAccountBtn();
            emitAuthChange();
            if (state.user.role === 'admin') await loadUsers();
          }
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const logoutBtn = $('logoutBtn');
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        saveToken('');
        state.user = null;
        state.users = [];
        state.error = '';
        state.message = '已退出登录';
        updateAccountBtn();
        emitAuthChange();
        render();
      };
    }

    const changePwdForm = $('changePwdForm');
    if (changePwdForm) {
      changePwdForm.onsubmit = async (ev) => {
        ev.preventDefault();
        const oldPassword = $('oldPassword').value;
        const newPassword = $('newPassword').value;
        const res = await call('/api/auth/change-password', 'POST', { oldPassword, newPassword });
        if (!res.ok) {
          state.error = res.error || '修改失败';
          state.message = '';
        } else {
          state.error = '';
          state.message = '密码已修改，请妥善保管';
        }
        render();
      };
    }

    const openJournalBtn = $('openJournalBtn');
    if (openJournalBtn) {
      openJournalBtn.onclick = () => {
        closeModal();
        window.dispatchEvent(new CustomEvent('openjournal'));
      };
    }

    const backendSave = $('backendUrlSave');
    if (backendSave) {
      backendSave.onclick = async () => {
        setBackendUrl($('backendUrlInput')?.value || '');
        state.message = '后端地址已保存';
        state.error = '';
        await refreshMe();
        render();
      };
    }

    const createForm = $('createUserForm');
    if (createForm) {
      createForm.onsubmit = async (ev) => {
        ev.preventDefault();
        if (state.busy) return;
        state.busy = true;
        state.error = '';
        state.message = '';
        const payload = {
          username: $('newUsername').value.trim(),
          password: $('newUserPassword').value,
          role: $('newUserRole').value,
          expiresAt: $('newUserExpiry').value || null,
        };
        const res = await call('/api/admin/users', 'POST', payload);
        state.busy = false;
        if (!res.ok) {
          state.error = res.error || '添加失败';
        } else {
          state.message = `已添加用户 ${res.data.user.username}`;
          await loadUsers();
        }
        render();
      };
    }

    body.querySelectorAll('.admin-save').forEach((btn) => {
      btn.onclick = async () => {
        const tr = btn.closest('tr');
        if (!tr) return;
        const id = tr.dataset.uid;
        const expiresAt = tr.querySelector('.admin-expiry')?.value || null;
        const roleEl = tr.querySelector('.admin-role');
        const role = roleEl ? roleEl.value : undefined;
        const res = await call(`/api/admin/users/${encodeURIComponent(id)}`, 'PATCH', { expiresAt, role });
        if (!res.ok) {
          state.error = res.error || '保存失败';
        } else {
          state.message = '用户信息已更新';
          await loadUsers();
        }
        render();
      };
    });

    body.querySelectorAll('.admin-reset').forEach((btn) => {
      btn.onclick = async () => {
        const tr = btn.closest('tr');
        if (!tr) return;
        const id = tr.dataset.uid;
        const pwd = window.prompt('请输入新密码（至少 6 位）');
        if (!pwd) return;
        const res = await call(`/api/admin/users/${encodeURIComponent(id)}`, 'PATCH', { password: pwd });
        if (!res.ok) {
          state.error = res.error || '重置失败';
        } else {
          state.message = '密码已重置';
        }
        render();
      };
    });

    body.querySelectorAll('.admin-delete').forEach((btn) => {
      btn.onclick = async () => {
        const tr = btn.closest('tr');
        if (!tr) return;
        const id = tr.dataset.uid;
        const username = tr.querySelector('b')?.textContent || '';
        if (!window.confirm(`确定删除用户「${username}」吗？其记录也会一并删除。`)) return;
        const res = await call(`/api/admin/users/${encodeURIComponent(id)}`, 'DELETE');
        if (!res.ok) {
          state.error = res.error || '删除失败';
        } else {
          state.message = `已删除用户 ${username}`;
          await loadUsers();
        }
        render();
      };
    });
  }

  async function loadUsers() {
    if (!state.user || state.user.role !== 'admin') {
      state.users = [];
      return;
    }
    const res = await call('/api/admin/users', 'GET');
    if (res.ok) state.users = res.data.users || [];
    else state.error = res.error || '获取用户列表失败';
  }

  async function openModal() {
    const modal = $('accountModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    state.open = true;
    state.error = '';
    state.message = '';
    try {
      const info = await window.api.backendInfo();
      if (info && info.ok) {
        state.desktop = !!info.data.desktop;
        if (state.desktop) state.backendUrl = info.data.url || '';
        else state.backendUrl = (window.__ttsBackendUrl && window.__ttsBackendUrl()) || '';
      }
    } catch {
      /* ignore */
    }
    if (!state.user && state.token) await refreshMe();
    if (state.user && state.user.role === 'admin') await loadUsers();
    render();
  }

  function closeModal() {
    const modal = $('accountModal');
    if (!modal) return;
    modal.classList.add('hidden');
    state.open = false;
    if ($('journalModal')?.classList.contains('hidden') && $('bottomModal')?.classList.contains('hidden') && $('cbModal')?.classList.contains('hidden')) {
      document.body.classList.remove('cb-open');
    }
  }

  function init() {
    loadToken();
    updateAccountBtn();
    refreshMe();
    $('accountBtn')?.addEventListener('click', openModal);
    $('accountCloseBtn')?.addEventListener('click', closeModal);
    $('accountModal')?.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-account-close]')) closeModal();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && state.open) closeModal();
    });
    window.addEventListener('openaccount', openModal);
  }

  window.__ttsAuth = {
    getToken: () => state.token,
    getUser: () => state.user,
    openAccount: openModal,
    refresh: refreshMe,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
