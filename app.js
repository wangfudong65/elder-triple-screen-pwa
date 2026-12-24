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

  const SETTINGS_KEY = 'tts-indicator-settings';
  const RISK_KEY = 'tts-risk-settings';
  const PARAM_KEYS = [
    'weeklyFast', 'weeklySlow', 'weeklySignal',
    'stochPeriod', 'stochK', 'stochD',
    'oversold', 'overbought', 'entryWindow',
    'atrPeriod', 'atrMult', 'emaPeriod',
    'forceShort', 'forceLong',
  ];
  const DEFAULT_SETTINGS = {
    weeklyFast: 12, weeklySlow: 26, weeklySignal: 9,
    stochPeriod: 14, stochK: 3, stochD: 3,
    oversold: 30, overbought: 70, entryWindow: 5,
    atrPeriod: 14, atrMult: 2, emaPeriod: 13,
    forceShort: 2, forceLong: 13,
    showEma: true, subIndicator: 'stochastic',
  };
  const SETTING_RULES = {
    weeklyFast: [2, 60], weeklySlow: [5, 120], weeklySignal: [2, 30],
    stochPeriod: [2, 60], stochK: [1, 20], stochD: [1, 20],
    oversold: [5, 45], overbought: [55, 95], entryWindow: [1, 30],
    atrPeriod: [2, 60], atrMult: [0.5, 6], emaPeriod: [2, 60],
    forceShort: [1, 20], forceLong: [5, 60],
  };
  const SUB_INDICATORS = ['stochastic', 'force', 'elderray', 'impulse'];
  const DEFAULT_RISK = { capital: 100000, riskPct: 2 };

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
    settings: null,
    currentInput: null,
    assetType: 'all',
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

  const fmtCompact = (v) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const abs = Math.abs(n);
    if (abs >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${(n / 1e4).toFixed(1)}万`;
    return n.toFixed(0);
  };

  const fmtSignedCompact = (v) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const s = fmtCompact(n);
    return n > 0 ? `+${s}` : s;
  };

  const fmtInput = (v) => {
    if (v == null || !Number.isFinite(Number(v))) return '';
    return String(Math.round(Number(v) * 1000) / 1000);
  };

  // ---------- 指标设置与仓位参数 ----------
  function clampSetting(key, value) {
    const [min, max] = SETTING_RULES[key] || [0, 1e9];
    let n = Number(value);
    if (!Number.isFinite(n)) n = DEFAULT_SETTINGS[key];
    n = key === 'atrMult' ? Math.round(n * 10) / 10 : Math.round(n);
    return Math.min(max, Math.max(min, n));
  }

  function normalizeSettings(src = {}) {
    const out = { ...DEFAULT_SETTINGS };
    for (const key of PARAM_KEYS) out[key] = clampSetting(key, src[key]);
    if (out.weeklyFast >= out.weeklySlow) {
      out.weeklyFast = Math.max(2, out.weeklySlow - 1);
      if (out.weeklyFast >= out.weeklySlow) out.weeklySlow = Math.min(120, out.weeklyFast + 1);
    }
    if (out.oversold >= out.overbought) {
      out.oversold = 30;
      out.overbought = 70;
    }
    if (out.forceShort >= out.forceLong) out.forceShort = Math.max(1, out.forceLong - 1);
    out.showEma = src.showEma !== false;
    out.subIndicator = SUB_INDICATORS.includes(src.subIndicator) ? src.subIndicator : 'stochastic';
    return out;
  }

  function loadSettings() {
    let raw = {};
    try {
      raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    } catch (_) {
      raw = {};
    }
    return normalizeSettings(raw || {});
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (_) {
      /* 忽略隐私模式下的存储错误 */
    }
  }

  function paramsFromSettings(settings = state.settings) {
    const out = {};
    for (const key of PARAM_KEYS) out[key] = settings[key];
    return out;
  }

  function fillSettingsForm() {
    const s = state.settings || DEFAULT_SETTINGS;
    const map = {
      setWeeklyFast: 'weeklyFast',
      setWeeklySlow: 'weeklySlow',
      setWeeklySignal: 'weeklySignal',
      setStochPeriod: 'stochPeriod',
      setStochK: 'stochK',
      setStochD: 'stochD',
      setOversold: 'oversold',
      setOverbought: 'overbought',
      setEntryWindow: 'entryWindow',
      setAtrPeriod: 'atrPeriod',
      setAtrMult: 'atrMult',
      setEmaPeriod: 'emaPeriod',
      setForceShort: 'forceShort',
      setForceLong: 'forceLong',
    };
    for (const [id, key] of Object.entries(map)) {
      const el = $(id);
      if (el) el.value = s[key];
    }
    const showEma = $('setShowEma');
    if (showEma) showEma.checked = !!s.showEma;
    const sub = $('setSubIndicator');
    if (sub) sub.value = s.subIndicator;
  }

  function readSettingsForm() {
    const src = { ...(state.settings || DEFAULT_SETTINGS) };
    const map = {
      setWeeklyFast: 'weeklyFast',
      setWeeklySlow: 'weeklySlow',
      setWeeklySignal: 'weeklySignal',
      setStochPeriod: 'stochPeriod',
      setStochK: 'stochK',
      setStochD: 'stochD',
      setOversold: 'oversold',
      setOverbought: 'overbought',
      setEntryWindow: 'entryWindow',
      setAtrPeriod: 'atrPeriod',
      setAtrMult: 'atrMult',
      setEmaPeriod: 'emaPeriod',
      setForceShort: 'forceShort',
      setForceLong: 'forceLong',
    };
    for (const [id, key] of Object.entries(map)) {
      const el = $(id);
      if (el) src[key] = el.value;
    }
    const showEma = $('setShowEma');
    if (showEma) src.showEma = showEma.checked;
    const sub = $('setSubIndicator');
    if (sub) src.subIndicator = sub.value;
    return normalizeSettings(src);
  }

  function setSettingsHint(text, kind) {
    const el = $('settingsHint');
    if (!el) return;
    el.textContent = text;
    el.className = 'settings-hint' + (kind ? ` ${kind}` : '');
  }

  function loadRisk() {
    let raw = {};
    try {
      raw = JSON.parse(localStorage.getItem(RISK_KEY) || '{}');
    } catch (_) {
      raw = {};
    }
    const capital = Number(raw.capital);
    const riskPct = Number(raw.riskPct);
    return {
      capital: Number.isFinite(capital) && capital > 0 ? capital : DEFAULT_RISK.capital,
      riskPct: Number.isFinite(riskPct) && riskPct > 0 && riskPct <= 10 ? riskPct : DEFAULT_RISK.riskPct,
    };
  }

  function saveRisk() {
    try {
      localStorage.setItem(
        RISK_KEY,
        JSON.stringify({
          capital: Number($('riskCapital').value) || DEFAULT_RISK.capital,
          riskPct: Number($('riskPct').value) || DEFAULT_RISK.riskPct,
        })
      );
    } catch (_) {
      /* ignore */
    }
  }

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
    const p = d.analysis.params;
    const settings = state.settings || DEFAULT_SETTINGS;
    let barsCount;

    const addEmaOverlay = (bars, values) => {
      if (!settings.showEma) return;
      const emaSeries = state.mainChart.addLineSeries({
        color: COLORS.blue,
        lineWidth: 1.6,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: false,
        title: `EMA${p.emaPeriod}`,
      });
      emaSeries.setData(bars.map((b, i) => ({ time: b.t, value: values[i] })));
      state.mainSeries.push(emaSeries);
    };

    if (view === 'daily') {
      const bars = d.daily;
      barsCount = bars.length;

      const candle = addCandles(state.mainChart, bars, precision);
      state.mainSeries.push(candle);
      state.mainSeries.push(addVolume(state.mainChart, bars));
      addEmaOverlay(bars, d.analysis.dailyEma);
      candle.setMarkers(buildMarkers(signals, bars, 'daily'));

      // 副图：按设置切换 随机指标 / 强力指数 / 埃尔德射线 / 冲动系统
      const subMode = settings.subIndicator;
      if (subMode === 'stochastic') {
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
        kSeries.createPriceLine({ price: p.oversold, color: 'rgba(76,141,255,0.6)', lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: false });
        kSeries.createPriceLine({ price: 50, color: 'rgba(127,141,160,0.25)', lineWidth: 1, lineStyle: LC.LineStyle.Dotted, axisLabelVisible: false });
        kSeries.createPriceLine({ price: p.overbought, color: 'rgba(240,185,11,0.6)', lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: false });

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

        $('subTitle').textContent = `日线 Stochastic (${p.stochPeriod},${p.stochK},${p.stochD}) · 超卖 ${p.oversold} / 超买 ${p.overbought}`;
        const lastK = [...stoch.k].reverse().find((v) => v != null);
        const lastD = [...stoch.d].reverse().find((v) => v != null);
        $('subLegend').innerHTML = subLegendHtml([
          { cls: 'k', label: '%K', value: fmtNum(lastK, 1) },
          { cls: 'd', label: '%D', value: fmtNum(lastD, 1) },
        ]);
      } else if (subMode === 'force') {
        const fi = d.analysis.dailyForce;
        const shortHist = state.subChart.addHistogramSeries({
          priceFormat: { type: 'price', precision: 0, minMove: 1 },
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        shortHist.setData(
          bars.map((b, i) => ({
            time: b.t,
            value: fi.short[i],
            color: fi.short[i] >= 0 ? 'rgba(229,72,77,0.55)' : 'rgba(31,169,122,0.55)',
          }))
        );
        const longLine = state.subChart.addLineSeries({
          color: COLORS.amber,
          lineWidth: 1.6,
          priceLineVisible: false,
          lastValueVisible: true,
          crosshairMarkerVisible: false,
          priceFormat: { type: 'price', precision: 0, minMove: 1 },
        });
        longLine.setData(bars.map((b, i) => ({ time: b.t, value: fi.long[i] })));
        longLine.createPriceLine({ price: 0, color: 'rgba(127,141,160,0.45)', lineWidth: 1, lineStyle: LC.LineStyle.Dashed, axisLabelVisible: false });
        state.subSeries.push(shortHist, longLine);

        $('subTitle').textContent = `日线 强力指数 Force Index (${p.forceShort} / ${p.forceLong}) · 零轴`;
        $('subLegend').innerHTML = subLegendHtml([
          { cls: 'short', label: `FI${p.forceShort}`, value: fmtSignedCompact(fi.short[bars.length - 1]) },
          { cls: 'long', label: `FI${p.forceLong}`, value: fmtSignedCompact(fi.long[bars.length - 1]) },
        ]);
      } else if (subMode === 'elderray') {
        const er = d.analysis.dailyElderRay;
        const bullSeries = state.subChart.addHistogramSeries({
          priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        bullSeries.setData(bars.map((b, i) => ({ time: b.t, value: er.bull[i], color: 'rgba(229,72,77,0.58)' })));
        const bearSeries = state.subChart.addHistogramSeries({
          priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        bearSeries.setData(bars.map((b, i) => ({ time: b.t, value: er.bear[i], color: 'rgba(76,141,255,0.52)' })));
        state.subSeries.push(bullSeries, bearSeries);

        $('subTitle').textContent = `日线 埃尔德射线 Elder-Ray (EMA${p.emaPeriod}) · 多头力量 / 空头力量`;
        $('subLegend').innerHTML = subLegendHtml([
          { cls: 'bull', label: '多头力量', value: fmtNum(er.bull[bars.length - 1]) },
          { cls: 'bear', label: '空头力量', value: fmtNum(er.bear[bars.length - 1]) },
        ]);
      } else {
        const imp = d.analysis.dailyImpulse;
        const impSeries = state.subChart.addHistogramSeries({
          priceFormat: { type: 'price', precision: 0, minMove: 1 },
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        impSeries.setData(
          bars.map((b, i) => ({
            time: b.t,
            value: imp[i],
            color: imp[i] === 1 ? 'rgba(229,72,77,0.82)' : imp[i] === -1 ? 'rgba(31,169,122,0.82)' : 'rgba(76,141,255,0.5)',
          }))
        );
        impSeries.priceScale().applyOptions({ scaleMargins: { top: 0.15, bottom: 0.15 } });
        state.subSeries.push(impSeries);

        $('subTitle').textContent = `日线 冲动系统 Impulse System (EMA${p.emaPeriod} + MACD ${p.weeklyFast},${p.weeklySlow},${p.weeklySignal})`;
        const lastImp = imp[bars.length - 1];
        $('subLegend').innerHTML = subLegendHtml([
          {
            cls: 'bull',
            label: lastImp === 1 ? '多头冲动' : lastImp === -1 ? '空头冲动' : '中性',
            value: lastImp === 1 ? '+1' : String(lastImp),
          },
        ]);
      }

      $('mainTitle').textContent = '日K线';
      $('mainSubtitle').textContent = `前复权 · ${bars[0].t} ~ ${bars[bars.length - 1].t} · ${bars.length} 根`;
    } else {
      const bars = d.weekly;
      barsCount = bars.length;

      const candle = addCandles(state.mainChart, bars, precision);
      state.mainSeries.push(candle);
      state.mainSeries.push(addVolume(state.mainChart, bars));
      addEmaOverlay(bars, d.analysis.weeklyEma);
      candle.setMarkers(buildMarkers(signals, bars, 'weekly'));

      // 副图：周线 MACD 柱 + DIF / DEA（市场潮汐）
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
      $('subTitle').textContent = `周线 MACD (${p.weeklyFast},${p.weeklySlow},${p.weeklySignal}) · 市场潮汐`;
      const ws = d.analysis.weeklyStatus;
      $('subLegend').innerHTML = subLegendHtml([
        { cls: 'dif', label: 'DIF', value: fmtNum(ws.dif) },
        { cls: 'dea', label: 'DEA', value: fmtNum(ws.dea) },
        { cls: 'hist', label: '柱', value: fmtNum(ws.hist) },
      ]);
    }

    const emaLegend = $('emaLegend');
    if (emaLegend) {
      emaLegend.classList.toggle('hidden', !settings.showEma);
      if (settings.showEma) {
        const vals = view === 'daily' ? d.analysis.dailyEma : d.analysis.weeklyEma;
        $('emaLegendVal').textContent = fmtPrice(vals[vals.length - 1]);
      }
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

  function renderScreen1(ws, st, p) {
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
      `周线 MACD(${p.weeklyFast},${p.weeklySlow},${p.weeklySignal}) 柱：<b>${fmtNum(ws.hist)}</b>（前值 <b>${fmtNum(ws.histPrev)}</b>，斜率 <span class="${slopeClass}">${slopeText}</span>）` +
      `<br>DIF <b>${fmtNum(ws.dif)}</b> · DEA <b>${fmtNum(ws.dea)}</b> · 周线日期 ${escapeHtml(ws.date)}`;
  }

  function renderScreen2(a, st) {
    const pill = $('oscPill');
    const p = a.params;
    const zoneMap = { oversold: ['超卖', 'oversold'], overbought: ['超买', 'overbought'], neutral: ['中性', 'neutral'], unknown: ['—', 'neutral'] };
    const [zoneLabel, zoneCls] = zoneMap[st.zone] || zoneMap.unknown;
    pill.textContent = zoneLabel;
    pill.className = `pill ${zoneCls}`;

    let turnHtml = '走平';
    if (st.turnedUp) turnHtml = '<span class="up">拐头向上 ↑</span>';
    else if (st.turnedDown) turnHtml = '<span class="down">回落 ↓</span>';
    const armedTag = a.armed ? ' · <span class="up">第二屏就绪</span>' : '';
    $('oscDetail').innerHTML =
      `Stochastic(${p.stochPeriod},${p.stochK},${p.stochD})：%K <b>${fmtNum(st.k, 1)}</b> · %D <b>${fmtNum(st.d, 1)}</b> · ${turnHtml}${armedTag}`;
    $('oscMarker').style.left = `${Math.max(0, Math.min(100, st.k == null ? 50 : st.k))}%`;
    const lowZone = $('oscZoneLow');
    const highZone = $('oscZoneHigh');
    if (lowZone) lowZone.style.width = `${p.oversold}%`;
    if (highZone) highZone.style.width = `${100 - p.overbought}%`;
    const scaleLow = $('oscScaleLow');
    const scaleHigh = $('oscScaleHigh');
    if (scaleLow) scaleLow.textContent = `${p.oversold} 超卖`;
    if (scaleHigh) scaleHigh.textContent = `${p.overbought} 超买`;
  }

  function renderScreen3(a, st) {
    const pill = $('entryPill');
    const detail = $('entryDetail');
    const p = a.params;
    if (a.openPosition) {
      pill.textContent = '持仓中';
      pill.className = 'pill bull';
      const pos = a.openPosition;
      const pnlCls = pos.pnlPct >= 0 ? 'up' : 'down';
      detail.innerHTML =
        `${escapeHtml(pos.entryDate)} 买入 @ <b>${fmtPrice(pos.entryPrice)}</b> · 浮动 <span class="${pnlCls}">${fmtSigned(pos.pnlPct)}%</span>` +
        `<br>止损位 <b>${fmtPrice(pos.stop)}</b>（${p.atrMult}×ATR(${p.atrPeriod})）· 持有 ${pos.bars} 个交易日`;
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

  function renderElder(a) {
    const e = a.elder;
    const p = a.params;
    if (!e) return;
    const impEl = $('elderImpulse');
    if (impEl) {
      impEl.textContent = e.impulse === 1 ? '多头冲动' : e.impulse === -1 ? '空头冲动' : '中性';
      impEl.className = `pill ${e.impulse === 1 ? 'bull' : e.impulse === -1 ? 'bear' : 'neutral'}`;
    }
    const emaLabel = $('elderEmaLabel');
    if (emaLabel) emaLabel.textContent = `EMA${p.emaPeriod}`;
    const emaEl = $('elderEma');
    if (emaEl) emaEl.textContent = fmtPrice(e.ema);
    const emaDir = $('elderEmaDir');
    if (emaDir) {
      emaDir.textContent = e.emaRising === true ? '↑' : e.emaRising === false ? '↓' : '—';
      emaDir.className = e.emaRising === true ? 'up' : e.emaRising === false ? 'down' : '';
    }
    const fsLabel = $('elderForceShortLabel');
    if (fsLabel) fsLabel.textContent = `强力指数 ${p.forceShort}日`;
    const flLabel = $('elderForceLongLabel');
    if (flLabel) flLabel.textContent = `强力指数 ${p.forceLong}日`;
    const fsEl = $('elderForceShort');
    if (fsEl) fsEl.textContent = fmtSignedCompact(e.forceShort);
    const flEl = $('elderForceLong');
    if (flEl) flEl.textContent = fmtSignedCompact(e.forceLong);
    const bullEl = $('elderBull');
    if (bullEl) bullEl.textContent = fmtNum(e.bull);
    const bearEl = $('elderBear');
    if (bearEl) bearEl.textContent = fmtNum(e.bear);

    const note = $('elderNote');
    if (note) {
      let text = '';
      if (e.impulse === 1) text = `EMA${p.emaPeriod} 与 MACD 柱同步上升，处于多头冲动区。`;
      else if (e.impulse === -1) text = `EMA${p.emaPeriod} 与 MACD 柱同步下降，处于空头冲动区，避免逆势买入。`;
      else text = `EMA${p.emaPeriod} 与 MACD 柱方向不一致，处于蓝色中性区。`;
      if (e.forceLong != null) {
        text += e.forceLong >= 0 ? ` ${p.forceLong}日强力指数在零轴上方，中期买盘占优。` : ` ${p.forceLong}日强力指数在零轴下方，中期卖盘占优。`;
      }
      note.textContent = text;
    }
  }

  function renderRules(a) {
    const p = a.params;
    const list = $('rulesList');
    if (!list) return;
    list.innerHTML =
      `<li><b>第一屏 · 周线</b>：周线 MACD(${p.weeklyFast},${p.weeklySlow},${p.weeklySignal}) 柱斜率向上＝多头潮汐，只做多；斜率向下＝空仓。</li>` +
      `<li><b>第二屏 · 日线</b>：多头潮汐中，日线 Stochastic(${p.stochPeriod},${p.stochK},${p.stochD}) %K 跌破 ${p.oversold} 后拐头向上，进入买入准备。</li>` +
      `<li><b>第三屏 · 入场</b>：准备后 ${p.entryWindow} 个交易日内，价格突破前一日高点触发买入（买入止损单）。</li>` +
      `<li><b>离场</b>：周线 MACD 柱转跌；或日线 %K 超买（&gt;${p.overbought}）后回落止盈；或触发 ${p.atrMult}×ATR(${p.atrPeriod}) 止损。</li>` +
      `<li><b>埃尔德指标</b>：EMA(${p.emaPeriod}) 判断趋势；冲动系统（EMA + MACD 柱）过滤逆势交易；强力指数（${p.forceShort}/${p.forceLong}日）与埃尔德射线辅助判断多空力量。</li>`;
  }

  function calcRisk() {
    const out = $('riskResult');
    if (!out) return;
    const capital = Number($('riskCapital').value) || 0;
    const riskPct = Number($('riskPct').value) || 0;
    const entry = Number($('riskEntry').value) || 0;
    const stop = Number($('riskStop').value) || 0;
    if (!(capital > 0 && riskPct > 0 && entry > 0 && stop > 0)) {
      out.textContent = '请输入账户资金、单笔风险、入场价和止损价。';
      return;
    }
    if (stop >= entry) {
      out.innerHTML = '<span class="down">止损价应低于入场价（本系统只做多）。</span>';
      return;
    }
    const riskAmount = (capital * riskPct) / 100;
    const perShare = entry - stop;
    const symbol = state.data && state.data.stock ? state.data.stock.symbol : '';
    const isA = /^(sh|sz)\d{6}$/.test(symbol || '');
    let shares = Math.min(Math.floor(riskAmount / perShare), Math.floor(capital / entry));
    if (isA) shares = Math.floor(shares / 100) * 100;
    const cost = shares * entry;
    const maxLoss = shares * perShare;
    const actualPct = capital > 0 ? (maxLoss / capital) * 100 : 0;
    if (shares <= 0) {
      out.innerHTML =
        `<span class="warn">按 ${riskPct}% 风险上限（${fmtPrice(riskAmount)} 元）和每股风险 ${fmtPrice(perShare)} 元计算，` +
        `${isA ? '不足 100 股' : '不足 1 股'}；可考虑缩小止损距离或等待更合适的入场位。</span>`;
      return;
    }
    out.innerHTML =
      `建议买入 <b>${shares.toLocaleString('zh-CN')}</b> 股 · 预计占用资金 <b>${fmtPrice(cost)}</b> 元` +
      `<br>触发止损最大亏损 <b>${fmtPrice(maxLoss)}</b> 元（账户 <b>${actualPct.toFixed(2)}%</b>，风险预算 ${riskPct}%）`;
  }

  function updateRiskInputsFromSystem() {
    const d = state.data;
    if (!d) return;
    const a = d.analysis;
    const st = a.status;
    let entry;
    let stop;
    if (a.openPosition) {
      entry = a.openPosition.entryPrice;
      stop = a.openPosition.stop;
    } else if (a.armed && st.breakoutLevel != null && st.stopRef != null) {
      entry = st.breakoutLevel;
      stop = st.stopRef;
    } else {
      entry = st.lastClose;
      stop = Math.max(0.01, st.lastClose - a.params.atrMult * st.atr);
    }
    const entryEl = $('riskEntry');
    const stopEl = $('riskStop');
    if (entryEl) entryEl.value = fmtInput(entry);
    if (stopEl) stopEl.value = fmtInput(stop);
    calcRisk();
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

    renderScreen1(ws, st, a.params);
    renderScreen2(a, st);
    renderScreen3(a, st);
    renderSignalList(a);
    renderElder(a);
    renderRules(a);
    updateRiskInputsFromSystem();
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
      box.innerHTML = `<div class="suggestion-empty">${escapeHtml(errorMsg || '未找到匹配的标的（支持股票、ETF、可转债）')}</div>`;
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
      const res = await window.api.search(q, state.assetType);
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
    const res = await window.api.search(q, state.assetType);
    setSearchBusy(false);
    if (!res || !res.ok) {
      state.retry = () => doSearch(q);
      showError((res && res.error) || '搜索失败');
      return;
    }
    if (!res.data.length) {
      renderSuggestions([], q, '未找到匹配的标的（支持股票、ETF、可转债）');
      return;
    }
    loadStock(res.data[0]);
  }

  // ---------- 加载数据 ----------
  async function loadStock(input) {
    const seq = ++state.loadSeq;
    state.currentInput = input;
    hideSuggestions();
    hideError();
    showLoading(true);
    setSearchBusy(true);
    const res = await window.api.load(input, paramsFromSettings());
    if (seq !== state.loadSeq) return null;
    setSearchBusy(false);
    showLoading(false);
    if (!res || !res.ok) {
      state.retry = () => loadStock(input);
      showError((res && res.error) || '加载失败，请稍后重试');
      window.__appReady = true;
      return false;
    }
    state.data = res.data;
    if (res.data.analysis && res.data.analysis.params) {
      const normalized = normalizeSettings({ ...state.settings, ...res.data.analysis.params });
      state.settings = normalized;
      saveSettings(normalized);
      fillSettingsForm();
    }
    renderStockHeader();
    renderView(state.view);
    updateSidebar();
    window.dispatchEvent(new CustomEvent('stockchange', { detail: res.data.stock }));
    window.__appReady = true;
    return true;
  }

  function updateSubSwitch() {
    const current = state.settings ? state.settings.subIndicator : 'stochastic';
    document.querySelectorAll('#subSwitch button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sub === current);
    });
  }

  function setSubIndicator(mode) {
    if (!SUB_INDICATORS.includes(mode)) return;
    state.settings = { ...state.settings, subIndicator: mode };
    saveSettings(state.settings);
    const sel = $('setSubIndicator');
    if (sel) sel.value = mode;
    updateSubSwitch();
    if (state.data) {
      // 副图指标只在日线视图展示，切换后直接切到日线并立即重绘
      if (state.view !== 'daily') state.view = 'daily';
      renderView('daily');
    }
    setSettingsHint('副图指标已切换。', 'ok');
  }

  async function applySettings() {
    const next = readSettingsForm();
    state.settings = next;
    saveSettings(next);
    window.dispatchEvent(new CustomEvent('settingschange', { detail: next }));
    fillSettingsForm();
    updateSubSwitch();
    if (state.currentInput) {
      setSettingsHint('设置已应用，正在按新参数重新计算…', 'ok');
      const ok = await loadStock(state.currentInput);
      if (ok === true) setSettingsHint('设置已应用，已按新参数重新计算完成。', 'ok');
      else if (ok === false) setSettingsHint('参数已保存，但行情刷新失败，请稍后重试。', 'error');
    } else if (state.data) {
      renderView(state.view);
      setSettingsHint('设置已应用。', 'ok');
    } else {
      setSettingsHint('设置已保存，加载股票后生效。', 'ok');
    }
  }

  async function resetSettings() {
    state.settings = { ...DEFAULT_SETTINGS };
    saveSettings(state.settings);
    window.dispatchEvent(new CustomEvent('settingschange', { detail: state.settings }));
    fillSettingsForm();
    updateSubSwitch();
    if (state.currentInput) {
      setSettingsHint('正在恢复默认参数并重新计算…', 'ok');
      const ok = await loadStock(state.currentInput);
      if (ok === true) setSettingsHint('已恢复默认指标参数并重新计算完成。', 'ok');
      else if (ok === false) setSettingsHint('已恢复默认参数，但行情刷新失败，请稍后重试。', 'error');
    } else if (state.data) {
      renderView(state.view);
      setSettingsHint('已恢复默认指标参数。', 'ok');
    } else {
      setSettingsHint('已恢复默认指标参数。', 'ok');
    }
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
        const sel = $('assetType');
        if (sel) sel.value = 'all';
        state.assetType = 'all';
        doSearch(chip.dataset.code);
      });
    });
    const assetSel = $('assetType');
    if (assetSel) {
      assetSel.addEventListener('change', () => {
        state.assetType = assetSel.value || 'all';
        hideSuggestions();
        if ($('searchInput').value.trim()) {
          $('searchInput').focus();
          onInputChange();
        }
      });
    }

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

    const settingsToggle = $('settingsToggle');
    if (settingsToggle) {
      settingsToggle.addEventListener('click', () => {
        const body = $('settingsBody');
        if (!body) return;
        const collapsed = body.classList.toggle('hidden');
        settingsToggle.textContent = collapsed ? '展开' : '收起';
      });
    }
    const applyBtn = $('applySettingsBtn');
    if (applyBtn) applyBtn.addEventListener('click', applySettings);
    const resetBtn = $('resetSettingsBtn');
    if (resetBtn) resetBtn.addEventListener('click', resetSettings);
    const subSelect = $('setSubIndicator');
    if (subSelect) subSelect.addEventListener('change', () => setSubIndicator(subSelect.value));
    const showEmaInput = $('setShowEma');
    if (showEmaInput) {
      showEmaInput.addEventListener('change', () => {
        state.settings = { ...state.settings, showEma: showEmaInput.checked };
        saveSettings(state.settings);
        if (state.data) renderView(state.view);
      });
    }
    document.querySelectorAll('#subSwitch button').forEach((btn) => {
      btn.addEventListener('click', () => setSubIndicator(btn.dataset.sub));
    });
    const settingsBody = $('settingsBody');
    if (settingsBody) {
      settingsBody.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
          e.preventDefault();
          applySettings();
        }
      });
    }
    for (const id of ['riskCapital', 'riskPct']) {
      const el = $(id);
      if (el) {
        el.addEventListener('input', () => {
          saveRisk();
          calcRisk();
        });
      }
    }
    for (const id of ['riskEntry', 'riskStop']) {
      const el = $(id);
      if (el) el.addEventListener('input', calcRisk);
    }
    window.addEventListener('cb-open-stock', (e) => {
      const detail = e.detail || {};
      const code = String(detail.code || '').trim();
      if (!/^\d{6}$/.test(code)) return;
      const isSh = /^6/.test(code);
      loadStock({
        code,
        name: detail.name || code,
        symbol: (isSh ? 'sh' : 'sz') + code,
        market: isSh ? '沪A' : '深A',
      });
    });
  }

  // ---------- AI 上下文 ----------
  window.__ttsAppContext = () => {
    const d = state.data;
    if (!d) {
      return {
        stock: null,
        note: '当前还没有查询股票',
        risk: {
          capital: Number($('riskCapital')?.value) || null,
          riskPct: Number($('riskPct')?.value) || null,
        },
      };
    }
    const a = d.analysis || {};
    return {
      stock: d.stock,
      quote: d.quote,
      view: state.view === 'weekly' ? '周K线' : '日K线',
      settings: state.settings ? { ...state.settings } : null,
      analysis: {
        params: a.params,
        status: a.status,
        weeklyStatus: a.weeklyStatus,
        elder: a.elder,
        openPosition: a.openPosition,
        stats: a.stats,
        recentSignals: (a.signals || []).slice(-8),
        recentTrades: (a.trades || []).slice(-5),
      },
      recentDailyBars: (d.daily || []).slice(-10),
      recentWeeklyBars: (d.weekly || []).slice(-5),
      risk: {
        capital: Number($('riskCapital')?.value) || null,
        riskPct: Number($('riskPct')?.value) || null,
      },
    };
  };

  // ---------- 启动 ----------
  function init() {
    state.settings = loadSettings();
    createCharts();
    bindEvents();
    fillSettingsForm();
    const risk = loadRisk();
    if ($('riskCapital')) $('riskCapital').value = risk.capital;
    if ($('riskPct')) $('riskPct').value = risk.riskPct;
    const params = new URLSearchParams(location.search);
    if (params.get('view') === 'weekly') state.view = 'weekly';
    updateViewSwitch();
    updateSubSwitch();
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

// ---------- 手机端默认横屏 ----------
(() => {
  const isMobile = () => {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPod|Android.*Mobile|Mobile.*Android/i.test(ua)) return true;
    return navigator.maxTouchPoints > 1 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 960;
  };
  if (!isMobile()) return;

  const overlay = document.getElementById('rotateOverlay');
  const isPortrait = () => window.innerHeight > window.innerWidth;
  const allowPortrait = () => {
    try {
      return sessionStorage.getItem('tts-allow-portrait') === '1';
    } catch {
      return false;
    }
  };

  async function lockLandscape() {
    try {
      if (screen.orientation && typeof screen.orientation.lock === 'function') {
        await screen.orientation.lock('landscape');
        return true;
      }
    } catch {
      /* 浏览器需全屏或已安装 PWA 才允许锁定方向 */
    }
    return false;
  }

  function updateOverlay() {
    if (!overlay) return;
    const show = isPortrait() && !allowPortrait();
    overlay.classList.toggle('show', show);
    overlay.setAttribute('aria-hidden', show ? 'false' : 'true');
  }

  lockLandscape().finally(updateOverlay);
  window.addEventListener('resize', updateOverlay);
  window.addEventListener('orientationchange', () => setTimeout(updateOverlay, 220));

  // 已安装 PWA 首次触摸时再尝试锁定一次（部分浏览器要求用户手势）
  window.addEventListener(
    'pointerdown',
    () => {
      if (isPortrait()) lockLandscape().then(updateOverlay);
    },
    { once: true, passive: true }
  );

  document.getElementById('rotateBtn')?.addEventListener('click', async () => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        await el.requestFullscreen();
      }
    } catch {
      /* iOS Safari 不支持元素全屏时忽略 */
    }
    await lockLandscape();
    updateOverlay();
  });

  document.getElementById('rotateSkipBtn')?.addEventListener('click', () => {
    try {
      sessionStorage.setItem('tts-allow-portrait', '1');
    } catch {
      /* ignore */
    }
    updateOverlay();
  });

  updateOverlay();
})();
