'use strict';

// 双低可转债推荐 + 公司财报违约风险评级（全量加载）
(() => {
  const $ = (id) => document.getElementById(id);
  const CACHE_KEY = 'tts-cb-filter-cache-v3';
  const CACHE_TTL = 6 * 3600 * 1000;
  const RATING_RANK = { AAA: 6, 'AA+': 5, AA: 4, 'AA-': 3, 'A+': 2, A: 1 };
  const DEFAULT_DIR = {
    price: 'asc',
    premiumPct: 'asc',
    doubleLow: 'asc',
    ytm: 'desc',
    remainingScale: 'desc',
    volatility: 'asc',
    bondRating: 'desc',
    creditScore: 'desc',
    stateOwned: 'desc',
  };

  const state = {
    items: [],
    updatedAt: null,
    remainingScaleDate: null,
    totalAll: 0,
    loadedFilters: null,
    loadedSig: null,
    loading: false,
    pendingReload: false,
    selected: null,
    sort: { key: 'doubleLow', dir: 'asc' },
    inited: false,
  };

  const escapeHtml = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const fmtNum = (v, digits = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(digits));
  const fmtPct = (v, digits = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v).toFixed(digits)}%`);
  const fmtYi = (v) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const abs = Math.abs(n);
    if (abs >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
    if (abs >= 1e4) return `${(n / 1e4).toFixed(1)} 万`;
    return n.toFixed(0);
  };

  // ---------- 本地缓存 ----------
  function filterSig(f) {
    if (!f) return 'all';
    return [Number(f.maxDl), Number(f.maxPrice), f.minRating || 'all', f.excludeNear ? 1 : 0].join('|');
  }

  function isSubsetFilters(newF, oldF) {
    if (!oldF) return true;
    const newRank = newF.minRating === 'all' ? -1 : RATING_RANK[newF.minRating] ?? -1;
    const oldRank = oldF.minRating === 'all' ? -1 : RATING_RANK[oldF.minRating] ?? -1;
    return (
      newF.maxDl <= oldF.maxDl &&
      newF.maxPrice <= oldF.maxPrice &&
      newRank >= oldRank &&
      (!oldF.excludeNear || newF.excludeNear)
    );
  }

  function loadCache(expectedSig) {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (!raw || !Array.isArray(raw.items) || !raw.items.length) return null;
      if (Date.now() - Number(raw.ts || 0) > CACHE_TTL) return null;
      if (filterSig(raw.filters) !== expectedSig) return null;
      return raw;
    } catch {
      return null;
    }
  }

  function isCacheable(data) {
    const items = Array.isArray(data?.items) ? data.items : [];
    if (!items.length) return false;
    const pct = (pred) => items.filter(pred).length / items.length;
    return (
      pct((x) => x.credit) >= 0.95 &&
      pct((x) => x.volatility != null) >= 0.9 &&
      pct((x) => x.remainingScale != null) >= 0.9 &&
      pct((x) => x.stateOwned != null) >= 0.9
    );
  }

  function saveCache(data, filters) {
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          ts: Date.now(),
          updatedAt: data.updatedAt || null,
          remainingScaleDate: data.remainingScaleDate || null,
          total: data.total || 0,
          filters: data.filters || filters || null,
          items: data.items || [],
        })
      );
    } catch {
      /* 超出存储配额时忽略，下次仍会从网络按条件加载 */
    }
  }

  function applyData(data, filters) {
    state.items = Array.isArray(data?.items) ? data.items : [];
    state.updatedAt = data?.updatedAt || null;
    state.remainingScaleDate = data?.remainingScaleDate || null;
    state.totalAll = Number(data?.total) || state.items.length;
    state.loadedFilters = data?.filters || filters || null;
    state.loadedSig = filterSig(state.loadedFilters);
    state.selected = null;
    const detail = $('cbDetail');
    if (detail) detail.classList.add('hidden');
    window.dispatchEvent(new CustomEvent('cbchange'));
  }

  // ---------- 提示与加载状态 ----------
  function setHint(text, kind) {
    const el = $('cbHint');
    if (!el) return;
    el.textContent = text;
    el.className = 'cb-hint' + (kind ? ` ${kind}` : '');
  }

  function showLoading(text, pct) {
    const box = $('cbLoading');
    const wrap = $('cbTableWrap');
    if (box) box.classList.remove('hidden');
    if (wrap) wrap.classList.add('hidden');
    const detail = $('cbDetail');
    if (detail) detail.classList.add('hidden');
    const t = $('cbLoadingText');
    if (t) t.textContent = text || '正在按筛选条件加载可转债指标…';
    const bar = $('cbProgressBar');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct || 0))}%`;
    const retry = $('cbRetryBtn');
    if (retry) retry.classList.add('hidden');
  }

  function showError(text) {
    const box = $('cbLoading');
    const wrap = $('cbTableWrap');
    if (box) box.classList.remove('hidden');
    if (wrap) wrap.classList.add('hidden');
    const t = $('cbLoadingText');
    if (t) t.textContent = text;
    const bar = $('cbProgressBar');
    if (bar) bar.style.width = '0%';
    const retry = $('cbRetryBtn');
    if (retry) retry.classList.remove('hidden');
  }

  function hideLoading() {
    const box = $('cbLoading');
    const wrap = $('cbTableWrap');
    if (box) box.classList.add('hidden');
    if (wrap) wrap.classList.remove('hidden');
  }

  function updateProgress(p) {
    if (!p) return;
    const ratingsDone = Number(p.ratingsDone) || 0;
    const ratingsTotal = Number(p.ratingsTotal) || 0;
    const volsDone = Number(p.volsDone) || 0;
    const volsTotal = Number(p.volsTotal) || 0;
    const total = ratingsTotal + volsTotal;
    const done = ratingsDone + volsDone;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    showLoading(`正在按筛选条件加载指标：财报评级 ${ratingsDone}/${ratingsTotal} · 正股波动率 ${volsDone}/${volsTotal}`, pct);
  }

  // ---------- 筛选与排序 ----------
  function filters() {
    const maxDl = Number($('cbMaxDl')?.value) || 160;
    const maxPrice = Number($('cbMaxPrice')?.value) || 140;
    const minRating = $('cbRatingFilter')?.value || 'all';
    const excludeNear = $('cbExcludeNear') ? $('cbExcludeNear').checked : true;
    return { maxDl, maxPrice, minRating, excludeNear };
  }

  function filteredItems() {
    const f = filters();
    const minRank = f.minRating === 'all' ? -1 : RATING_RANK[f.minRating] ?? -1;
    return state.items.filter((item) => {
      if (item.doubleLow > f.maxDl) return false;
      if (item.price > f.maxPrice) return false;
      if (f.excludeNear && item.remainingYears != null && item.remainingYears < 0.5) return false;
      if (minRank >= 0) {
        const rank = RATING_RANK[item.rating];
        if (rank == null || rank < minRank) return false;
      }
      return true;
    });
  }

  function sortValue(item, key) {
    switch (key) {
      case 'price':
        return item.price;
      case 'premiumPct':
        return item.premiumPct;
      case 'doubleLow':
        return item.doubleLow;
      case 'ytm':
        return item.ytm;
      case 'remainingScale':
        return item.remainingScale;
      case 'volatility':
        return item.volatility;
      case 'bondRating':
        return RATING_RANK[item.rating] ?? null;
      case 'creditScore':
        return item.credit ? item.credit.score : null;
      case 'stateOwned':
        return item.stateOwned == null ? null : item.stateOwned ? 1 : 0;
      default:
        return item.doubleLow;
    }
  }

  function sortedFiltered() {
    const list = filteredItems();
    const { key, dir } = state.sort;
    const sign = dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const va = sortValue(a, key);
      const vb = sortValue(b, key);
      const na = va == null || !Number.isFinite(Number(va));
      const nb = vb == null || !Number.isFinite(Number(vb));
      if (na && nb) return a.doubleLow - b.doubleLow;
      if (na) return 1;
      if (nb) return -1;
      const diff = (Number(va) - Number(vb)) * sign;
      return diff || a.doubleLow - b.doubleLow;
    });
    return list;
  }

  function updateSortHeaders() {
    document.querySelectorAll('#cbModal th[data-sort]').forEach((th) => {
      const active = th.dataset.sort === state.sort.key;
      th.classList.toggle('asc', active && state.sort.dir === 'asc');
      th.classList.toggle('desc', active && state.sort.dir === 'desc');
    });
  }

  // ---------- 表格渲染 ----------
  function ratingCellHtml(item) {
    const d = item.credit;
    if (!d) return '<span class="cb-muted">—</span>';
    return `<span class="cb-grade ${escapeHtml(d.level)}" title="${escapeHtml(d.label)}">${escapeHtml(
      d.grade
    )}</span><span class="cb-score">${escapeHtml(String(d.score))}分</span><span class="cb-risk-text">${escapeHtml(
      d.label
    )}</span>`;
  }

  function ytmCellHtml(item) {
    if (item.ytm == null) return '<span class="cb-muted">—</span>';
    const cls = item.ytm < 0 ? 'cb-ytm-neg' : 'cb-ytm-pos';
    return `<span class="${cls}">${fmtPct(item.ytm)}</span>`;
  }

  function ownershipCellHtml(item) {
    if (item.stateOwned == null) return '<span class="cb-muted">—</span>';
    const title = [item.orgForm, item.controller ? `实控人：${item.controller}` : '', item.holder ? `控股股东：${item.holder}` : '']
      .filter(Boolean)
      .join(' · ');
    return `<span class="cb-own ${item.stateOwned ? 'yes' : 'no'}" title="${escapeHtml(title)}">${
      item.stateOwned ? '国资' : '非国资'
    }</span>`;
  }

  function rowHtml(item, index) {
    const ratingTag = item.rating
      ? `<span class="cb-bond-rating">${escapeHtml(item.rating)}</span>`
      : '<span class="cb-muted">—</span>';
    const remaining =
      item.remainingYears != null ? `<span class="cb-remain">余 ${item.remainingYears.toFixed(1)} 年</span>` : '';
    const scaleText = item.remainingScale == null ? '—' : `${fmtNum(item.remainingScale, 2)}亿`;
    const volText = item.volatility == null ? '—' : `${fmtNum(item.volatility, 1)}%`;
    return `<tr data-code="${escapeHtml(item.code)}" class="${state.selected && state.selected.code === item.code ? 'active' : ''}">
      <td class="cb-idx">${index + 1}</td>
      <td class="cb-name-cell">
        <div class="cb-name">${escapeHtml(item.name)}</div>
        <div class="cb-code">${escapeHtml(item.code)} ${remaining}</div>
      </td>
      <td class="num"><div class="cb-price">${fmtNum(item.price, 3)}</div></td>
      <td class="num">${fmtPct(item.premiumPct)}</td>
      <td class="num"><b class="cb-dl">${fmtNum(item.doubleLow)}</b></td>
      <td class="num cb-ytm-cell">${ytmCellHtml(item)}</td>
      <td class="num cb-scale-cell">${scaleText}</td>
      <td class="cb-stock-cell">
        <div>${escapeHtml(item.stockName || '—')}</div>
        <div class="cb-code">${escapeHtml(item.stockCode || '')}</div>
      </td>
      <td class="cb-own-cell">${ownershipCellHtml(item)}</td>
      <td class="num cb-vol-cell">${volText}</td>
      <td>${ratingTag}</td>
      <td class="cb-credit-cell">${ratingCellHtml(item)}</td>
      <td class="cb-actions">
        <button type="button" class="cb-mini" data-act="detail">详情</button>
        <button type="button" class="cb-mini" data-act="stock">看K线</button>
      </td>
    </tr>`;
  }

  function renderTable() {
    const body = $('cbBody');
    if (!body) return;
    const list = sortedFiltered();
    body.innerHTML = list.map((item, i) => rowHtml(item, i)).join('');
    const countEl = $('cbCount');
    if (countEl) countEl.textContent = `符合条件 ${list.length} 只 / 已加载 ${state.items.length} 只`;
    const empty = $('cbEmpty');
    if (empty) empty.classList.toggle('hidden', list.length > 0);
    updateSortHeaders();
    if (state.selected) {
      const still = list.find((x) => x.code === state.selected.code);
      if (!still) {
        state.selected = null;
        const detail = $('cbDetail');
        if (detail) detail.classList.add('hidden');
      }
    }
  }

  // ---------- 详情 ----------
  function componentHtml(c) {
    const pct = Math.max(0, Math.min(100, (c.score / c.max) * 100));
    return `<div class="cb-comp">
      <div class="cb-comp-top"><span>${escapeHtml(c.label)}</span><b>${escapeHtml(String(c.score))}/${escapeHtml(
      String(c.max)
    )}</b></div>
      <div class="cb-comp-bar"><i style="width:${pct}%"></i></div>
      <div class="cb-comp-val">${escapeHtml(c.value)}</div>
    </div>`;
  }

  function showDetail(item) {
    const box = $('cbDetail');
    if (!box || !item) return;
    box.classList.remove('hidden');
    const head = `<div class="cb-detail-head">
      <div>
        <b>${escapeHtml(item.name)}</b>
        <span class="cb-code">${escapeHtml(item.code)}</span>
        <span class="muted">正股 ${escapeHtml(item.stockName || '—')} ${escapeHtml(item.stockCode || '')}</span>
      </div>
      <div class="cb-detail-actions">
        <button type="button" class="btn-ghost" data-act="open-stock">查看正股K线</button>
        <button type="button" class="btn-ghost" data-act="close-detail">收起</button>
      </div>
    </div>`;

    const d = item.credit;
    if (!d) {
      box.innerHTML = `${head}<div class="cb-detail-error">暂未获取到该公司财报数据。</div>`;
      bindDetailActions(box, item);
      return;
    }

    const f = d.financials || {};
    const volText =
      item.volatility != null ? `${fmtNum(item.volatility, 1)}%（${item.volDays || 60}日）` : '—';
    const metrics = [
      ['到期收益率（YTM）', item.ytm == null ? '—' : fmtPct(item.ytm)],
      ['正股年化波动率', volText],
      ['剩余规模', item.remainingScale == null ? '—' : `${fmtNum(item.remainingScale, 2)} 亿元`],
      ['大股东国资', item.stateOwned == null ? '—' : `${item.stateOwned ? '是' : '否'}${item.ownershipLabel ? `（${item.ownershipLabel}）` : ''}`],
      ['企业性质', item.orgForm || '—'],
      ['实际控制人', item.controller || '—'],
      ['控股股东', item.holder || '—'],
      ['到期赎回价', item.redeemPercent != null ? `面值 ${fmtNum(item.redeemPercent, 0)}%` : '—'],
      ['资产负债率', fmtPct(f.debtRatio)],
      ['流动比率', fmtNum(f.currentRatio)],
      ['速动比率', fmtNum(f.quickRatio)],
      ['利息保障倍数', fmtNum(f.interestCoverage)],
      ['货币资金/短期有息负债', f.cashToShortDebt === 99 ? '无短期有息负债' : fmtNum(f.cashToShortDebt) + ' 倍'],
      ['经营现金流/净利润', fmtNum(f.ocfToProfit)],
      ['ROE', fmtPct(f.roe)],
      ['销售净利率', fmtPct(f.netMargin)],
      ['营收同比', fmtPct(f.revenueGrowth)],
      ['净利润同比', fmtPct(f.profitGrowth)],
      ['货币资金', fmtYi(f.monetaryFunds)],
      ['有息负债', fmtYi(f.interestDebt)],
      ['经营现金流', fmtYi(f.ocf)],
      ['归母净利润', fmtYi(f.netProfit)],
    ];
    const positives = (d.positives || []).map((x) => `<li class="ok">${escapeHtml(x)}</li>`).join('');
    const risks = (d.risks || []).map((x) => `<li class="risk">${escapeHtml(x)}</li>`).join('');
    const report = [d.reportType, d.reportDate, d.industry].filter(Boolean).join(' · ');

    box.innerHTML = `${head}
      <div class="cb-detail-body">
        <div class="cb-credit-summary">
          <div class="cb-credit-grade">
            <span class="cb-grade big ${escapeHtml(d.level)}">${escapeHtml(d.grade)}</span>
            <div>
              <div class="cb-credit-title">${escapeHtml(d.label)}</div>
              <div class="cb-credit-score">财务评分 <b>${escapeHtml(String(d.score))}</b> / 100${
      d.bondRating ? ` · 债券评级 ${escapeHtml(d.bondRating)}` : ''
    }</div>
            </div>
          </div>
          <div class="cb-report-note">${escapeHtml(report || '最新财报')}</div>
        </div>
        <div class="cb-detail-cols">
          <div class="cb-comp-list">${(d.components || []).map(componentHtml).join('')}</div>
          <div class="cb-detail-right">
            <div class="cb-metrics">${metrics
              .map(([k, v]) => `<div class="cb-metric"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`)
              .join('')}</div>
            <div class="cb-lists">
              <div><h4>优势</h4><ul>${positives || '<li class="muted">暂无突出优势</li>'}</ul></div>
              <div><h4>风险点</h4><ul>${risks || '<li class="muted">未发现明显财务风险点</li>'}</ul></div>
            </div>
          </div>
        </div>
        <div class="cb-detail-note">到期收益率按到期赎回价（含最后一期利息）估算，未考虑提前强赎/回售；正股波动率为近 60 个交易日年化历史波动率；剩余规模为最新披露值。评级由公开财报指标模型计算，仅用于辅助判断公司偿债能力，不等同于评级机构结论，也不构成投资建议。</div>
      </div>`;

    bindDetailActions(box, item);
  }

  function bindDetailActions(box, item) {
    const openBtn = box.querySelector('[data-act="open-stock"]');
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        if (!item.stockCode) return;
        window.dispatchEvent(
          new CustomEvent('cb-open-stock', { detail: { code: item.stockCode, name: item.stockName } })
        );
        closeModal();
      });
    }
    const closeDetailBtn = box.querySelector('[data-act="close-detail"]');
    if (closeDetailBtn) {
      closeDetailBtn.addEventListener('click', () => {
        state.selected = null;
        box.classList.add('hidden');
        document.querySelectorAll('#cbBody tr.active').forEach((tr) => tr.classList.remove('active'));
      });
    }
  }

  // ---------- 加载 ----------
  let filterTimer = null;

  function loadedHint(time, cached) {
    if (!state.items.length) {
      return `当前筛选条件下没有可转债（全市场共 ${state.totalAll} 只），请放宽筛选条件。`;
    }
    return `已按筛选条件加载 ${state.items.length} 只可转债（全市场共 ${state.totalAll} 只），全部指标已加载完成${
      time ? ` · 行情更新于 ${time}` : ''
    }${cached ? '（本地缓存）' : ''}。`;
  }

  async function loadList(force = false) {
    if (state.loading) {
      state.pendingReload = true;
      return;
    }
    const f = filters();
    const sig = filterSig(f);
    if (!force) {
      const cached = loadCache(sig);
      if (cached) {
        applyData(cached, f);
        const time = cached.updatedAt ? new Date(cached.updatedAt).toLocaleString('zh-CN') : '';
        setHint(loadedHint(time, true), 'ok');
        hideLoading();
        renderTable();
        return;
      }
    }
    state.loading = true;
    setHint(
      `正在按筛选条件加载指标（双低≤${f.maxDl}、价格≤${f.maxPrice}${
        f.minRating !== 'all' ? `、评级≥${f.minRating}` : ''
      }${f.excludeNear ? '、排除剩余不足0.5年' : ''}）…`,
      'loading'
    );
    showLoading('正在按筛选条件加载可转债行情…', 0);
    try {
      const res = await window.api.cbList((p) => updateProgress(p), f);
      if (!res || !res.ok) throw new Error((res && res.error) || '可转债数据获取失败');
      applyData(res.data, f);
      const cacheable = isCacheable(res.data);
      if (cacheable) {
        saveCache(res.data, f);
      } else {
        try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
      }
      const time = state.updatedAt ? new Date(state.updatedAt).toLocaleString('zh-CN') : '';
      if (!state.items.length) {
        setHint(loadedHint(time, false), 'ok');
      } else {
        setHint(
          `${loadedHint(time, false).replace(/。$/, '')}${
            cacheable ? '' : '；部分指标获取失败，可点击“刷新行情”重试'
          }。`,
          cacheable ? 'ok' : 'error'
        );
      }
      hideLoading();
      renderTable();
    } catch (e) {
      setHint((e && e.message) || '可转债数据获取失败，请检查网络后重试', 'error');
      showError((e && e.message) || '可转债数据获取失败，请检查网络后重试');
    } finally {
      state.loading = false;
      if (state.pendingReload) {
        state.pendingReload = false;
        const nf = filters();
        if (state.items.length && isSubsetFilters(nf, state.loadedFilters)) {
          hideLoading();
          renderTable();
        } else {
          loadList(false);
        }
      }
    }
  }

  function handleFilterChange() {
    clearTimeout(filterTimer);
    renderTable();
    if (state.loading) {
      state.pendingReload = true;
      return;
    }
    const f = filters();
    if (state.items.length && isSubsetFilters(f, state.loadedFilters)) return;
    filterTimer = setTimeout(() => loadList(false), 350);
  }

  function openModal() {
    const modal = $('cbModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    if (!state.inited) {
      state.inited = true;
    }
    const f = filters();
    if (!state.items.length || !isSubsetFilters(f, state.loadedFilters)) {
      loadList(false);
    } else {
      hideLoading();
      renderTable();
    }
  }

  function closeModal() {
    const modal = $('cbModal');
    if (!modal) return;
    modal.classList.add('hidden');
    document.body.classList.remove('cb-open');
  }

  function bindEvents() {
    const openBtn = $('cbOpenBtn');
    if (openBtn) openBtn.addEventListener('click', openModal);
    const closeBtn = $('cbCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    const refreshBtn = $('cbRefreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', () => loadList(true));
    const retryBtn = $('cbRetryBtn');
    if (retryBtn) retryBtn.addEventListener('click', () => loadList(true));
    const modal = $('cbModal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target.closest('[data-cb-close]')) closeModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeModal();
    });
    for (const id of ['cbMaxDl', 'cbMaxPrice', 'cbRatingFilter', 'cbExcludeNear']) {
      const el = $(id);
      if (el) el.addEventListener('change', handleFilterChange);
    }
    const head = modal && modal.querySelector('thead');
    if (head) {
      head.addEventListener('click', (e) => {
        const th = e.target.closest('th[data-sort]');
        if (!th) return;
        const key = th.dataset.sort;
        if (state.sort.key === key) {
          state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sort.key = key;
          state.sort.dir = DEFAULT_DIR[key] || 'asc';
        }
        renderTable();
      });
    }
    const body = $('cbBody');
    if (body) {
      body.addEventListener('click', (e) => {
        const row = e.target.closest('tr[data-code]');
        if (!row) return;
        const item = state.items.find((x) => x.code === row.dataset.code);
        if (!item) return;
        const actBtn = e.target.closest('[data-act]');
        const act = actBtn ? actBtn.dataset.act : null;
        if (act === 'stock') {
          if (!item.stockCode) return;
          window.dispatchEvent(
            new CustomEvent('cb-open-stock', { detail: { code: item.stockCode, name: item.stockName } })
          );
          closeModal();
          return;
        }
        state.selected = item;
        document.querySelectorAll('#cbBody tr.active').forEach((tr) => tr.classList.remove('active'));
        row.classList.add('active');
        showDetail(item);
      });
    }
  }

  // ---------- AI 上下文 ----------
  window.__ttsCbContext = () => ({
    modalOpen: !$('cbModal')?.classList.contains('hidden'),
    loadedFilters: state.loadedFilters || null,
    currentFilters: filters(),
    totalAll: state.totalAll,
    loaded: state.items.length,
    items: state.items
      .slice()
      .sort((a, b) => (a.doubleLow ?? 1e9) - (b.doubleLow ?? 1e9))
      .map((item) => ({
        code: item.code,
        name: item.name,
        price: item.price,
        premiumPct: item.premiumPct,
        doubleLow: item.doubleLow,
        ytm: item.ytm,
        remainingScale: item.remainingScale,
        remainingYears: item.remainingYears,
        stockCode: item.stockCode,
        stockName: item.stockName,
        volatility: item.volatility,
        rating: item.rating,
        creditScore: item.credit ? item.credit.score : null,
        creditGrade: item.credit ? item.credit.grade : null,
        creditLabel: item.credit ? item.credit.label : null,
        stateOwned: item.stateOwned,
        ownershipLabel: item.ownershipLabel,
        orgForm: item.orgForm,
        controller: item.controller,
        holder: item.holder,
      })),
  });

  function init() {
    if (!$('cbModal')) return;
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
