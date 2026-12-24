'use strict';

// LOF 净溢价监控面板
(() => {
  const $ = (id) => document.getElementById(id);
  const CACHE_KEY = 'tts-lof-cache-v1';
  const TTL = 24 * 3600 * 1000;

  const state = {
    open: false,
    loading: false,
    data: null,
    error: '',
    categoryFilter: 'focus',
    keyword: '',
    sortKey: 'netPremium',
    sortDir: -1,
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
  const fmtWan = (v) => {
    if (!isNum(v)) return '—';
    const n = Number(v);
    if (n >= 10000) return `${(n / 10000).toFixed(2)}亿`;
    return `${n.toFixed(0)}万`;
  };

  const categoryClass = (cat) => {
    if (cat === '推荐申购') return 'recommended';
    if (cat === '谨慎申购') return 'cautious';
    if (cat === '观察') return 'watch';
    if (cat === '暂停申购' || cat === '限购') return 'paused';
    return 'none';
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
      /* 忽略配额 */
    }
  }

  function summaryHtml() {
    const d = state.data;
    if (!d) return '';
    const c = d.counts || {};
    const time = (d.scannedAt || '').slice(0, 16).replace('T', ' ');
    const cost = d.cost || {};
    const warnings = Array.isArray(d.warnings) && d.warnings.length
      ? `<div class="scan-warnings">${d.warnings.map((w) => `<span>⚠ ${e(w)}</span>`).join('')}</div>`
      : '';
    const box = (label, value, sub, cls = '') =>
      `<div class="scan-stat ${cls}"><span>${e(label)}</span><b>${value}</b><em>${e(sub)}</em></div>`;
    return (
      `<div class="scan-summary lof-summary">` +
      `<div class="scan-summary-main">` +
      box('监控 LOF', d.analyzed || 0, `列表 ${d.total || 0} 只 · 缺净值 ${d.navMissing || 0}`) +
      box('推荐申购', c.recommended || 0, '净溢价≥4% · 昨日<3% · 开放申购', 'highlight') +
      box('谨慎申购', c.cautious || 0, '净溢价≥3% 或需确认状态') +
      box('观察', c.watch || 0, '净溢价≥1.5%') +
      box('暂停/限购', (c.paused || 0) + (c.limited || 0), `暂停 ${c.paused || 0} · 限购 ${c.limited || 0}`) +
      `</div>` +
      `<div class="scan-summary-sub">` +
      `数据时间 ${e(d.asof || '—')}${d.ticktime ? ` ${e(d.ticktime)}` : ''} · 扫描时间 ${e(time || '—')} · ` +
      `成本假设：申购费 ${fmtNum(cost.purchaseFee, 2)}% + 卖出佣金 ${fmtNum(cost.sellCommission, 2)}% + 冲击成本 ${fmtNum(cost.impact, 2)}% = <b>${fmtNum(d.costPct, 2)}%</b> · ` +
      `申购状态与日限额覆盖 ${d.statusChecked || 0}/${d.statusTotal || d.analyzed || 0} 只` +
      `</div>` +
      warnings +
      `</div>`
    );
  }

  function filterCounts(results) {
    const counts = { all: results.length, focus: 0, recommended: 0, cautious: 0, watch: 0, paused: 0, none: 0 };
    for (const r of results) {
      if (r.category !== '无明显空间') counts.focus++;
      if (r.category === '推荐申购') counts.recommended++;
      else if (r.category === '谨慎申购') counts.cautious++;
      else if (r.category === '观察') counts.watch++;
      else if (r.category === '暂停申购' || r.category === '限购') counts.paused++;
      else counts.none++;
    }
    return counts;
  }

  function filtersHtml() {
    const results = state.data?.results || [];
    const counts = filterCounts(results);
    const tab = (key, label, count) =>
      `<button type="button" class="scan-filter lof-filter ${state.categoryFilter === key ? 'active' : ''}" data-lof-cat="${e(key)}">${e(label)} <i>${count}</i></button>`;
    return (
      `<div class="scan-toolbar lof-toolbar">` +
      `<div class="scan-filter-group">` +
      tab('focus', '重点', counts.focus) +
      tab('recommended', '推荐申购', counts.recommended) +
      tab('cautious', '谨慎申购', counts.cautious) +
      tab('watch', '观察', counts.watch) +
      tab('paused', '暂停/限购', counts.paused) +
      tab('all', '全部', counts.all) +
      `</div>` +
      `<input id="lofKeyword" class="scan-search" type="search" placeholder="搜索代码 / 名称" value="${e(state.keyword)}" />` +
      `</div>`
    );
  }

  function sortResults(list) {
    const key = state.sortKey;
    const dir = state.sortDir;
    return list.slice().sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (typeof av === 'string' || typeof bv === 'string') {
        return String(av || '').localeCompare(String(bv || '')) * dir;
      }
      const an = isNum(av) ? Number(av) : -Infinity;
      const bn = isNum(bv) ? Number(bv) : -Infinity;
      if (an === bn) return 0;
      return (an < bn ? -1 : 1) * dir;
    });
  }

  function tableHtml(rows) {
    if (!rows.length) return `<div class="scan-empty"><p>当前筛选条件下没有 LOF 数据。</p></div>`;
    const arrow = (key) => (state.sortKey === key ? (state.sortDir < 0 ? ' ↓' : ' ↑') : '');
    const th = (key, label, cls = '') =>
      `<th class="${cls}"><button type="button" class="lof-sort" data-lof-sort="${key}">${label}${arrow(key)}</button></th>`;
    const body = rows
      .map((r) => {
        const cls = categoryClass(r.category);
        const risk = (r.riskFlags || []).length
          ? r.riskFlags.map((f) => `<span class="lof-risk">${e(f)}</span>`).join('')
          : `<span class="lof-muted">—</span>`;
        const statusCls = /暂停/.test(r.status) ? 'paused' : /限制|限大|限购/.test(r.status) ? 'limited' : r.statusKnown ? 'open' : 'unknown';
        return (
          `<tr class="lof-row cat-${cls}">` +
          `<td><span class="lof-cat cat-${cls}">${e(r.category)}</span></td>` +
          `<td class="lof-name-cell"><code>${e(r.code)}</code><b>${e(r.name)}</b></td>` +
          `<td class="num lof-net ${Number(r.netPremium) > 0 ? 'pos' : 'neg'}"><b>${fmtPct(r.netPremium)}</b></td>` +
          `<td class="num">${fmtPct(r.premium)}</td>` +
          `<td class="num">${fmtNum(r.price, 3)}</td>` +
          `<td class="num">${fmtNum(r.nav, 4)}<em>${e(r.navDate || '')}</em></td>` +
          `<td class="num">${fmtPct(r.yesterdayNetPremium)}</td>` +
          `<td class="num">${fmtWan(r.amountWan)}</td>` +
          `<td class="num">${isNum(r.scale) ? fmtNum(r.scale, 2) : '—'}</td>` +
          `<td><span class="lof-status ${statusCls}">${e(r.statusKnown ? r.status : '需确认')}</span></td>` +
          `<td class="num lof-limit ${r.dailyLimit != null && r.dailyLimit > 0 && r.dailyLimit <= 10000 ? 'low' : ''}" title="起购 ${isNum(r.minBuy) ? r.minBuy + '元' : '—'} · 申购费 ${isNum(r.purchaseFee) ? r.purchaseFee + '%' : '—'}">${e(r.dailyLimitText || '—')}</td>` +
          `<td class="lof-risk-cell">${risk}</td>` +
          `<td><button type="button" class="btn-primary lof-view" data-code="${e(r.code)}">查看K线</button></td>` +
          `</tr>`
        );
      })
      .join('');
    return (
      `<div class="lof-table-wrap">` +
      `<table class="lof-table">` +
      `<thead><tr>` +
      `<th>信号</th>` +
      `<th>代码 / 名称</th>` +
      th('netPremium', '净溢价', 'num') +
      th('premium', '溢价率', 'num') +
      th('price', '现价', 'num') +
      `<th class="num">净值 / 日期</th>` +
      th('yesterdayNetPremium', '昨日净溢价', 'num') +
      th('amount', '成交额', 'num') +
      th('scale', '规模(亿)', 'num') +
      `<th>申购状态</th>` +
      th('dailyLimit', '日限额', 'num') +
      `<th>风险提示</th>` +
      `<th></th>` +
      `</tr></thead>` +
      `<tbody>${body}</tbody>` +
      `</table>` +
      `</div>`
    );
  }

  function render() {
    const body = $('lofContent');
    if (!body) return;
    if (!state.data) {
      body.innerHTML =
        `<div class="scan-empty lof-empty">` +
        `<h3>LOF 净溢价监控逻辑</h3>` +
        `<div class="scan-rules">` +
        `<div><b>溢价率</b><span>场内价格 ÷ 基金单位净值 - 1。LOF 同时存在场外净值和场内价格，当场内价格明显高于净值时出现溢价。</span></div>` +
        `<div><b>净溢价</b><span>溢价率扣除申购费、卖出佣金、冲击成本后的预估空间；默认总成本 0.38%，可在 <code>src/backend/lof.js</code> 调整。</span></div>` +
        `<div><b>推荐申购</b><span>净溢价 ≥ 4%，且昨日净溢价 &lt; 3%，并且最新申购状态为开放申购；避免已经持续高溢价、申购受限的品种。</span></div>` +
        `<div><b>风险分级</b><span>谨慎申购、观察、暂停申购、限购；同时提示高溢价、迷你基金、成交额偏低、净值滞后、跨境/商品 LOF 退市与 T+2/T+3 风险。</span></div>` +
        `<div><b>每日申购限额</b><span>取自东方财富基金申购状态表，显示日累计限定金额；“不限”表示当前无单日限额，金额较小会以风险标签提示。</span></div>` +
        `</div>` +
        `<p class="scan-empty-tip">点击右上角「开始监控」，将获取全部场内 LOF 实时价格、单位净值与申购状态。</p>` +
        `</div>`;
      return;
    }
    const keyword = state.keyword.trim().toLowerCase();
    const results = state.data.results || [];
    let filtered = results.filter((r) => {
      const cat = state.categoryFilter;
      if (cat === 'focus' && r.category === '无明显空间') return false;
      if (cat === 'recommended' && r.category !== '推荐申购') return false;
      if (cat === 'cautious' && r.category !== '谨慎申购') return false;
      if (cat === 'watch' && r.category !== '观察') return false;
      if (cat === 'paused' && !['暂停申购', '限购'].includes(r.category)) return false;
      if (cat === 'none' && r.category !== '无明显空间') return false;
      if (keyword && !`${r.code} ${r.name} ${r.symbol}`.toLowerCase().includes(keyword)) return false;
      return true;
    });
    filtered = sortResults(filtered);
    body.innerHTML =
      summaryHtml() +
      filtersHtml() +
      tableHtml(filtered);
    bindBody();
  }

  function bindBody() {
    const body = $('lofContent');
    if (!body) return;
    body.querySelectorAll('[data-lof-cat]').forEach((btn) => {
      btn.onclick = () => {
        state.categoryFilter = btn.dataset.lofCat || 'focus';
        render();
      };
    });
    const kw = $('lofKeyword');
    if (kw) {
      kw.oninput = () => {
        state.keyword = kw.value || '';
        const pos = kw.selectionStart;
        render();
        const next = $('lofKeyword');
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
    body.querySelectorAll('[data-lof-sort]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.lofSort;
        if (state.sortKey === key) state.sortDir = -state.sortDir;
        else {
          state.sortKey = key;
          state.sortDir = -1;
        }
        render();
      };
    });
    body.querySelectorAll('.lof-view').forEach((btn) => {
      btn.onclick = () => {
        const code = btn.dataset.code || '';
        closeModal();
        const input = $('searchInput');
        const select = $('assetType');
        if (input) input.value = code;
        if (select) select.value = 'all';
        const searchBtn = $('searchBtn');
        if (searchBtn) searchBtn.click();
      };
    });
  }

  function setLoading(on, text) {
    state.loading = !!on;
    const box = $('lofLoading');
    const content = $('lofContent');
    if (box) box.classList.toggle('hidden', !on);
    if (content) content.classList.toggle('hidden', !!on);
    if (text && $('lofLoadingText')) $('lofLoadingText').textContent = text;
    const btn = $('lofRefreshBtn');
    if (btn) {
      btn.disabled = !!on;
      btn.textContent = on ? '监控中…' : '重新监控';
    }
  }

  async function runLof() {
    if (state.loading) return;
    state.error = '';
    setLoading(true, '正在获取 LOF 列表与实时行情…');
    if ($('lofHint')) $('lofHint').textContent = '监控中：正在获取 LOF 行情、基金净值与申购状态，请稍候…';
    const res = await window.api.lofRun({}, (msg) => {
      if (msg && msg.message) {
        if ($('lofLoadingText')) $('lofLoadingText').textContent = msg.message;
        if ($('lofHint')) $('lofHint').textContent = msg.message;
      }
    });
    setLoading(false);
    if (!res || !res.ok) {
      state.error = (res && res.error) || 'LOF 监控失败，请检查网络后重试';
      state.data = null;
      if ($('lofHint')) $('lofHint').textContent = state.error;
      const content = $('lofContent');
      if (content) {
        content.classList.remove('hidden');
        content.innerHTML = `<div class="scan-empty"><p class="scan-error">${e(state.error)}</p><button type="button" class="btn-primary" id="lofRetryBtn">重试</button></div>`;
        const retry = $('lofRetryBtn');
        if (retry) retry.onclick = () => runLof();
      }
      return;
    }
    state.data = res.data;
    saveCache(res.data);
    const c = res.data.counts || {};
    if ($('lofHint')) {
      $('lofHint').textContent =
        `监控完成：共 ${res.data.analyzed || 0} 只 LOF，推荐申购 ${c.recommended || 0} 只，谨慎申购 ${c.cautious || 0} 只，观察 ${c.watch || 0} 只，暂停/限购 ${(c.paused || 0) + (c.limited || 0)} 只。`;
    }
    render();
  }

  function openModal() {
    const modal = $('lofModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    state.open = true;
    if (!state.data) {
      const cached = loadCache();
      if (cached) {
        state.data = cached;
        if ($('lofHint')) {
          $('lofHint').textContent = `已加载上次监控缓存（${(cached.scannedAt || '').slice(0, 16).replace('T', ' ')}），点击「重新监控」获取最新数据。`;
        }
      }
    }
    const content = $('lofContent');
    if (content) content.classList.remove('hidden');
    render();
    if (state.data) {
      const btn = $('lofRefreshBtn');
      if (btn) btn.textContent = '重新监控';
    }
  }

  function closeModal() {
    const modal = $('lofModal');
    if (!modal) return;
    modal.classList.add('hidden');
    state.open = false;
    if (
      $('accountModal')?.classList.contains('hidden') &&
      $('journalModal')?.classList.contains('hidden') &&
      $('bottomModal')?.classList.contains('hidden') &&
      $('scanModal')?.classList.contains('hidden') &&
      $('cbModal')?.classList.contains('hidden')
    ) {
      document.body.classList.remove('cb-open');
    }
  }

  function init() {
    $('lofOpenBtn')?.addEventListener('click', openModal);
    $('lofCloseBtn')?.addEventListener('click', closeModal);
    $('lofRefreshBtn')?.addEventListener('click', runLof);
    $('lofModal')?.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-lof-close]')) closeModal();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && state.open) closeModal();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
