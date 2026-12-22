'use strict';

// 双低可转债推荐 + 公司财报违约风险评级
(() => {
  const $ = (id) => document.getElementById(id);
  const CACHE_KEY = 'tts-cb-rating-cache-v1';
  const VOL_CACHE_KEY = 'tts-cb-vol-cache-v1';
  const CACHE_TTL = 12 * 3600 * 1000;
  const RATING_RANK = { AAA: 6, 'AA+': 5, AA: 4, 'AA-': 3, 'A+': 2, A: 1 };

  const state = {
    items: [],
    updatedAt: null,
    loading: false,
    selected: null,
    ratings: new Map(),
    queue: [],
    active: 0,
    maxConcurrent: 2,
    vols: new Map(),
    volQueue: [],
    volActive: 0,
    volMaxConcurrent: 3,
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

  function loadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (raw && raw.map && Date.now() - Number(raw.ts || 0) <= CACHE_TTL) {
        for (const [code, data] of Object.entries(raw.map)) {
          if (data && data.grade) state.ratings.set(code, { status: 'done', data });
        }
      }
    } catch {
      /* 忽略缓存读取失败 */
    }
    try {
      const rawVol = JSON.parse(localStorage.getItem(VOL_CACHE_KEY) || 'null');
      if (rawVol && rawVol.map && Date.now() - Number(rawVol.ts || 0) <= CACHE_TTL) {
        for (const [code, data] of Object.entries(rawVol.map)) {
          if (data && Number.isFinite(Number(data.volatility))) {
            state.vols.set(code, { status: 'done', data });
          }
        }
      }
    } catch {
      /* 忽略缓存读取失败 */
    }
  }

  function saveCache() {
    try {
      const map = {};
      for (const [code, entry] of state.ratings) {
        if (entry.status === 'done' && entry.data) map[code] = entry.data;
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), map }));
    } catch {
      /* 忽略缓存写入失败 */
    }
    try {
      const volMap = {};
      for (const [code, entry] of state.vols) {
        if (entry.status === 'done' && entry.data) volMap[code] = entry.data;
      }
      localStorage.setItem(VOL_CACHE_KEY, JSON.stringify({ ts: Date.now(), map: volMap }));
    } catch {
      /* 忽略缓存写入失败 */
    }
  }

  function setHint(text, kind) {
    const el = $('cbHint');
    if (!el) return;
    el.textContent = text;
    el.className = 'cb-hint' + (kind ? ` ${kind}` : '');
  }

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

  function ratingCellHtml(item) {
    const entry = state.ratings.get(item.code);
    if (!entry) {
      return '<button type="button" class="cb-mini" data-act="rate">评估</button>';
    }
    if (entry.status === 'loading') {
      return '<span class="cb-evaluating">评估中…</span>';
    }
    if (entry.status === 'error') {
      return `<button type="button" class="cb-mini error" data-act="rate" title="${escapeHtml(entry.error || '')}">评估失败，重试</button>`;
    }
    const d = entry.data;
    return `<span class="cb-grade ${escapeHtml(d.level)}" title="${escapeHtml(d.label)}">${escapeHtml(
      d.grade
    )}</span><span class="cb-score">${escapeHtml(String(d.score))}分</span><span class="cb-risk-text">${escapeHtml(
      d.label
    )}</span>`;
  }

  function volCellHtml(item) {
    const entry = state.vols.get(item.code);
    if (!entry) return '<span class="cb-muted">—</span>';
    if (entry.status === 'loading') return '<span class="cb-evaluating">…</span>';
    if (entry.status === 'error') {
      return `<span class="cb-muted" title="${escapeHtml(entry.error || '')}">—</span>`;
    }
    return `<span class="cb-vol">${fmtNum(entry.data.volatility, 1)}%</span>`;
  }

  function ytmCellHtml(item) {
    if (item.ytm == null) return '<span class="cb-muted">—</span>';
    const cls = item.ytm < 0 ? 'cb-ytm-neg' : 'cb-ytm-pos';
    return `<span class="${cls}">${fmtPct(item.ytm)}</span>`;
  }

  function rowHtml(item, index) {
    const chg = item.changePct == null ? '' : item.changePct > 0 ? 'up' : item.changePct < 0 ? 'down' : '';
    const chgText = item.changePct == null ? '' : `${item.changePct > 0 ? '+' : ''}${item.changePct.toFixed(2)}%`;
    const ratingTag = item.rating
      ? `<span class="cb-bond-rating">${escapeHtml(item.rating)}</span>`
      : '<span class="muted">—</span>';
    const remaining =
      item.remainingYears != null ? `<span class="cb-remain">余 ${item.remainingYears.toFixed(1)} 年</span>` : '';
    return `<tr data-code="${escapeHtml(item.code)}" class="${state.selected && state.selected.code === item.code ? 'active' : ''}">
      <td class="cb-idx">${index + 1}</td>
      <td class="cb-name-cell">
        <div class="cb-name">${escapeHtml(item.name)}</div>
        <div class="cb-code">${escapeHtml(item.code)} ${remaining}</div>
      </td>
      <td class="num">
        <div class="cb-price">${fmtNum(item.price, 3)}</div>
        <div class="cb-chg ${chg}">${chgText}</div>
      </td>
      <td class="num">${fmtPct(item.premiumPct)}</td>
      <td class="num"><b class="cb-dl">${fmtNum(item.doubleLow)}</b></td>
      <td class="num cb-ytm-cell">${ytmCellHtml(item)}</td>
      <td class="cb-stock-cell">
        <div>${escapeHtml(item.stockName || '—')}</div>
        <div class="cb-code">${escapeHtml(item.stockCode || '')}</div>
      </td>
      <td class="num cb-vol-cell" data-vol="${escapeHtml(item.code)}">${volCellHtml(item)}</td>
      <td>${ratingTag}</td>
      <td class="cb-credit-cell" data-credit="${escapeHtml(item.code)}">${ratingCellHtml(item)}</td>
      <td class="cb-actions">
        <button type="button" class="cb-mini" data-act="rate">评估</button>
        <button type="button" class="cb-mini" data-act="stock">看K线</button>
      </td>
    </tr>`;
  }

  function renderTable() {
    const body = $('cbBody');
    if (!body) return;
    const list = filteredItems();
    const shown = list.slice(0, 80);
    body.innerHTML = shown.map((item, i) => rowHtml(item, i)).join('');
    const countEl = $('cbCount');
    if (countEl) {
      countEl.textContent = `符合条件 ${list.length} 只${list.length > shown.length ? `（显示前 ${shown.length} 只）` : ''}`;
    }
    const empty = $('cbEmpty');
    if (empty) empty.classList.toggle('hidden', shown.length > 0);
    autoEvaluate(shown.slice(0, 8));
    autoEvaluateVol(shown.slice(0, 12));
    if (state.selected) {
      const still = shown.find((x) => x.code === state.selected.code);
      if (!still) {
        state.selected = null;
        const detail = $('cbDetail');
        if (detail) detail.classList.add('hidden');
      }
    }
  }

  function updateRow(code) {
    const row = document.querySelector(`#cbBody tr[data-code="${code}"]`);
    if (!row) return;
    const cell = row.querySelector('.cb-credit-cell');
    const item = state.items.find((x) => x.code === code);
    if (cell && item) cell.innerHTML = ratingCellHtml(item);
  }

  function autoEvaluate(items) {
    for (const item of items) {
      const entry = state.ratings.get(item.code);
      if (entry && (entry.status === 'done' || entry.status === 'loading')) continue;
      if (!item.stockCode) continue;
      enqueueRating(item);
    }
  }

  function enqueueRating(item, { openDetail = false } = {}) {
    if (!item || !item.stockCode) return;
    const existing = state.ratings.get(item.code);
    if (existing && existing.status === 'done') {
      if (openDetail) showDetail(item);
      return;
    }
    if (existing && existing.status === 'loading') {
      if (openDetail) {
        state.selected = item;
        showDetail(item);
      }
      return;
    }
    state.ratings.set(item.code, { status: 'loading' });
    state.queue.push({ item, openDetail });
    updateRow(item.code);
    if (openDetail) {
      state.selected = item;
      showDetail(item);
    }
    pump();
  }

  function pump() {
    while (state.active < state.maxConcurrent && state.queue.length) {
      const job = state.queue.shift();
      state.active++;
      (async () => {
        try {
          const res = await window.api.cbRating(job.item.stockCode, job.item.rating, job.item.remainingYears);
          if (res && res.ok && res.data) {
            state.ratings.set(job.item.code, { status: 'done', data: res.data });
            saveCache();
          } else {
            state.ratings.set(job.item.code, {
              status: 'error',
              error: (res && res.error) || '财报数据获取失败',
            });
          }
        } catch (e) {
          state.ratings.set(job.item.code, {
            status: 'error',
            error: (e && e.message) || '财报数据获取失败',
          });
        } finally {
          state.active--;
          updateRow(job.item.code);
          if (state.selected && state.selected.code === job.item.code) showDetail(job.item);
          pump();
        }
      })();
    }
  }

  function autoEvaluateVol(items) {
    for (const item of items) {
      if (!item.stockCode) continue;
      const entry = state.vols.get(item.code);
      if (entry && (entry.status === 'done' || entry.status === 'loading')) continue;
      enqueueVol(item);
    }
  }

  function ensureVol(item) {
    if (!item || !item.stockCode) return;
    const entry = state.vols.get(item.code);
    if (entry && (entry.status === 'done' || entry.status === 'loading')) return;
    enqueueVol(item);
  }

  function enqueueVol(item) {
    if (!item || !item.stockCode) return;
    const entry = state.vols.get(item.code);
    if (entry && (entry.status === 'done' || entry.status === 'loading')) return;
    state.vols.set(item.code, { status: 'loading' });
    state.volQueue.push(item);
    updateVolRow(item.code);
    pumpVol();
  }

  function pumpVol() {
    while (state.volActive < state.volMaxConcurrent && state.volQueue.length) {
      const item = state.volQueue.shift();
      state.volActive++;
      (async () => {
        try {
          const res = await window.api.cbVolatility(item.stockCode);
          if (res && res.ok && res.data) {
            state.vols.set(item.code, { status: 'done', data: res.data });
            saveCache();
          } else {
            state.vols.set(item.code, {
              status: 'error',
              error: (res && res.error) || '正股波动率获取失败',
            });
          }
        } catch (e) {
          state.vols.set(item.code, {
            status: 'error',
            error: (e && e.message) || '正股波动率获取失败',
          });
        } finally {
          state.volActive--;
          updateVolRow(item.code);
          if (state.selected && state.selected.code === item.code) showDetail(item);
          pumpVol();
        }
      })();
    }
  }

  function updateVolRow(code) {
    const row = document.querySelector(`#cbBody tr[data-code="${code}"]`);
    if (!row) return;
    const cell = row.querySelector('.cb-vol-cell');
    const item = state.items.find((x) => x.code === code);
    if (cell && item) cell.innerHTML = volCellHtml(item);
  }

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
    ensureVol(item);
    const entry = state.ratings.get(item.code);
    const volEntry = state.vols.get(item.code);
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

    if (!entry) {
      box.innerHTML = `${head}<div class="cb-detail-loading">正在获取公司最新财报并评估违约风险…</div>`;
      enqueueRating(item);
      return;
    }
    if (entry.status === 'loading') {
      box.innerHTML = `${head}<div class="cb-detail-loading"><div class="spinner"></div>正在获取公司最新财报并评估违约风险…</div>`;
      return;
    }
    if (entry.status === 'error') {
      box.innerHTML = `${head}<div class="cb-detail-error">${escapeHtml(
        entry.error || '财报数据获取失败'
      )} <button type="button" class="cb-mini" data-act="retry">重试</button></div>`;
      return;
    }

    const d = entry.data;
    const f = d.financials || {};
    const volText =
      volEntry && volEntry.status === 'done'
        ? `${fmtNum(volEntry.data.volatility, 1)}%（${volEntry.data.days || 60}日）`
        : volEntry && volEntry.status === 'loading'
        ? '加载中…'
        : '—';
    const metrics = [
      ['到期收益率（YTM）', item.ytm == null ? '—' : fmtPct(item.ytm)],
      ['正股年化波动率', volText],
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
        <div class="cb-detail-note">到期收益率按到期赎回价（含最后一期利息）估算，未考虑提前强赎/回售；正股波动率为近 60 个交易日年化历史波动率。评级由公开财报指标模型计算，仅用于辅助判断公司偿债能力，不等同于评级机构结论，也不构成投资建议。</div>
      </div>`;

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
    const retryBtn = box.querySelector('[data-act="retry"]');
    if (retryBtn) retryBtn.addEventListener('click', () => enqueueRating(item, { openDetail: true }));
  }

  async function loadList() {
    if (state.loading) return;
    state.loading = true;
    setHint('正在加载可转债行情与评级数据…', 'loading');
    try {
      const res = await window.api.cbList();
      if (!res || !res.ok) throw new Error((res && res.error) || '可转债数据获取失败');
      state.items = Array.isArray(res.data?.items) ? res.data.items : [];
      state.updatedAt = res.data?.updatedAt || null;
      const time = state.updatedAt ? new Date(state.updatedAt).toLocaleString('zh-CN') : '';
      setHint(`共 ${state.items.length} 只可转债，按双低值从低到高排序${time ? ` · 更新于 ${time}` : ''}。`, 'ok');
      renderTable();
    } catch (e) {
      setHint((e && e.message) || '可转债数据获取失败，请检查网络后重试', 'error');
    } finally {
      state.loading = false;
    }
  }

  function openModal() {
    const modal = $('cbModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    if (!state.inited) {
      state.inited = true;
      loadCache();
    }
    if (!state.items.length) loadList();
    else renderTable();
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
    if (refreshBtn) refreshBtn.addEventListener('click', () => {
      state.items = [];
      state.selected = null;
      const detail = $('cbDetail');
      if (detail) detail.classList.add('hidden');
      loadList();
    });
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
      if (el) el.addEventListener('change', renderTable);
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
        if (act === 'rate') {
          state.ratings.delete(item.code);
          enqueueRating(item, { openDetail: true });
          return;
        }
        // 点击整行：选中并展示详情（必要时触发评估）
        state.selected = item;
        document.querySelectorAll('#cbBody tr.active').forEach((tr) => tr.classList.remove('active'));
        row.classList.add('active');
        ensureVol(item);
        showDetail(item);
      });
    }
  }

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
