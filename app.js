(() => {
  'use strict';

  const LC = window.LightweightCharts;
  const $ = (id) => document.getElementById(id);

  const COLORS = {
    bg: '#11161f',
    grid: 'rgba(30, 39, 53, 0.55)',
    border: '#1e2735',
    text: '#7f8da0',
    up: '#e5484d',
    down: '#1fa97a',
    buy: '#ff5b5b',
    sell: '#1fc98d',
    amber: '#f0b90b',
    blue: '#4c8dff',
    volumeUp: 'rgba(229, 72, 77, 0.34)',
    volumeDown: 'rgba(31, 169, 122, 0.34)',
  };

  const state = {
    data: null,
    view: 'daily',
    mainChart: null,
    subChart: null,
    mainSeries: [],
    subSeries: [],
    lockSync: false,
    loadSeq: 0,
    suggestSeq: 0,
    suggestions: [],
    suggestQuery: '',
    activeSuggestion: -1,
    retry: null,
  };

  // ---------- 工具函数 ----------
  const escapeHtml = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fmtPrice = (v) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const digits = Math.abs(n) < 10 ? 3 : 2;
    return n.toFixed(digits);
  };

  const fmtNum = (v, digits = 2) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    return Number(v).toFixed(digits);
  };

  const fmtSigned = (v, digits = 2) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(digits)}`;
  };

  const pricePrecision = (price) => {
    const n = Math.abs(Number(price) || 0);
    return n < 10 ? 3 : 2;
  };

  const codeWithSuffix = (stock) => {
    const { code, symbol } = stock;
    if (symbol.startsWith('sh')) return `${code}.SH`;
    if (symbol.startsWith('sz')) return `${code}.SZ`;
    return `${code}.HK`;
  };

  // ---------- 图表初始化 ----------
  function chartOptions(isSub) {
    return {
      autoSize: true,
      layout: {
        background: { type: LC.ColorType.Solid, color: COLORS.bg },
        textColor: COLORS.text,
        fontFamily: '"Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: COLORS.grid },
        horzLines: { color: COLORS.grid },
      },
      rightPriceScale: {
        borderColor: COLORS.border,
        scaleMargins: isSub ? { top: 0.12, bottom: 0.12 } : { top: 0.06, bottom: 0.06 },
      },
      timeScale: {
        borderColor: COLORS.border,
        rightOffset: 4,
        barSpacing: 7,
        minBarSpacing: 0.6,
        lockVisibleTimeRangeOnResize: true,
      },
      crosshair: {
        mode: LC.CrosshairMode.Normal,
        vertLine: { color: 'rgba(140,160,190,0.35)', width: 1, style: LC.LineStyle.Dashed, labelBackgroundColor: '#253247' },
        horzLine: { color: 'rgba(140,160,190,0.35)', width: 1, style: LC.LineStyle.Dashed, labelBackgroundColor: '#253247' },
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      localization: { locale: 'zh-CN' },
    };
  }

  function createCharts() {
    state.mainChart = LC.createChart($('mainChart'), chartOptions(false));
    state.subChart = LC.createChart($('subChart'), chartOptions(true));

    const link = (src, dst) => {
      src.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (!range || state.lockSync) return;
        state.lockSync = true;
        try {
          dst.timeScale().setVisibleLogicalRange(range);
        } catch (_) {
          /* 忽略范围越界 */
        }
        state.lockSync = false;
      });
    };
    link(state.mainChart, state.subChart);
    link(state.subChart, state.mainChart);
  }

  function clearSeries() {
    for (const s of state.mainSeries) {
      try { state.mainChart.removeSeries(s); } catch (_) { /* ignore */ }
    }
    for (const s of state.subSeries) {
      try { state.subChart.removeSeries(s); } catch (_) { /* ignore */ }
    }
    state.mainSeries = [];
    state.subSeries = [];
  }

  function setLogicalRange(from, to) {
    state.lockSync = true;
    try {
      state.mainChart.timeScale().setVisibleLogicalRange({ from, to });
    } catch (_) { /* ignore */ }
    try {
      state.subChart.timeScale().setVisibleLogicalRange({ from, to });
    } catch (_) { /* ignore */ }
    state.lockSync = false;
  }

  // ---------- 序列构建 ----------
  function addCandles(chart, bars, precision) {
    const s = chart.addCandlestickSeries({
      upColor: COLORS.up,
      downColor: COLORS.down,
      borderVisible: false,
      wickUpColor: COLORS.up,
      wickDownColor: COLORS.down,
      priceFormat: { type: 'price', precision, minMove: Math.pow(10, -precision) },
    });
    s.setData(bars.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
    return s;
  }

  function addVolume(chart, bars) {
    const s = chart.addHistogramSeries({
      priceScaleId: '',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });
    s.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    s.setData(
      bars.map((b) => ({
        time: b.t,
        value: b.v,
        color: b.c >= b.o ? COLORS.volumeUp : COLORS.volumeDown,
      }))
    );
    return s;
  }

  function mapToWeeklyBar(date, weekly) {
    let lo = 0;
    let hi = weekly.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (weekly[mid].t >= date) {
        ans = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (ans < 0) ans = weekly.length - 1;
    return weekly[ans].t;
  }

  function buildMarkers(signals, bars, view) {
    const markers = signals.map((s) => {
      let time = s.date;
      if (view === 'weekly') time = mapToWeeklyBar(s.date, bars);
      const isBuy = s.type === 'buy';
      let text = isBuy ? '买' : '卖';
      if (!isBuy && s.kind === 'stop') text = '止损';
      else if (!isBuy && s.kind === 'trend') text = '离场';
      return {
        time,
        position: isBuy ? 'belowBar' : 'aboveBar',
        color: isBuy ? COLORS.buy : COLORS.sell,
        shape: isBuy ? 'arrowUp' : 'arrowDown',
        text,
        size: 1,
      };
    });
    markers.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    return markers;
  }

  function subLegendHtml(items) {
    return items
      .map((it) => `<span><i class="dot ${it.cls}"></i>${it.label} <b style="color:#b6c2d1;font-family:var(--mono);font-weight:600">${it.value}</b></span>`)
      .join('');
  }

  // ---------- 视图渲染 ----------
  function renderView(view) {
    const d = state.data;
    if (!d) return;
    state.view = view;
    updateViewSwitch();
    clearSeries();

    const precision = pricePrecision(d.quote.price);
    const signals = d.analysis.signals;
    let barsCount;

    if (view === 'daily') {
      const bars = d.daily;
      barsCount = bars.length;

      const candle = addCandles(state.mainChart, bars, precision);
      state.mainSeries.push(candle);
      state.mainSeries.push(addVolume(state.mainChart, bars));
      candle.setMarkers(buildMarkers(signals, bars, 'daily'));

      // 副图：日线 Stochastic %K / %D
      const stoch = d.analysis.dailyStoch;
      const toLine = (arr) => arr.map((v, i) => (v == null ? { time: bars[i].t } : { time: bars[i].t, value: v }));
      const clampProvider = () => ({ priceRange: { minValue: 0, maxValue: 100 } });
      const kSeries = state.subChart.addLineSeries({
        color: COLORS.amber,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
        autoscaleInfoProvider: clampProvider,
      });
      kSeries.setData(toLine(stoch.k));
      kSeries.createPriceLine({ price: 30, color: 'rgba(76,141,255,0.6)', lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: false });
      kSeries.createPriceLine({ price: 50, color: 'rgba(127,141,160,0.25)', lineWidth: 1, lineStyle: LC.LineStyle.Dotted, axisLabelVisible: false });
      kSeries.createPriceLine({ price: 70, color: 'rgba(240,185,11,0.6)', lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: false });

      const dSeries = state.subChart.addLineSeries({
        color: COLORS.blue,
        lineWidth: 1.5,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
        autoscaleInfoProvider: clampProvider,
      });
      dSeries.setData(toLine(stoch.d));
      state.subSeries.push(kSeries, dSeries);

      $('mainTitle').textContent = '日K线';
      $('mainSubtitle').textContent = `前复权 · ${bars[0].t} ~ ${bars[bars.length - 1].t} · ${bars.length} 根`;
      $('subTitle').textContent = '日线 Stochastic (14,3,3) · 超卖 30 / 超买 70';
      const lastK = [...stoch.k].reverse().find((v) => v != null);
      const lastD = [...stoch.d].reverse().find((v) => v != null);
      $('subLegend').innerHTML = subLegendHtml([
        { cls: 'k', label: '%K', value: fmtNum(lastK, 1) },
        { cls: 'd', label: '%D', value: fmtNum(lastD, 1) },
      ]);
    } else {
      const bars = d.weekly;
      barsCount = bars.length;

      const candle = addCandles(state.mainChart, bars, precision);
      state.mainSeries.push(candle);
      state.mainSeries.push(addVolume(state.mainChart, bars));
      candle.setMarkers(buildMarkers(signals, bars, 'weekly'));

      // 副图：周线 MACD 柱 + DIF / DEA
      const m = d.analysis.weeklyMacd;
      const histSeries = state.subChart.addHistogramSeries({
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      histSeries.setData(
        bars.map((b, i) => ({
          time: b.t,
          value: m.hist[i],
          color: m.hist[i] >= 0 ? 'rgba(229,72,77,0.62)' : 'rgba(31,169,122,0.62)',
        }))
      );
      const difSeries = state.subChart.addLineSeries({
        color: COLORS.amber,
        lineWidth: 1.5,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      });
      difSeries.setData(bars.map((b, i) => ({ time: b.t, value: m.dif[i] })));
      const deaSeries = state.subChart.addLineSeries({
        color: COLORS.blue,
        lineWidth: 1.5,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      });
      deaSeries.setData(bars.map((b, i) => ({ time: b.t, value: m.dea[i] })));
      state.subSeries.push(histSeries, difSeries, deaSeries);

      $('mainTitle').textContent = '周K线';
      $('mainSubtitle').textContent = `前复权 · ${bars[0].t} ~ ${bars[bars.length - 1].t} · ${bars.length} 根`;
      $('subTitle').textContent = '周线 MACD (12,26,9) · 市场潮汐';
      const ws = d.analysis.weeklyStatus;
      $('subLegend').innerHTML = subLegendHtml([
        { cls: 'dif', label: 'DIF', value: fmtNum(ws.dif) },
        { cls: 'dea', label: 'DEA', value: fmtNum(ws.dea) },
        { cls: 'hist', label: '柱', value: fmtNum(ws.hist) },
      ]);
    }

    const visibleBars = view === 'daily' ? 260 : 200;
    const from = Math.max(0, barsCount - visibleBars);
    const to = barsCount - 1 + 4;
    // 等待一帧确保图表已完成数据布局
    requestAnimationFrame(() => setLogicalRange(from, to));
  }

  function updateViewSwitch() {
    document.querySelectorAll('#viewSwitch button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === state.view);
    });
  }

  // ---------- 顶部与侧栏 ----------
  function renderStockHeader() {
    const d = state.data;
    const q = d.quote;
    $('stockName').textContent = d.stock.name;
    $('stockCode').textContent = codeWithSuffix(d.stock);
    $('marketTag').textContent = d.stock.market;
    $('marketTag').classList.remove('hidden');

    $('priceValue').textContent = fmtPrice(q.price);
    const change = q.price - q.prevClose;
    const changeEl = $('priceChange');
    changeEl.textContent = `${fmtSigned(change)}  ${fmtSigned(q.changePct)}%`;
    changeEl.className = 'change ' + (change > 0 ? 'up' : change < 0 ? 'down' : 'flat');
    $('priceValue').style.color = change > 0 ? '#ff7b7e' : change < 0 ? '#3bd3a6' : 'var(--text)';
    $('dataDate').textContent = `行情日期 ${q.date}`;

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.code === d.stock.code);
    });
    document.title = `${d.stock.name} ${codeWithSuffix(d.stock)} · 三重过滤网`;
  }

  function renderScreen1(ws, st) {
    const pill = $('tidePill');
    if (st.tide === 1) {
      pill.textContent = '多头';
      pill.className = 'pill bull';
    } else if (st.tide === -1) {
      pill.textContent = '空头';
      pill.className = 'pill bear';
    } else {
      pill.textContent = '数据不足';
      pill.className = 'pill neutral';
    }
    const rising = ws.histPrev != null && ws.hist > ws.histPrev;
    const falling = ws.histPrev != null && ws.hist < ws.histPrev;
    const slopeClass = rising ? 'up' : falling ? 'down' : '';
    const slopeText = rising ? '向上 ↑' : falling ? '向下 ↓' : '走平';
    $('tideDetail').innerHTML =
      `周线 MACD(12,26,9) 柱：<b>${fmtNum(ws.hist)}</b>（前值 <b>${fmtNum(ws.histPrev)}</b>，斜率 <span class="${slopeClass}">${slopeText}</span>）` +
      `<br>DIF <b>${fmtNum(ws.dif)}</b> · DEA <b>${fmtNum(ws.dea)}</b> · 周线日期 ${escapeHtml(ws.date)}`;
  }

  function renderScreen2(a, st) {
    const pill = $('oscPill');
    const zoneMap = { oversold: ['超卖', 'oversold'], overbought: ['超买', 'overbought'], neutral: ['中性', 'neutral'], unknown: ['—', 'neutral'] };
    const [zoneLabel, zoneCls] = zoneMap[st.zone] || zoneMap.unknown;
    pill.textContent = zoneLabel;
    pill.className = `pill ${zoneCls}`;

    let turnHtml = '走平';
    if (st.turnedUp) turnHtml = '<span class="up">拐头向上 ↑</span>';
    else if (st.turnedDown) turnHtml = '<span class="down">回落 ↓</span>';
    const armedTag = a.armed ? ' · <span class="up">第二屏就绪</span>' : '';
    $('oscDetail').innerHTML =
      `Stochastic(14,3,3)：%K <b>${fmtNum(st.k, 1)}</b> · %D <b>${fmtNum(st.d, 1)}</b> · ${turnHtml}${armedTag}`;
    $('oscMarker').style.left = `${Math.max(0, Math.min(100, st.k == null ? 50 : st.k))}%`;
  }

  function renderScreen3(a, st) {
    const pill = $('entryPill');
    const detail = $('entryDetail');
    if (a.openPosition) {
      pill.textContent = '持仓中';
      pill.className = 'pill bull';
      const p = a.openPosition;
      const pnlCls = p.pnlPct >= 0 ? 'up' : 'down';
      detail.innerHTML =
        `${escapeHtml(p.entryDate)} 买入 @ <b>${fmtPrice(p.entryPrice)}</b> · 浮动 <span class="${pnlCls}">${fmtSigned(p.pnlPct)}%</span>` +
        `<br>止损位 <b>${fmtPrice(p.stop)}</b>（2×ATR）· 持有 ${p.bars} 个交易日`;
    } else if (a.armed) {
      pill.textContent = a.armed.triggeredToday ? '今日就绪' : '待触发';
      pill.className = 'pill ready';
      detail.innerHTML =
        `第三屏触发价：突破 <b>${fmtPrice(st.breakoutLevel)}</b> 挂买入止损单` +
        `<br>今日最高 <b>${fmtPrice(st.todayHigh)}</b> / 前日最高 <b>${fmtPrice(st.prevHigh)}</b> · 止损参考 <b>${fmtPrice(st.stopRef)}</b>`;
    } else {
      pill.textContent = st.tide !== 1 ? '未激活' : '等待中';
      pill.className = 'pill neutral';
      detail.innerHTML =
        `今日最高 <b>${fmtPrice(st.todayHigh)}</b> / 前日最高 <b>${fmtPrice(st.prevHigh)}</b>（${st.todayHighBreak ? '已突破' : '未突破'}）` +
        `<br>${st.tide !== 1 ? '第一屏未通过，不交易' : '等待第二屏超卖拐头'}`;
    }
  }

  function renderSignalList(a) {
    const list = $('signalList');
    const stats = a.stats;
    $('statsText').textContent = stats.closedTrades
      ? `${stats.closedTrades} 笔 · 胜率 ${stats.winRate}% · 累计 ${fmtSigned(stats.totalPnlPct)}%`
      : '暂无完整交易';

    if (!a.signals.length) {
      list.innerHTML = '<div class="signal-empty">当前数据区间内没有出现完整的三重过滤网买卖信号。</div>';
      return;
    }
    const recent = a.signals
      .slice()
      .reverse()
      .slice(0, 40)
      .map((s) => {
        const label = s.type === 'buy' ? '买点' : '卖点';
        return (
          `<button class="signal-row" data-date="${s.date}" data-index="${s.index}">` +
          `<div class="signal-row-top">` +
          `<span class="sig-date">${s.date}</span>` +
          `<span class="sig-badge ${s.type}">${label}</span>` +
          `<span class="sig-price">${fmtPrice(s.price)}</span>` +
          `</div>` +
          `<div class="sig-reason">${escapeHtml(s.reason)}</div>` +
          `</button>`
        );
      })
      .join('');
    list.innerHTML = recent;
    list.querySelectorAll('.signal-row').forEach((row) => {
      row.addEventListener('click', () => focusSignal(Number(row.dataset.index)));
    });
  }

  function updateSidebar() {
    const d = state.data;
    if (!d) return;
    const a = d.analysis;
    const st = a.status;
    const ws = a.weeklyStatus;

    $('asOfDate').textContent = `截至 ${st.date}`;
    const banner = $('adviceBanner');
    banner.textContent = st.advice;
    banner.className =
      'advice-banner ' + (a.openPosition ? 'holding' : st.tide === -1 ? 'bear' : a.armed ? 'ready' : 'wait');

    renderScreen1(ws, st);
    renderScreen2(a, st);
    renderScreen3(a, st);
    renderSignalList(a);
  }

  function focusSignal(index) {
    const d = state.data;
    if (!d) return;
    if (state.view !== 'daily') renderView('daily');
    const total = d.daily.length;
    const from = Math.max(0, index - 65);
    const to = Math.min(total - 1, index + 65);
    requestAnimationFrame(() => setLogicalRange(from, to));
    if (window.matchMedia('(max-width: 820px)').matches) {
      const panel = document.querySelector('.chart-panel');
      if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // ---------- 覆盖层 ----------
  function showLoading(show) {
    $('loadingOverlay').classList.toggle('hidden', !show);
  }
  function showError(message) {
    $('errorText').textContent = message || '加载失败';
    $('errorOverlay').classList.remove('hidden');
  }
  function hideError() {
    $('errorOverlay').classList.add('hidden');
  }
  function setSearchBusy(busy) {
    $('searchBtn').disabled = busy;
  }

  // ---------- 搜索 ----------
  function hideSuggestions() {
    $('suggestions').classList.add('hidden');
    state.activeSuggestion = -1;
  }

  function renderSuggestions(list, query, errorMsg) {
    const box = $('suggestions');
    state.suggestions = list;
    state.suggestQuery = query;
    state.activeSuggestion = -1;
    if (!list.length) {
      box.innerHTML = `<div class="suggestion-empty">${escapeHtml(errorMsg || '未找到匹配的股票（支持沪深 A 股与港股）')}</div>`;
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = list
      .map(
        (c, i) =>
          `<button class="suggestion-item" data-idx="${i}">` +
          `<span class="s-name">${escapeHtml(c.name)}</span>` +
          `<span class="s-code">${escapeHtml(c.code)}</span>` +
          `<span class="s-market">${escapeHtml(c.market)}</span>` +
          `</button>`
      )
      .join('');
    box.classList.remove('hidden');
    box.querySelectorAll('.suggestion-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = state.suggestions[Number(btn.dataset.idx)];
        if (c) {
          $('searchInput').value = c.code;
          loadStock(c);
        }
      });
    });
  }

  let suggestTimer = null;
  function onInputChange() {
    const q = $('searchInput').value.trim();
    clearTimeout(suggestTimer);
    if (!q) {
      hideSuggestions();
      return;
    }
    suggestTimer = setTimeout(async () => {
      const seq = ++state.suggestSeq;
      const res = await window.api.search(q);
      if (seq !== state.suggestSeq) return;
      if (document.activeElement !== $('searchInput')) return;
      if (res && res.ok) renderSuggestions(res.data, q, null);
      else renderSuggestions([], q, (res && res.error) || '搜索失败');
    }, 260);
  }

  function moveSuggestion(delta) {
    const box = $('suggestions');
    if (box.classList.contains('hidden') || !state.suggestions.length) return;
    state.activeSuggestion = (state.activeSuggestion + delta + state.suggestions.length) % state.suggestions.length;
    box.querySelectorAll('.suggestion-item').forEach((btn, i) => {
      btn.classList.toggle('active', i === state.activeSuggestion);
    });
  }

  async function doSearch(explicitQuery) {
    const input = $('searchInput');
    const q = (explicitQuery != null ? explicitQuery : input.value).trim();
    if (!q) {
      input.focus();
      return;
    }
    if (explicitQuery != null) input.value = explicitQuery;
    if (state.activeSuggestion >= 0 && state.suggestQuery === q && state.suggestions[state.activeSuggestion]) {
      const chosen = state.suggestions[state.activeSuggestion];
      hideSuggestions();
      loadStock(chosen);
      return;
    }
    if (state.suggestQuery === q && state.suggestions.length) {
      const chosen = state.suggestions[0];
      hideSuggestions();
      loadStock(chosen);
      return;
    }
    hideSuggestions();
    setSearchBusy(true);
    const res = await window.api.search(q);
    setSearchBusy(false);
    if (!res || !res.ok) {
      state.retry = () => doSearch(q);
      showError((res && res.error) || '搜索失败');
      return;
    }
    if (!res.data.length) {
      renderSuggestions([], q, '未找到匹配的股票（支持沪深 A 股与港股）');
      return;
    }
    loadStock(res.data[0]);
  }

  // ---------- 加载数据 ----------
  async function loadStock(input) {
    const seq = ++state.loadSeq;
    hideSuggestions();
    hideError();
    showLoading(true);
    setSearchBusy(true);
    const res = await window.api.load(input);
    if (seq !== state.loadSeq) return;
    setSearchBusy(false);
    showLoading(false);
    if (!res || !res.ok) {
      state.retry = () => loadStock(input);
      showError((res && res.error) || '加载失败，请稍后重试');
      window.__appReady = true;
      return;
    }
    state.data = res.data;
    renderStockHeader();
    renderView(state.view);
    updateSidebar();
    window.dispatchEvent(new CustomEvent('stockchange', { detail: res.data.stock }));
    window.__appReady = true;
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    $('searchBtn').addEventListener('click', () => doSearch());
    $('searchInput').addEventListener('input', onInputChange);
    $('searchInput').addEventListener('focus', () => {
      if ($('searchInput').value.trim() && state.suggestions.length) $('suggestions').classList.remove('hidden');
    });
    $('searchInput').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveSuggestion(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveSuggestion(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        doSearch();
      } else if (e.key === 'Escape') {
        hideSuggestions();
      }
    });
    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('.search-area')) hideSuggestions();
    });

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        doSearch(chip.dataset.code);
      });
    });

    document.querySelectorAll('#viewSwitch button').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state.data || btn.dataset.view === state.view) return;
        renderView(btn.dataset.view);
      });
    });

    $('retryBtn').addEventListener('click', () => {
      hideError();
      if (typeof state.retry === 'function') state.retry();
    });
  }

  // ---------- 启动 ----------
  function init() {
    createCharts();
    bindEvents();
    const params = new URLSearchParams(location.search);
    if (params.get('view') === 'weekly') state.view = 'weekly';
    updateViewSwitch();
    const stockParam = params.get('stock');
    if (stockParam) {
      $('searchInput').value = stockParam;
      loadStock(stockParam);
    } else {
      loadStock({ code: '600519', name: '贵州茅台', symbol: 'sh600519', market: '沪A' });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
