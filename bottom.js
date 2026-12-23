'use strict';

// 底部追踪：先破后立策略仪表盘 + 两融底部监测
(() => {
  const $ = (id) => document.getElementById(id);
  const SETTINGS_KEY = 'tts-bottom-settings-v1';
  const DEFAULT_ANCHOR = '2026-11-27';

  const state = {
    open: false,
    loading: false,
    loadedOnce: false,
    data: null,
    error: '',
    activeTab: 'strategy',
    statusText: '',
    settings: { anchorDate: DEFAULT_ANCHOR, rrrCut: false, rateCut: false },
  };

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        state.settings = {
          anchorDate: /^\d{4}-\d{2}-\d{2}$/.test(raw.anchorDate || '') ? raw.anchorDate : DEFAULT_ANCHOR,
          rrrCut: !!raw.rrrCut,
          rateCut: !!raw.rateCut,
        };
      }
    } catch {
      /* ignore */
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch {
      /* ignore */
    }
  }

  const escapeHtml = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  const e = escapeHtml;
  const isNum = (v) => v != null && Number.isFinite(Number(v));
  const fmtNum = (v, digits = 2) => (isNum(v) ? Number(v).toFixed(digits) : '—');
  const fmtSigned = (v, digits = 2, suffix = '') => {
    if (!isNum(v)) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(digits)}${suffix}`;
  };
  const fmtPct = (v, digits = 2) => (isNum(v) ? `${Number(v).toFixed(digits)}%` : '—');
  const fmtRatioPct = (v, digits = 1) => (isNum(v) ? `${(Number(v) * 100).toFixed(digits)}%` : '—');
  const fmtYi = (v, digits = 0) => {
    if (!isNum(v)) return '—';
    const n = Number(v);
    if (Math.abs(n) >= 10000) return `${(n / 10000).toFixed(2)} 万亿`;
    return `${n.toFixed(digits)} 亿`;
  };

  function addDays(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  // ---------- 迷你 SVG 折线图 ----------
  function svgLineChart({ dates, series, height = 170, refLines = [], markDate = null, digits = 2 }) {
    const W = 640;
    const H = height;
    const padL = 46;
    const padR = 12;
    const padT = 14;
    const padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const allVals = [];
    for (const s of series) {
      for (const v of s.values || []) if (isNum(v)) allVals.push(Number(v));
    }
    for (const r of refLines) if (isNum(r.value)) allVals.push(Number(r.value));
    if (!allVals.length) return '<div class="bottom-chart-empty">暂无图表数据</div>';
    let min = Math.min(...allVals);
    let max = Math.max(...allVals);
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const pad = (max - min) * 0.08;
    min -= pad;
    max += pad;
    const x = (i) => (dates.length <= 1 ? padL + plotW / 2 : padL + (i / (dates.length - 1)) * plotW);
    const y = (v) => padT + ((max - v) / (max - min)) * plotH;

    const grid = [0, 0.5, 1]
      .map((t) => {
        const val = max - (max - min) * t;
        const yy = padT + plotH * t;
        return (
          `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}" stroke="rgba(126,141,160,0.16)" stroke-width="1"/>` +
          `<text x="${padL - 5}" y="${(yy + 3).toFixed(1)}" text-anchor="end" class="bottom-svg-text">${val.toFixed(digits)}</text>`
        );
      })
      .join('');

    const refs = refLines
      .filter((r) => isNum(r.value))
      .map((r) => {
        const yy = y(Number(r.value));
        return (
          `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}" stroke="${r.color || '#f0b90b'}" stroke-width="1" stroke-dasharray="4 3" opacity="0.75"/>` +
          `<text x="${W - padR - 2}" y="${(yy - 4).toFixed(1)}" text-anchor="end" class="bottom-svg-text" fill="${r.color || '#f0b90b'}">${e(r.label || '')}</text>`
        );
      })
      .join('');

    const paths = series
      .map((s) => {
        let d = '';
        let pen = false;
        for (let i = 0; i < dates.length; i++) {
          const v = s.values?.[i];
          if (!isNum(v)) {
            pen = false;
            continue;
          }
          const cmd = pen ? 'L' : 'M';
          d += `${cmd}${x(i).toFixed(1)},${y(Number(v)).toFixed(1)} `;
          pen = true;
        }
        if (!d) return '';
        const lastIdx = dates.length - 1;
        const lastVal = s.values?.[lastIdx];
        const dot = isNum(lastVal)
          ? `<circle cx="${x(lastIdx).toFixed(1)}" cy="${y(Number(lastVal)).toFixed(1)}" r="3" fill="${s.color}"/>`
          : '';
        return `<path d="${d.trim()}" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>${dot}`;
      })
      .join('');

    let mark = '';
    if (markDate) {
      const idx = dates.indexOf(markDate);
      if (idx >= 0) {
        const xx = x(idx);
        mark =
          `<line x1="${xx.toFixed(1)}" y1="${padT}" x2="${xx.toFixed(1)}" y2="${padT + plotH}" stroke="#e5484d" stroke-width="1" stroke-dasharray="3 3" opacity="0.8"/>` +
          `<text x="${(xx + 4).toFixed(1)}" y="${padT + 10}" class="bottom-svg-text" fill="#ff9b9e">政策底</text>`;
      }
    }

    const xLabels = [0, Math.floor((dates.length - 1) / 2), dates.length - 1]
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .map((i) => {
        const anchor = i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle';
        return `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${anchor}" class="bottom-svg-text">${e(String(dates[i] || '').slice(5))}</text>`;
      })
      .join('');

    const legend = series
      .map(
        (s) =>
          `<span class="bottom-chart-legend-item"><i style="background:${s.color}"></i>${e(s.name)}` +
          `${isNum(s.values?.[s.values.length - 1]) ? ` <b>${Number(s.values[s.values.length - 1]).toFixed(digits)}</b>` : ''}</span>`
      )
      .join('');

    return (
      `<div class="bottom-chart-legend">${legend}</div>` +
      `<svg class="bottom-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img">` +
      grid +
      refs +
      mark +
      paths +
      xLabels +
      `</svg>`
    );
  }

  // ---------- 渲染：先破后立 ----------
  function renderStrategy(s) {
    const a = s.anchor || {};
    const t = s.time || {};
    const sp = s.space || {};
    const val = s.valuation || {};
    const ext = s.external || {};
    const tech = s.technical || {};
    const stats = s.stats || {};
    const progress = s.progress || {};
    const m = state.data?.margin;
    const zone = m?.zone || '—';

    const remainDays = isNum(t.tradingDays) ? Math.max(0, (t.avgTradingDays || 58) - t.tradingDays) : null;
    const estDate =
      remainDays != null && remainDays > 0 && sp.latestDate
        ? addDays(sp.latestDate, Math.floor((remainDays * 7) / 5) + 1)
        : sp.latestDate || null;

    const bar = (label, pct, valueText) => {
      const p = isNum(pct) ? Math.max(0, Math.min(100, Number(pct))) : 0;
      return (
        `<div class="bottom-progress-item">` +
        `<div class="bottom-progress-top"><span>${e(label)}</span><b>${e(valueText)}</b></div>` +
        `<div class="bottom-progress-bar"><i style="width:${p.toFixed(0)}%"></i></div>` +
        `</div>`
      );
    };

    const condHtml = (list) =>
      list
        .map((c) => {
          const cls = c.met === true ? 'ok' : c.met === false ? 'no' : 'na';
          const mark = c.met === true ? '✓' : c.met === false ? '✗' : '—';
          return (
            `<div class="bottom-cond ${cls}">` +
            `<span class="bottom-cond-mark">${mark}</span>` +
            `<div class="bottom-cond-body">` +
            `<div class="bottom-cond-top"><b>${e(c.name)}</b><span>${e(c.value)}</span></div>` +
            `<div class="bottom-cond-note">目标 ${e(c.target)} · ${e(c.note)}</div>` +
            `</div></div>`
          );
        })
        .join('');

    const metric = (label, value, sub = '') =>
      `<div class="bottom-metric"><span>${e(label)}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;

    const recent = s.recent || [];
    const chartDates = recent.map((r) => r.date);
    const indexChart = svgLineChart({
      dates: chartDates,
      series: [
        { name: '上证指数', color: '#4c8dff', values: recent.map((r) => r.close) },
        { name: 'MA20', color: '#f0b90b', values: recent.map((r) => r.ma20) },
      ],
      refLines: a.close != null ? [{ value: a.close, label: `政策底 ${a.close}`, color: '#e5484d' }] : [],
      markDate: a.date,
      height: 190,
      digits: 0,
    });

    return (
      `<div class="bottom-hero tone-${e(s.phaseTone || 'wait')}">` +
      `<div class="bottom-hero-main">` +
      `<span class="bottom-phase">${e(s.phase)}</span>` +
      `<p>${e(s.summary)}</p>` +
      `<div class="bottom-hero-sub">基准日 ${e(s.asof || '—')} · 政策底锚点 ${e(a.date || '—')}（收盘 ${fmtNum(a.close, 2)}） · 两融区域：${e(zone)}</div>` +
      `</div>` +
      `<div class="bottom-scores">` +
      `<div><span>破进度</span><b>${isNum(s.breakScore) ? s.breakScore : '—'}</b><i>%</i></div>` +
      `<div><span>立信号</span><b>${isNum(s.standScore) ? s.standScore : '—'}</b><i>%</i></div>` +
      `</div></div>` +

      `<div class="bottom-progress-grid">` +
      bar('时间进度（政策底后交易日 / 58）', progress.timeProgress, `${isNum(t.tradingDays) ? t.tradingDays : '—'} / ${t.avgTradingDays || 58} 日`) +
      bar('空间进度（最大回撤 / 约 5%）', progress.spaceProgress, fmtPct(sp.maxDrawdownPct, 2)) +
      bar('两融出清进度', progress.marginProgress, zone) +
      `</div>` +

      `<div class="bottom-controls">` +
      `<label>政策底日期<input type="date" id="bottomAnchorDate" value="${e(a.requested || state.settings.anchorDate)}" /></label>` +
      `<label class="cb-check"><input type="checkbox" id="bottomRrrCut" ${state.settings.rrrCut ? 'checked' : ''} /> 已降准</label>` +
      `<label class="cb-check"><input type="checkbox" id="bottomRateCut" ${state.settings.rateCut ? 'checked' : ''} /> 已降息</label>` +
      `<span class="bottom-controls-note">默认锚点为视频提到的 11 月 27 日国常会；降准/降息为手动标记，修改后自动重算。</span>` +
      `</div>` +

      `<div class="bottom-metric-grid">` +
      metric(
        '政策底后交易日',
        `${isNum(t.tradingDays) ? t.tradingDays : '—'} / ${t.avgTradingDays || 58}`,
        remainDays > 0
          ? `距均值还差 ${remainDays} 日，线性推演约 ${e(estDate || '—')}`
          : isNum(t.tradingDays)
            ? '已达到历史平均间隔'
            : '政策底日期早于行情范围'
      ) +
      metric(
        '自政策底最大回撤',
        fmtPct(sp.maxDrawdownPct, 2),
        `当前较政策底 ${fmtSigned(sp.currentChangePct, 2, '%')} · 最低 ${fmtNum(sp.minCloseSinceAnchor, 2)}（${e(sp.minCloseDate || '—')}）`
      ) +
      metric(
        '上证 / MA20',
        fmtNum(sp.latestClose, 2),
        `MA20 ${fmtNum(tech.ma20, 2)}，${tech.aboveMa20 ? '站上' : '低于'}；MA20 近5日 ${fmtSigned(tech.ma20Slope5, 1)}`
      ) +
      metric(
        '沪深300估值分位',
        `PE ${fmtRatioPct(val.pePercentile)}`,
        `PE ${fmtNum(val.pe, 2)} · PB ${fmtNum(val.pb, 2)}（分位 ${fmtRatioPct(val.pbPercentile)}）· 股息率 ${fmtRatioPct(val.dividendYield)}`
      ) +
      metric('股权风险溢价 ERP', fmtPct(val.erp, 2), `10Y 国债 ${fmtNum(ext.cn10y, 2)}%（20日 ${fmtSigned(isNum(ext.cn10Change20) ? ext.cn10Change20 * 100 : null, 1, 'bp')}）`) +
      metric(
        '外部利率约束',
        fmtPct(ext.us10y, 2),
        `美债 10Y · 中美利差 ${fmtNum(ext.spread, 2)}pp · 美债 2Y ${fmtPct(ext.us2y, 2)}`
      ) +
      metric('两融区域', e(zone), m ? `五信号 ${m.triggeredCount}/${m.knownCount} · 主触发${m.mainHit ? '已满足' : '未满足'}` : '—') +
      metric('政策催化', state.settings.rrrCut || state.settings.rateCut ? '已标记' : '未标记', `降准 ${state.settings.rrrCut ? '✓' : '—'} · 降息 ${state.settings.rateCut ? '✓' : '—'}`) +
      `</div>` +

      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>上证指数近 120 日与 MA20</h3><span>虚线为政策底收盘</span></div>` +
      `<div class="bottom-chart">${indexChart}</div>` +
      `</div>` +

      `<div class="bottom-two-col">` +
      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>「破」的条件清单</h3><span>探底窗口</span></div>` +
      `<div class="bottom-cond-list">${condHtml(s.breakConditions || [])}</div>` +
      `</div>` +
      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>「立」的条件清单</h3><span>企稳修复</span></div>` +
      `<div class="bottom-cond-list">${condHtml(s.standConditions || [])}</div>` +
      `</div>` +
      `</div>` +

      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>视频口径历史统计：政策底 → 市场底</h3><span>《酒桌上的半年度策略》</span></div>` +
      `<div class="bottom-stats-row">` +
      `<div><b>${stats.policyBottomCount || 4} 次</b><span>${(stats.policyYears || []).join(' / ')} 政策底</span></div>` +
      `<div><b>${stats.newLowCount || 3} / ${stats.policyBottomCount || 4}</b><span>随后再创新低</span></div>` +
      `<div><b>${stats.avgTradingDays || 58} 日</b><span>平均间隔（约两个多月）</span></div>` +
      `<div><b>${fmtNum(stats.avgDeclinePct, 1)}%</b><span>再跌均值（${(stats.newLowCasesPct || []).join('% / ')}%）</span></div>` +
      `</div>` +
      `<div class="bottom-note">视频观点摘要：政策底≠市场底，国家队托底像安全网但不会把指数直接弹回三楼；按 58 个交易日推演，市场底大概率在明年 2 月春节后。明年 1 月起可能连续降准，降息空间约 10bp，「立」是流动性驱动的结构性修复，上行空间有限，不赌大水漫灌式大牛市。</div>` +
      `<ul class="bottom-advice">${(s.advice || []).map((x) => `<li>${e(x)}</li>`).join('')}</ul>` +
      `</div>`
    );
  }

  // ---------- 渲染：两融底部监测 ----------
  function zoneClass(zone) {
    if (zone === '出清区') return 'stand';
    if (zone === '预警区') return 'wait';
    if (zone === '过热区') return 'break';
    return 'wait';
  }

  function renderMargin(m) {
    const mt = m.metrics || {};
    const trend = m.trend || {};
    const rows = trend.rows || [];
    const signalCard = (sig) => {
      const cls = sig.triggered === true ? 'ok' : sig.triggered === false ? 'no' : 'na';
      const label = sig.triggered === true ? '触发' : sig.triggered === false ? '未触发' : '无数据';
      return (
        `<div class="bottom-signal ${cls}">` +
        `<div class="bottom-signal-top"><span>${e(sig.name)}</span><em>${label}</em></div>` +
        `<b>${e(sig.value)}</b>` +
        `<div class="bottom-signal-th">阈值 ${e(sig.threshold)}</div>` +
        `<div class="bottom-signal-note">${e(sig.note || '')}</div>` +
        `</div>`
      );
    };

    const metric = (label, value, sub = '') =>
      `<div class="bottom-metric"><span>${e(label)}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;

    const dates = rows.map((r) => r.date);
    const chartBalance = svgLineChart({
      dates,
      series: [{ name: '两融余额（亿）', color: '#4c8dff', values: rows.map((r) => r.marginBalance) }],
      height: 150,
      digits: 0,
    });
    const chartGuarantee = svgLineChart({
      dates,
      series: [{ name: '平均维持担保比例（%）', color: '#22b583', values: rows.map((r) => r.guarantee) }],
      refLines: [
        { value: 255, label: '出清 255%', color: '#22b583' },
        { value: 265, label: '预警 265%', color: '#f0b90b' },
      ],
      height: 150,
      digits: 1,
    });
    const chartFinRatio = svgLineChart({
      dates,
      series: [{ name: '融资买入额/成交额（%）', color: '#f0b90b', values: rows.map((r) => r.finRatio) }],
      refLines: [{ value: 7, label: '出清 7%', color: '#22b583' }],
      height: 150,
      digits: 2,
    });
    const chartDrawdown = svgLineChart({
      dates,
      series: [{ name: '余额自250日高点回撤（%）', color: '#ff8b8f', values: rows.map((r) => r.drawdown) }],
      refLines: [{ value: 18, label: '出清 18%', color: '#22b583' }],
      height: 150,
      digits: 1,
    });

    const trendRows = rows
      .slice()
      .reverse()
      .map(
        (r) =>
          `<tr><td>${e(r.date)}</td><td class="num">${fmtNum(r.shClose, 2)}</td>` +
          `<td class="num">${isNum(r.marginBalance) ? Number(r.marginBalance).toFixed(0) : '—'}</td>` +
          `<td class="num">${fmtNum(r.guarantee, 1)}</td>` +
          `<td class="num">${fmtNum(r.finRatio, 2)}</td>` +
          `<td class="num">${fmtNum(r.drawdown, 2)}</td>` +
          `<td class="num">${fmtNum(r.drainRatio, 1)}</td></tr>`
      )
      .join('');

    const etaRows = (trend.extrapolation || [])
      .map(
        (x) =>
          `<tr><td>${e(x.label)}</td><td class="num">${fmtNum(x.last, 2)}</td>` +
          `<td class="num">${fmtSigned(x.slope5, 3)}</td><td class="num">${fmtSigned(x.slope20, 3)}</td>` +
          `<td class="num">${fmtNum(x.threshold, 1)}</td><td>${e(x.status)}</td><td>${e(x.etaDate || '—')}</td></tr>`
      )
      .join('');

    const lowRows = (m.historicLows || [])
      .map(
        (r) =>
          `<tr><td>${e(r.date)}</td><td>${e(r.kind)}</td><td class="num">${fmtNum(r.shLow, 2)}</td>` +
          `<td class="num">${fmtNum(r.balanceRatioPct, 2)}%</td><td class="num">${fmtNum(r.finRatioPct, 2)}%</td>` +
          `<td class="num">${fmtNum(r.guaranteePct, 1)}%</td><td class="num">${fmtNum(r.drawdownPct, 2)}%</td></tr>`
      )
      .join('');

    const wm = mt.watermark;

    return (
      `<div class="bottom-hero tone-${zoneClass(m.zone)}">` +
      `<div class="bottom-hero-main">` +
      `<span class="bottom-phase">${e(m.zone)}</span>` +
      `<p>${e(m.zoneAdvice || '')}</p>` +
      `<div class="bottom-hero-sub">基准日 ${e(m.asof || '—')} · 两融数据 ${e(mt.marginDate || '—')}${mt.marginDateLag ? '（T+1，尚未更新）' : ''} · 主触发${m.mainHit ? '已满足' : '未满足'} · ${e(m.conclusion || '')}</div>` +
      `</div>` +
      `<div class="bottom-scores"><div><span>五信号共振</span><b>${m.triggeredCount}</b><i>/${m.knownCount}</i></div></div>` +
      `</div>` +

      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>五信号共振清单</h3><span>主触发 = 担保比例 ≤255% 或 融资占比 <7%</span></div>` +
      `<div class="bottom-signal-grid">${(m.signals || []).map(signalCard).join('')}</div>` +
      `</div>` +

      `<div class="bottom-metric-grid">` +
      metric('两融余额', fmtYi(mt.marginBalance), `融资 ${fmtYi(mt.finBalance)} + 融券 ${fmtYi(mt.loanBalance)}`) +
      metric('融资买入额', fmtYi(mt.finBuyAmt), `估算全A成交额 ${fmtYi(mt.turnover)}`) +
      metric('平均维持担保比例', fmtPct(mt.guarantee, 1), `距出清线 ${fmtSigned(mt.guaranteeGapClear, 1, 'pt')} · 距预警线 ${fmtSigned(mt.guaranteeGapWatch, 1, 'pt')}`) +
      metric('融资买入额/成交额', fmtPct(mt.finRatio, 2), `出清线 7% · 过热线 12%`) +
      metric('余额自250日高点回撤', fmtPct(mt.drawdown, 2), `高点 ${fmtYi(mt.peakBalance)}（${e(mt.peakDate || '—')}）`) +
      metric('上证成交量/近3年天量', fmtPct(mt.drainRatio, 1), `天量基准 ${e(mt.peakVolumeDate || '—')} · 地量 25%`) +
      metric('沪深300 PE 分位', fmtRatioPct(mt.pePercentile), `PE ${fmtNum(mt.pe, 2)} · PB ${fmtNum(mt.pb, 2)}（分位 ${fmtRatioPct(mt.pbPercentile)}）`) +
      metric('ERP / 10Y国债', fmtPct(mt.erp, 2), `10Y ${fmtNum(mt.cn10y, 2)}%（20日 ${fmtSigned(isNum(mt.cn10Change20) ? mt.cn10Change20 * 100 : null, 1, 'bp')}）`) +
      metric('杠杆水位（近3年低点倍数）', wm ? `${fmtNum(wm.multiple, 2)}x` : '—', wm ? `低点 ${fmtYi(wm.low)}（${e(wm.lowDate)}）` : '') +
      metric('余额/流通市值（东财口径）', fmtPct(mt.balanceRatio, 2), '仅作水位参考，不参与触发') +
      `</div>` +

      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>近 20 个交易日趋势</h3><span>担保比例 / 融资占比 / 余额回撤 / 量能</span></div>` +
      `<div class="bottom-chart-grid">` +
      `<div class="bottom-chart-box">${chartBalance}</div>` +
      `<div class="bottom-chart-box">${chartGuarantee}</div>` +
      `<div class="bottom-chart-box">${chartFinRatio}</div>` +
      `<div class="bottom-chart-box">${chartDrawdown}</div>` +
      `</div>` +
      `<div class="bottom-table-wrap"><table class="bottom-table">` +
      `<thead><tr><th>日期</th><th class="num">上证收盘</th><th class="num">两融余额(亿)</th><th class="num">担保比例%</th><th class="num">融资占比%</th><th class="num">回撤%</th><th class="num">量/天量%</th></tr></thead>` +
      `<tbody>${trendRows}</tbody></table></div>` +
      `</div>` +

      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>变化速度与外推</h3><span>近20日窗口，5日窗口仅看加速/减速</span></div>` +
      `<div class="bottom-table-wrap"><table class="bottom-table">` +
      `<thead><tr><th>指标</th><th class="num">最新</th><th class="num">近5日/日</th><th class="num">近20日/日</th><th class="num">出清阈值</th><th>状态</th><th>对应日期</th></tr></thead>` +
      `<tbody>${etaRows}</tbody></table></div>` +
      `<div class="bottom-note"><b>外推结论：</b>${e(trend.conclusion || '')}${trend.note ? ` ${e(trend.note)}` : ''}</div>` +
      `<div class="bottom-note">${e(trend.caveat || '')}</div>` +
      `</div>` +

      `<div class="bottom-card">` +
      `<div class="bottom-card-head"><h3>历史典型低点对照</h3><span>静态参考</span></div>` +
      `<div class="bottom-table-wrap"><table class="bottom-table">` +
      `<thead><tr><th>日期</th><th>性质</th><th class="num">上证低点</th><th class="num">余额/流通%</th><th class="num">融资占比%</th><th class="num">担保比例%</th><th class="num">余额回撤%</th></tr></thead>` +
      `<tbody>${lowRows}</tbody></table></div>` +
      `<div class="bottom-note">余额/流通市值比值随市值被动漂移，仅作水位参考；实际触发采用方向一致的担保比例、融资占比、余额回撤、量能与估值分位。</div>` +
      `</div>` +

      `<div class="bottom-card bottom-notes-card">` +
      `<div class="bottom-card-head"><h3>数据口径与提醒</h3><span>两融底部监测</span></div>` +
      `<ul class="bottom-notes">${(m.dataNotes || []).map((x) => `<li>${e(x)}</li>`).join('')}</ul>` +
      `</div>`
    );
  }

  function render() {
    const content = $('bottomContent');
    const loading = $('bottomLoading');
    const hint = $('bottomHint');
    if (!content) return;

    if (state.loading) {
      loading?.classList.remove('hidden');
      content.classList.add('hidden');
      if (hint) {
        hint.textContent = state.statusText || '正在获取两融、指数与估值数据…';
        hint.className = 'cb-hint loading';
      }
      return;
    }
    loading?.classList.add('hidden');
    if (state.error) {
      content.classList.remove('hidden');
      content.innerHTML =
        `<div class="bottom-error"><div>底部数据加载失败：${e(state.error)}</div>` +
        `<button id="bottomRetryBtn" class="btn-primary" type="button">重试</button></div>`;
      if (hint) {
        hint.textContent = '加载失败';
        hint.className = 'cb-hint error';
      }
      return;
    }
    if (!state.data) return;

    content.classList.remove('hidden');
    const { strategy, margin } = state.data;
    const warnings = state.data.warnings || [];
    if (hint) {
      hint.textContent = warnings.length
        ? `已加载 · ${warnings.length} 项数据源异常（详见对应页签）`
        : `已加载 · 数据截至 ${state.data.asof || '—'}`;
      hint.className = warnings.length ? 'cb-hint' : 'cb-hint ok';
    }
    const warningsHtml = warnings.map((w) => `<div class="bottom-warning">⚠ ${e(w)}</div>`).join('');
    content.innerHTML = warningsHtml + (state.activeTab === 'margin' ? renderMargin(margin) : renderStrategy(strategy));
    document.querySelectorAll('#bottomTabs .bottom-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bottomTab === state.activeTab);
    });
  }

  async function loadData(force = false) {
    if (state.loading) return;
    state.loading = true;
    state.error = '';
    state.statusText = '正在获取两融、指数与估值数据…';
    render();
    try {
      const res = await window.api.bottomLoad(
        {
          anchorDate: state.settings.anchorDate,
          catalysts: { rrrCut: state.settings.rrrCut, rateCut: state.settings.rateCut },
          force,
        },
        (msg) => {
          if (typeof msg === 'string' && msg) {
            state.statusText = msg;
            const hint = $('bottomHint');
            if (hint) hint.textContent = msg;
          }
        }
      );
      if (!res || !res.ok) throw new Error(res?.error || '加载失败');
      state.data = res.data;
      state.loadedOnce = true;
      try {
        localStorage.setItem('tts-bottom-cache-v1', JSON.stringify(res.data));
      } catch {
        /* 缓存失败不影响展示 */
      }
    } catch (err) {
      let cached = null;
      try {
        cached = JSON.parse(localStorage.getItem('tts-bottom-cache-v1') || 'null');
      } catch {
        cached = null;
      }
      if (cached && cached.margin && cached.strategy) {
        state.data = {
          ...cached,
          warnings: [`实时数据获取失败（${err && err.message ? err.message : String(err)}），当前显示上次缓存数据`],
          fromCache: true,
        };
        state.loadedOnce = true;
        state.error = '';
      } else {
        state.error = err && err.message ? err.message : String(err);
      }
    } finally {
      state.loading = false;
      render();
    }
  }

  function openModal() {
    const modal = $('bottomModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    document.body.classList.add('cb-open');
    state.open = true;
    if (!state.loadedOnce && !state.loading) {
      loadData(false);
    } else {
      render();
    }
  }

  function closeModal() {
    const modal = $('bottomModal');
    if (!modal) return;
    modal.classList.add('hidden');
    state.open = false;
    if ($('cbModal')?.classList.contains('hidden')) {
      document.body.classList.remove('cb-open');
    }
  }

  function bindEvents() {
    const modal = $('bottomModal');
    if (!modal) return;
    $('bottomOpenBtn')?.addEventListener('click', openModal);
    $('bottomCloseBtn')?.addEventListener('click', closeModal);
    $('bottomRefreshBtn')?.addEventListener('click', () => loadData(true));
    modal.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-bottom-close]')) closeModal();
      const tab = ev.target.closest('.bottom-tab');
      if (tab) {
        state.activeTab = tab.dataset.bottomTab === 'margin' ? 'margin' : 'strategy';
        render();
        return;
      }
      if (ev.target.closest('#bottomRetryBtn')) loadData(true);
    });
    modal.addEventListener('change', (ev) => {
      const t = ev.target;
      if (!t) return;
      if (t.id === 'bottomAnchorDate') {
        const v = String(t.value || '').trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
          state.settings.anchorDate = v;
          saveSettings();
          loadData(false);
        }
      } else if (t.id === 'bottomRrrCut' || t.id === 'bottomRateCut') {
        state.settings.rrrCut = !!$('bottomRrrCut')?.checked;
        state.settings.rateCut = !!$('bottomRateCut')?.checked;
        saveSettings();
        loadData(false);
      }
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && state.open) closeModal();
    });
  }

  function init() {
    if (!$('bottomModal')) return;
    loadSettings();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
