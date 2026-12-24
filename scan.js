'use strict';

// 机会扫描：全市场股票/ETF/可转债 → 背离 + 假突破筛选
(() => {
  const $ = (id) => document.getElementById(id);
  const CACHE_KEY = 'tts-scan-cache-v1';
  const TTL = 24 * 3600 * 1000;

  const state = {
    open: false,
    loading: false,
    data: null,
    error: '',
    message: '',
    assetFilter: 'all',
    directionFilter: 'all',
    keyword: '',
  };

  const e = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const isNum = (v) => v != null && Number.isFinite(Number(v));
  const fmtNum = (v, d = 2) => (isNum(v) ? Number(v).toFixed(d) : '—');
  const fmtPct = (v, d = 2) => (isNum(v) ? `${Number(v) > 0 ? '+' : ''}${Number(v).toFixed(d)}%` : '—');
  const assetLabel = (t) => (t === 'etf' ? 'ETF' : t === 'bond' ? '可转债' : '股票');
  const directionMeta = (d) => {
    if (d === 'bullish') return { label: '看多机会', cls: 'bullish' };
    if (d === 'bearish') return { label: '顶部风险', cls: 'bearish' };
    return { label: '观察', cls: 'watch' };
  };

  function loadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (!raw || !raw.data || !Array.isArray(raw.data.results)) return null;
      if (Date.now() - Number(raw.ts || 0) > TTL) return null;
      return raw.data;
    } catch {
      return null;
    }
  }

  function saveCache(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
    } catch {
      /* 超出配额忽略 */
    }
  }

  function summaryHtml() {
    const d = state.data;
    if (!d) return '';
    const u = d.universe || {};
    const c = d.candidates || {};
    const warnings = Array.isArray(d.warnings) && d.warnings.length
      ? `<div class="scan-warnings">${d.warnings.map((w) => `<span>⚠ ${e(w)}</span>`).join('')}</div>`
      : '';
    const time = (d.scannedAt || '').slice(0, 16).replace('T', ' ');
    return (
      `<div class="scan-summary">` +
      `<div class="scan-summary-main">` +
      `<div class="scan-stat"><span>全市场快照</span><b>${d.universeTotal || 0}</b><em>股票 ${u.stock || 0} · ETF ${u.etf || 0} · 转债 ${u.bond || 0}</em></div>` +
      `<div class="scan-stat"><span>快照初筛</span><b>${d.candidateTotal || 0}</b><em>股票 ${c.stock || 0} · ETF ${c.etf || 0} · 转债 ${c.bond || 0}</em></div>` +
      `<div class="scan-stat"><span>K线精扫</span><b>${d.analyzed || 0}</b><em>${d.failed ? `失败 ${d.failed} 只` : '全部完成'}</em></div>` +
      `<div class="scan-stat highlight"><span>发现机会</span><b>${(d.results || []).length}</b><em>数据截至 ${e(d.asof || '—')}</em></div>` +
      `</div>` +
      `<div class="scan-summary-sub">扫描时间 ${e(time || '—')} · 全市场快照覆盖所有标的，K线精扫候选标的；结果按信号强度排序。</div>` +
      warnings +
      `</div>`
    );
  }

  function filtersHtml() {
    const results = state.data?.results || [];
    const assetCounts = { all: results.length, stock: 0, etf: 0, bond: 0 };
    const dirCounts = { all: results.length, bullish: 0, bearish: 0, watch: 0 };
    for (const r of results) {
      assetCounts[r.assetType] = (assetCounts[r.assetType] || 0) + 1;
      dirCounts[r.direction] = (dirCounts[r.direction] || 0) + 1;
    }
    const tab = (key, label, count, current, attr) =>
      `<button type="button" class="scan-filter ${current === key ? 'active' : ''}" data-${attr}="${e(key)}">${e(label)} <i>${count}</i></button>`;
    return (
      `<div class="scan-toolbar">` +
      `<div class="scan-filter-group">` +
      tab('all', '全部', assetCounts.all, state.assetFilter, 'scan-asset') +
      tab('stock', '股票', assetCounts.stock, state.assetFilter, 'scan-asset') +
      tab('etf', 'ETF', assetCounts.etf, state.assetFilter, 'scan-asset') +
      tab('bond', '可转债', assetCounts.bond, state.assetFilter, 'scan-asset') +
      `</div>` +
      `<div class="scan-filter-group">` +
      tab('all', '全部方向', dirCounts.all, state.directionFilter, 'scan-direction') +
      tab('bullish', '看多机会', dirCounts.bullish, state.directionFilter, 'scan-direction') +
      tab('bearish', '顶部风险', dirCounts.bearish, state.directionFilter, 'scan-direction') +
      tab('watch', '观察', dirCounts.watch, state.directionFilter, 'scan-direction') +
      `</div>` +
      `<input id="scanKeyword" class="scan-search" type="search" placeholder="搜索代码 / 名称" value="${e(state.keyword)}" />` +
      `</div>`
    );
  }

  function cardHtml(r) {
    const dm = directionMeta(r.direction);
    const m = r.metrics || {};
    const tags = (r.tags || []).map((t) => `<span class="scan-tag tag-${dm.cls}">${e(t)}</span>`).join('');
    const reasons = (r.reasons || []).map((x) => `<li>${e(x)}</li>`).join('');
    const chgCls = Number(r.changePct) > 0 ? 'up' : Number(r.changePct) < 0 ? 'down' : '';
    const metric = (label, value, cls = '') => `<div class="scan-metric ${cls}"><span>${e(label)}</span><b>${e(value)}</b></div>`;
    return (
      `<article class="scan-card direction-${dm.cls}" data-symbol="${e(r.symbol)}">` +
      `<div class="scan-card-head">` +
      `<div class="scan-card-title">` +
      `<span class="scan-asset-tag">${assetLabel(r.assetType)}</span>` +
      `<b>${e(r.name || r.code)}</b><code>${e(r.code)}</code>` +
      `<span class="scan-date">${e(r.date || '')}</span>` +
      `</div>` +
      `<div class="scan-card-right">` +
      `<span class="scan-direction ${dm.cls}">${dm.label}</span>` +
      `<span class="scan-score">强度 <b>${fmtNum(r.score, 1)}</b></span>` +
      `</div>` +
      `</div>` +
      `<div class="scan-card-body">` +
      `<div class="scan-price-row">` +
      `<strong class="scan-price">${fmtNum(r.price, 3)}</strong>` +
      `<span class="scan-change ${chgCls}">${fmtPct(r.changePct, 2)}</span>` +
      `<span class="scan-tags">${tags}</span>` +
      `</div>` +
      (reasons ? `<ul class="scan-reasons">${reasons}</ul>` : '') +
      `<div class="scan-metrics">` +
      metric('RSI14', fmtNum(m.rsi, 1)) +
      metric('MACD柱', fmtNum(m.macdHist, 3)) +
      metric('量比', fmtNum(m.volumeRatio, 2)) +
      metric('20日低', fmtNum(m.prior20Low, 2)) +
      metric('20日高', fmtNum(m.prior20High, 2)) +
      metric('止损参考', fmtNum(m.stop, 2), 'stop') +
      metric('目标参考', fmtNum(m.target, 2), 'target') +
      metric('盈亏比', isNum(m.riskReward) ? fmtNum(m.riskReward, 2) : '—') +
      `</div>` +
      `</div>` +
      `<div class="scan-card-foot">` +
      `<span class="scan-note">${r.direction === 'bearish' ? '顶部背离/假突破风险：持仓者注意减仓或止盈，空仓者不宜追高。' : r.direction === 'bullish' ? '底背离/假跌破信号：可结合三重过滤网等待确认与止损。' : '仅出现单一信号，建议继续观察确认。'}</span>` +
      `<button type="button" class="btn-primary scan-view" data-code="${e(r.code)}" data-symbol="${e(r.symbol)}" data-type="${e(r.assetType)}">查看K线</button>` +
      `</div>` +
      `</article>`
    );
  }

  function render() {
    const body = $('scanContent');
    if (!body) return;
    const data = state.data;
    if (!data) {
      body.innerHTML =
        `<div class="scan-empty">` +
        `<h3>什么是背离 + 假突破扫描？</h3>` +
        `<div class="scan-rules">` +
        `<div><b>底背离 / 顶背离</b><span>价格创新低/新高，但 RSI、MACD 柱、DIF 或埃尔德强力指数没有同步创新低/新高，说明动能衰竭。</span></div>` +
        `<div><b>假跌破（弹簧）</b><span>盘中跌破近 20 日低点后快速收回，收盘回到区间内，是空头陷阱的常见形态。</span></div>` +
        `<div><b>假突破（上冲回落）</b><span>盘中突破近 20 日高点后回落，收盘跌回区间内，是追高多头被套的常见形态。</span></div>` +
        `<div><b>共振信号</b><span>底背离 + 假跌破同时出现记为重点看多机会；顶背离 + 假突破同时出现记为重点顶部风险。</span></div>` +
        `</div>` +
        `<p class="scan-empty-tip">点击右上角「开始扫描」，将先抓取全市场股票 / ETF / 可转债快照，再对初筛候选做日 K 线精扫。</p>` +
        `</div>`;
      return;
    }
    const keyword = state.keyword.trim().toLowerCase();
    const filtered = (data.results || []).filter((r) => {
      if (state.assetFilter !== 'all' && r.assetType !== state.assetFilter) return false;
      if (state.directionFilter !== 'all' && r.direction !== state.directionFilter) return false;
      if (keyword && !`${r.code} ${r.name} ${r.symbol}`.toLowerCase().includes(keyword)) return false;
      return true;
    });
    const list = filtered.length
      ? filtered.map(cardHtml).join('')
      : `<div class="scan-empty"><p>当前筛选条件下没有结果，可切换筛选或重新扫描。</p></div>`;
    body.innerHTML =
      summaryHtml() +
      filtersHtml() +
      `<div class="scan-list">${list}</div>`;
    bindBody();
  }

  function bindBody() {
    const body = $('scanContent');
    if (!body) return;
    body.querySelectorAll('[data-scan-asset]').forEach((btn) => {
      btn.onclick = () => {
        state.assetFilter = btn.dataset.scanAsset || 'all';
        render();
      };
    });
    body.querySelectorAll('[data-scan-direction]').forEach((btn) => {
      btn.onclick = () => {
        state.directionFilter = btn.dataset.scanDirection || 'all';
        render();
      };
    });
    const kw = $('scanKeyword');
    if (kw) {
      kw.oninput = () => {
        state.keyword = kw.value || '';
        const pos = kw.selectionStart;
        render();
        const next = $('scanKeyword');
        if (next) {
          next.focus();
          try {
            next.setSelectionRange(pos, pos);
          } catch {
            /* ignore */
          }
        }
      };
    }
    body.querySelectorAll('.scan-view').forEach((btn) => {
      btn.onclick = () => {
        const code = btn.dataset.code || '';
        const type = btn.dataset.type || 'all';
        closeModal();
        const input = $('searchInput');
        const select = $('assetType');
        if (input) input.value = code;
        if (select) select.value = ['stock', 'etf', 'bond'].includes(type) ? type : 'all';
        const searchBtn = $('searchBtn');
        if (searchBtn) searchBtn.click();
      };
    });
  }

  function setLoading(on, text) {
    state.loading = !!on;
    const box = $('scanLoading');
    const content = $('scanContent');
    if (box) box.classList.toggle('hidden', !on);
    if (content) content.classList.toggle('hidden', !!on);
    if (text && $('scanLoadingText')) $('scanLoadingText').textContent = text;
    const btn = $('scanRefreshBtn');
    if (btn) {
      btn.disabled = !!on;
      btn.textContent = on ? '扫描中…' : '重新扫描';
    }
  }

  async function runScan() {
    if (state.loading) return;
    state.error = '';
    state.message = '';
    setLoading(true, '正在获取全市场股票 / ETF / 可转债快照…');
    if ($('scanHint')) $('scanHint').textContent = '扫描中：先获取全市场快照，再对候选标的精扫日K线，请稍候…';
    const res = await window.api.scanRun({}, (msg) => {
      if (msg && msg.message) {
        if ($('scanLoadingText')) $('scanLoadingText').textContent = msg.message;
        if ($('scanHint')) $('scanHint').textContent = msg.message;
      }
    });
    setLoading(false);
    if (!res || !res.ok) {
      state.error = (res && res.error) || '扫描失败，请检查网络后重试';
      if ($('scanHint')) $('scanHint').textContent = state.error;
      state.data = null;
      const content = $('scanContent');
      if (content) {
        content.classList.remove('hidden');
        content.innerHTML = `<div class="scan-empty"><p class="scan-error">${e(state.error)}</p><button type="button" class="btn-primary" id="scanRetryBtn">重试</button></div>`;
        const retry = $('scanRetryBtn');
        if (retry) retry.onclick = () => runScan();
      }
      return;
    }
    state.data = res.data;
    saveCache(res.data);
    if ($('scanHint')) {
      const u = res.data.universeTotal || 0;
      const c = res.data.candidateTotal || 0;
      const r = (res.data.results || []).length;
      $('scanHint').textContent = `扫描完成：全市场快照 ${u} 只 → 初筛 ${c} 只 → 精扫 ${res.data.analyzed || 0} 只 → 发现 ${r} 个背离/假突破机会。`;
    }
    render();
  }

  function openModal() {
    const modal = $('scanModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    state.open = true;
    state.error = '';
    if (!state.data) {
      const cached = loadCache();
      if (cached) {
        state.data = cached;
        if ($('scanHint')) {
          $('scanHint').textContent = `已加载上次扫描缓存（${(cached.scannedAt || '').slice(0, 16).replace('T', ' ')}），点击「重新扫描」获取最新机会。`;
        }
      }
    }
    const content = $('scanContent');
    if (content) content.classList.remove('hidden');
    render();
    if (state.data) {
      const btn = $('scanRefreshBtn');
      if (btn) btn.textContent = '重新扫描';
    }
  }

  function closeModal() {
    const modal = $('scanModal');
    if (!modal) return;
    modal.classList.add('hidden');
    state.open = false;
    if (
      $('accountModal')?.classList.contains('hidden') &&
      $('journalModal')?.classList.contains('hidden') &&
      $('bottomModal')?.classList.contains('hidden') &&
      $('cbModal')?.classList.contains('hidden')
    ) {
      document.body.classList.remove('cb-open');
    }
  }

  function init() {
    $('scanOpenBtn')?.addEventListener('click', openModal);
    $('scanCloseBtn')?.addEventListener('click', closeModal);
    $('scanRefreshBtn')?.addEventListener('click', runScan);
    $('scanModal')?.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-scan-close]')) closeModal();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && state.open) closeModal();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
