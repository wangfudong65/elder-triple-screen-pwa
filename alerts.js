'use strict';

// PWA 后台提醒订阅面板（Web Push）
(function () {
  const cfg = window.ALERT_CONFIG || {};
  const workerUrl = String(cfg.workerUrl || '').replace(/\/$/, '');
  const vapidPublicKey = cfg.vapidPublicKey || '';
  const ID_KEY = 'tts-alert-id';
  const SETTINGS_KEY = 'tts-indicator-settings';
  const state = { id: null, symbols: [], currentStock: null, busy: false, syncingParams: false, paramsDirty: false };

  const $ = (id) => document.getElementById(id);

  function loadStoredId() {
    try {
      return localStorage.getItem(ID_KEY);
    } catch {
      return null;
    }
  }

  function storeId(id) {
    try {
      if (id) localStorage.setItem(ID_KEY, id);
      else localStorage.removeItem(ID_KEY);
    } catch {
      // 忽略隐私模式下的存储错误
    }
  }

  function readIndicatorParams() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      return raw && typeof raw === 'object' ? raw : null;
    } catch {
      return null;
    }
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const output = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
    return output;
  }

  function setStatus(text, kind) {
    const el = $('alertStatus');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('error', kind === 'error');
    el.classList.toggle('ok', kind === 'ok');
  }

  async function api(path, { method = 'GET', body } = {}) {
    if (!workerUrl) throw new Error('提醒服务尚未配置');
    let res;
    try {
      res = await fetch(workerUrl + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch {
      throw new Error('无法连接提醒服务，请检查网络后重试');
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || `提醒服务异常（${res.status}）`);
    }
    return data.data || {};
  }

  function isSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }

  function currentSymbol() {
    return state.currentStock && state.currentStock.symbol ? state.currentStock.symbol : null;
  }

  function isWatched(symbol) {
    return !!symbol && state.symbols.some((s) => s.symbol === symbol);
  }

  function renderList() {
    const box = $('alertList');
    if (!box) return;
    box.innerHTML = '';
    if (!state.id) return;
    if (!state.symbols.length) {
      const empty = document.createElement('div');
      empty.className = 'alert-empty';
      empty.textContent = '还没有监控股票，点击“监控当前股票”添加。';
      box.appendChild(empty);
      return;
    }
    for (const item of state.symbols) {
      const row = document.createElement('div');
      row.className = 'alert-item';
      const label = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = item.name || item.symbol;
      const code = document.createElement('span');
      code.className = 'muted';
      code.textContent = ' ' + item.symbol;
      label.appendChild(name);
      label.appendChild(code);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'alert-remove';
      btn.textContent = '移除';
      btn.addEventListener('click', () => removeSymbol(item.symbol));
      row.appendChild(label);
      row.appendChild(btn);
      box.appendChild(row);
    }
  }

  function render() {
    const enabled = !!state.id;
    const enableBtn = $('alertEnableBtn');
    const watchBtn = $('alertWatchBtn');
    const disableBtn = $('alertDisableBtn');
    if (enableBtn) enableBtn.classList.toggle('hidden', enabled);
    if (watchBtn) watchBtn.classList.toggle('hidden', !enabled);
    if (disableBtn) disableBtn.classList.toggle('hidden', !enabled);

    if (watchBtn) {
      const sym = currentSymbol();
      const watched = isWatched(sym);
      watchBtn.disabled = !sym || state.busy;
      watchBtn.classList.toggle('active', watched);
      watchBtn.textContent = watched
        ? '✓ 已监控当前股票（点击移除）'
        : '＋ 监控当前股票';
    }
    if (enableBtn) enableBtn.disabled = state.busy;
    if (disableBtn) disableBtn.disabled = state.busy;
    renderList();
  }

  async function getPushSubscription() {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }
    return sub;
  }

  async function enable() {
    if (state.busy) return;
    if (!isSupported()) {
      setStatus('当前环境不支持 Web Push。iPhone 需要 iOS 16.4+，并先“添加到主屏幕”后从主屏幕图标打开再开启。', 'error');
      return;
    }
    if (!workerUrl || !vapidPublicKey) {
      setStatus('后台提醒服务尚未配置，请稍后再试。', 'error');
      return;
    }
    state.busy = true;
    render();
    try {
      setStatus('正在开启自动提醒…');
      if (Notification.permission === 'denied') {
        throw new Error('通知权限已被拒绝，请在系统或浏览器设置中允许通知后重试');
      }
      if (Notification.permission !== 'granted') {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('需要允许通知才能开启自动提醒');
      }
      const sub = await getPushSubscription();
      const sym = currentSymbol();
      const data = await api('/api/alerts/subscribe', {
        method: 'POST',
        body: {
          subscription: sub.toJSON(),
          symbol: sym || undefined,
          name: state.currentStock && state.currentStock.name,
          params: readIndicatorParams() || undefined,
        },
      });
      state.id = data.id || null;
      state.symbols = Array.isArray(data.symbols) ? data.symbols : [];
      storeId(state.id);
      state.busy = false;
      if (!state.id) throw new Error('订阅失败，请重试');
      render();
      setStatus(`已开启后台提醒，当前监控 ${state.symbols.length} 只股票。后台每分钟检查买点突破、止损和超买止盈。`, 'ok');
    } catch (e) {
      state.busy = false;
      render();
      setStatus((e && e.message) || '开启失败，请重试', 'error');
    }
  }

  async function disable() {
    if (state.busy) return;
    state.busy = true;
    render();
    try {
      setStatus('正在关闭自动提醒…');
      if (state.id) {
        try {
          await api('/api/alerts/unsubscribe', { method: 'POST', body: { id: state.id } });
        } catch {
          // 即使服务端删除失败也清理本地状态
        }
      }
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) await sub.unsubscribe();
      } catch {
        // 忽略取消订阅失败
      }
      state.id = null;
      state.symbols = [];
      storeId(null);
      state.busy = false;
      render();
      setStatus('已关闭后台提醒。', '');
    } catch (e) {
      state.busy = false;
      render();
      setStatus((e && e.message) || '关闭失败，请重试', 'error');
    }
  }

  async function syncParams({ silent = true } = {}) {
    if (!state.id) return false;
    const params = readIndicatorParams();
    if (!params) return false;
    if (state.syncingParams) {
      state.paramsDirty = true;
      return false;
    }
    state.syncingParams = true;
    try {
      await api('/api/alerts/params', { method: 'POST', body: { id: state.id, params } });
      if (!silent) {
        setStatus(
          `已同步最新指标参数到后台提醒，当前监控 ${state.symbols.length} 只股票。后台每分钟按新参数检查买点突破、止损和超买止盈。`,
          'ok'
        );
      }
      return true;
    } catch (e) {
      if (!silent) setStatus((e && e.message) || '同步指标参数失败，请重试', 'error');
      return false;
    } finally {
      state.syncingParams = false;
      if (state.paramsDirty) {
        state.paramsDirty = false;
        syncParams({ silent: true });
      }
    }
  }

  async function watchCurrent() {
    if (!state.id || state.busy) return;
    const sym = currentSymbol();
    if (!sym) return;
    const remove = isWatched(sym);
    state.busy = true;
    render();
    try {
      const data = await api('/api/alerts/watch', {
        method: 'POST',
        body: {
          id: state.id,
          symbol: sym,
          name: state.currentStock && state.currentStock.name,
          action: remove ? 'remove' : 'add',
        },
      });
      state.symbols = Array.isArray(data.symbols) ? data.symbols : state.symbols;
      state.busy = false;
      render();
      setStatus(remove ? '已将当前股票移出提醒。' : '已将当前股票加入后台提醒。', 'ok');
      return;
    } catch (e) {
      state.busy = false;
      render();
      setStatus((e && e.message) || '操作失败，请重试', 'error');
      return;
    }
  }

  async function removeSymbol(sym) {
    if (!state.id || state.busy) return;
    state.busy = true;
    render();
    try {
      const data = await api('/api/alerts/watch', {
        method: 'POST',
        body: { id: state.id, symbol: sym, action: 'remove' },
      });
      state.symbols = Array.isArray(data.symbols) ? data.symbols : state.symbols;
      state.busy = false;
      render();
      setStatus('已移除监控股票。', 'ok');
    } catch (e) {
      state.busy = false;
      render();
      setStatus((e && e.message) || '操作失败，请重试', 'error');
    }
  }

  async function restore() {
    if (!isSupported()) {
      setStatus('当前环境不支持 Web Push。iPhone 需要 iOS 16.4+，并先“添加到主屏幕”后从主屏幕图标打开再开启。', 'error');
      const enableBtn = $('alertEnableBtn');
      if (enableBtn) enableBtn.disabled = true;
      return;
    }
    if (!workerUrl || !vapidPublicKey) {
      setStatus('后台提醒服务尚未配置，暂时无法开启。');
      const enableBtn = $('alertEnableBtn');
      if (enableBtn) enableBtn.disabled = true;
      return;
    }
    const stored = loadStoredId();
    if (!stored) {
      render();
      return;
    }
    state.id = stored;
    try {
      const data = await api(`/api/alerts/subscription?id=${encodeURIComponent(stored)}`);
      state.symbols = Array.isArray(data.symbols) ? data.symbols : [];
      render();
      setStatus(`已开启后台提醒，当前监控 ${state.symbols.length} 只股票。后台每分钟检查买点突破、止损和超买止盈。`, 'ok');
      // 页面重新打开后把本地最新指标参数同步给后台
      if (readIndicatorParams()) syncParams({ silent: true });
    } catch (e) {
      const msg = (e && e.message) || '';
      if (msg.includes('不存在')) {
        state.id = null;
        state.symbols = [];
        storeId(null);
        render();
      } else {
        // 网络暂时不可用时保留本地订阅状态
        state.busy = false;
        render();
        setStatus('已保存提醒订阅，但暂时无法连接提醒服务，请检查网络。', 'error');
      }
    }
  }

  function init() {
    if (!$('alertPanel')) return;
    const enableBtn = $('alertEnableBtn');
    const watchBtn = $('alertWatchBtn');
    const disableBtn = $('alertDisableBtn');
    if (enableBtn) enableBtn.addEventListener('click', enable);
    if (watchBtn) watchBtn.addEventListener('click', watchCurrent);
    if (disableBtn) disableBtn.addEventListener('click', disable);

    window.addEventListener('stockchange', (e) => {
      state.currentStock = e.detail || null;
      render();
    });
    window.addEventListener('settingschange', () => {
      if (state.id) syncParams({ silent: false });
    });
    restore();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
