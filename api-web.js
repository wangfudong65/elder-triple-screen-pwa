"use strict";
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };

  // src/backend/indicators.js
  var require_indicators = __commonJS({
    "src/backend/indicators.js"(exports, module) {
      "use strict";
      function ema(values, period) {
        const out = new Array(values.length);
        if (!values.length) return out;
        const k = 2 / (period + 1);
        let prev = values[0];
        out[0] = prev;
        for (let i = 1; i < values.length; i++) {
          prev = values[i] * k + prev * (1 - k);
          out[i] = prev;
        }
        return out;
      }
      function macd(closes, fast = 12, slow = 26, signal = 9) {
        const emaFast = ema(closes, fast);
        const emaSlow = ema(closes, slow);
        const dif = closes.map((_, i) => emaFast[i] - emaSlow[i]);
        const dea = ema(dif, signal);
        const hist = dif.map((v, i) => 2 * (v - dea[i]));
        return { dif, dea, hist };
      }
      function smaNullable(values, period) {
        const out = new Array(values.length).fill(null);
        for (let i = period - 1; i < values.length; i++) {
          let sum = 0;
          let ok = true;
          for (let j = i - period + 1; j <= i; j++) {
            if (values[j] == null) {
              ok = false;
              break;
            }
            sum += values[j];
          }
          if (ok) out[i] = sum / period;
        }
        return out;
      }
      function stochastic(bars, period = 14, kSmooth = 3, dSmooth = 3) {
        const raw = new Array(bars.length).fill(null);
        for (let i = period - 1; i < bars.length; i++) {
          let hh = -Infinity;
          let ll = Infinity;
          for (let j = i - period + 1; j <= i; j++) {
            if (bars[j].h > hh) hh = bars[j].h;
            if (bars[j].l < ll) ll = bars[j].l;
          }
          const range = hh - ll;
          raw[i] = range === 0 ? 50 : (bars[i].c - ll) / range * 100;
        }
        const k = smaNullable(raw, kSmooth);
        const d = smaNullable(k, dSmooth);
        return { k, d, raw };
      }
      function atr(bars, period = 14) {
        const out = new Array(bars.length).fill(null);
        if (bars.length < period) return out;
        const tr = bars.map((b, i) => {
          if (i === 0) return b.h - b.l;
          const pc = bars[i - 1].c;
          return Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc));
        });
        let sum = 0;
        for (let i = 0; i < period; i++) sum += tr[i];
        out[period - 1] = sum / period;
        for (let i = period; i < bars.length; i++) {
          out[i] = (out[i - 1] * (period - 1) + tr[i]) / period;
        }
        return out;
      }
      function forceIndex(bars, period = 2) {
        if (!bars.length) return [];
        const raw = bars.map((b, i) => i === 0 ? 0 : (b.c - bars[i - 1].c) * (b.v || 0));
        return ema(raw, Math.max(1, period));
      }
      function elderRay(bars, period = 13) {
        const avg = ema(bars.map((b) => b.c), Math.max(1, period));
        return {
          ema: avg,
          bull: bars.map((b, i) => b.h - avg[i]),
          bear: bars.map((b, i) => b.l - avg[i])
        };
      }
      function impulseSystem(bars, { emaPeriod = 13, fast = 12, slow = 26, signal = 9 } = {}) {
        const closes = bars.map((b) => b.c);
        const e = ema(closes, Math.max(1, emaPeriod));
        const m = macd(closes, fast, slow, signal);
        const out = new Array(bars.length).fill(0);
        for (let i = 1; i < bars.length; i++) {
          const emaUp = e[i] > e[i - 1];
          const emaDown = e[i] < e[i - 1];
          const histUp = m.hist[i] > m.hist[i - 1];
          const histDown = m.hist[i] < m.hist[i - 1];
          if (emaUp && histUp) out[i] = 1;
          else if (emaDown && histDown) out[i] = -1;
          else out[i] = 0;
        }
        return out;
      }
      module.exports = { ema, macd, stochastic, atr, smaNullable, forceIndex, elderRay, impulseSystem };
    }
  });

  // src/backend/strategy.js
  var require_strategy = __commonJS({
    "src/backend/strategy.js"(exports, module) {
      "use strict";
      var { ema, macd, stochastic, atr, forceIndex, elderRay, impulseSystem } = require_indicators();
      var DEFAULT_PARAMS = Object.freeze({
        weeklyFast: 12,
        weeklySlow: 26,
        weeklySignal: 9,
        stochPeriod: 14,
        stochK: 3,
        stochD: 3,
        oversold: 30,
        overbought: 70,
        entryWindow: 5,
        atrPeriod: 14,
        atrMult: 2,
        emaPeriod: 13,
        forceShort: 2,
        forceLong: 13
      });
      var PARAM_RULES = Object.freeze({
        weeklyFast: { min: 2, max: 60, def: 12, int: true },
        weeklySlow: { min: 5, max: 120, def: 26, int: true },
        weeklySignal: { min: 2, max: 30, def: 9, int: true },
        stochPeriod: { min: 2, max: 60, def: 14, int: true },
        stochK: { min: 1, max: 20, def: 3, int: true },
        stochD: { min: 1, max: 20, def: 3, int: true },
        oversold: { min: 5, max: 45, def: 30, int: true },
        overbought: { min: 55, max: 95, def: 70, int: true },
        entryWindow: { min: 1, max: 30, def: 5, int: true },
        atrPeriod: { min: 2, max: 60, def: 14, int: true },
        atrMult: { min: 0.5, max: 6, def: 2, int: false },
        emaPeriod: { min: 2, max: 60, def: 13, int: true },
        forceShort: { min: 1, max: 20, def: 2, int: true },
        forceLong: { min: 5, max: 60, def: 13, int: true }
      });
      function normalizeParams(userParams = {}) {
        const src = userParams && typeof userParams === "object" ? userParams : {};
        const out = {};
        for (const [key, rule] of Object.entries(PARAM_RULES)) {
          let n = Number(src[key]);
          if (!Number.isFinite(n)) n = rule.def;
          n = rule.int ? Math.round(n) : Math.round(n * 10) / 10;
          out[key] = Math.min(rule.max, Math.max(rule.min, n));
        }
        if (out.weeklyFast >= out.weeklySlow) {
          out.weeklyFast = Math.max(2, out.weeklySlow - 1);
          if (out.weeklyFast >= out.weeklySlow) out.weeklySlow = Math.min(120, out.weeklyFast + 1);
        }
        if (out.oversold >= out.overbought) {
          out.oversold = DEFAULT_PARAMS.oversold;
          out.overbought = DEFAULT_PARAMS.overbought;
        }
        if (out.forceShort >= out.forceLong) {
          out.forceShort = Math.max(1, out.forceLong - 1);
        }
        return out;
      }
      var round3 = (v) => Math.round(v * 1e3) / 1e3;
      var fmt = (v) => v == null ? "\u2014" : Number(v).toFixed(2);
      function weekKey(dateStr) {
        const d = /* @__PURE__ */ new Date(dateStr + "T00:00:00Z");
        const day = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() - (day - 1));
        return d.toISOString().slice(0, 10);
      }
      function lastWeeklyIndexOnOrBefore(wDates, dateStr) {
        let lo = 0;
        let hi = wDates.length - 1;
        let ans = -1;
        while (lo <= hi) {
          const mid = lo + hi >> 1;
          if (wDates[mid] <= dateStr) {
            ans = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        return ans;
      }
      function analyze2(daily, weekly, userParams = {}) {
        const params = normalizeParams(userParams);
        if (!Array.isArray(daily) || daily.length === 0) throw new Error("\u7F3A\u5C11\u65E5\u7EBF\u6570\u636E");
        if (!Array.isArray(weekly) || weekly.length === 0) throw new Error("\u7F3A\u5C11\u5468\u7EBF\u6570\u636E");
        const minWarmup = params.weeklySlow + params.weeklySignal - 1;
        const weeklyMacd = macd(
          weekly.map((b) => b.c),
          params.weeklyFast,
          params.weeklySlow,
          params.weeklySignal
        );
        const weeklyTide = new Array(weekly.length).fill(0);
        for (let i = 0; i < weekly.length; i++) {
          if (i < minWarmup) {
            weeklyTide[i] = 0;
            continue;
          }
          const diff = weeklyMacd.hist[i] - weeklyMacd.hist[i - 1];
          if (diff > 0) weeklyTide[i] = 1;
          else if (diff < 0) weeklyTide[i] = -1;
          else weeklyTide[i] = weeklyTide[i - 1] || 0;
        }
        const wDates = weekly.map((b) => b.t);
        const tides = new Array(daily.length).fill(0);
        for (let i = 0; i < daily.length; i++) {
          const d = daily[i].t;
          const j = lastWeeklyIndexOnOrBefore(wDates, d);
          if (j < 0) {
            tides[i] = 0;
            continue;
          }
          if (weekKey(wDates[j]) === weekKey(d)) {
            tides[i] = weeklyTide[j];
            continue;
          }
          if (j < minWarmup) {
            tides[i] = 0;
            continue;
          }
          const closes = weekly.slice(0, j + 1).map((b) => b.c);
          closes.push(daily[i].c);
          const m = macd(closes, params.weeklyFast, params.weeklySlow, params.weeklySignal);
          const histNow = m.hist[m.hist.length - 1];
          const histPrev = weeklyMacd.hist[j];
          if (histNow > histPrev) tides[i] = 1;
          else if (histNow < histPrev) tides[i] = -1;
          else tides[i] = weeklyTide[j] || 0;
        }
        const stoch = stochastic(daily, params.stochPeriod, params.stochK, params.stochD);
        const atrVals = atr(daily, params.atrPeriod);
        const dailyCloses = daily.map((b) => b.c);
        const weeklyCloses = weekly.map((b) => b.c);
        const dailyEma = ema(dailyCloses, params.emaPeriod);
        const weeklyEma = ema(weeklyCloses, params.emaPeriod);
        const dailyForce = {
          short: forceIndex(daily, params.forceShort),
          long: forceIndex(daily, params.forceLong)
        };
        const weeklyForce = {
          short: forceIndex(weekly, params.forceShort),
          long: forceIndex(weekly, params.forceLong)
        };
        const dailyElderRay = elderRay(daily, params.emaPeriod);
        const weeklyElderRay = elderRay(weekly, params.emaPeriod);
        const impulseOpts = {
          emaPeriod: params.emaPeriod,
          fast: params.weeklyFast,
          slow: params.weeklySlow,
          signal: params.weeklySignal
        };
        const dailyImpulse = impulseSystem(daily, impulseOpts);
        const weeklyImpulse = impulseSystem(weekly, impulseOpts);
        const signals = [];
        const trades = [];
        let setup = null;
        let pos = null;
        for (let i = 0; i < daily.length; i++) {
          const b = daily[i];
          const tide = tides[i];
          const K2 = stoch.k[i];
          const Kp2 = i > 0 ? stoch.k[i - 1] : null;
          if (tide !== 1) setup = null;
          if (pos) {
            let exit = null;
            if (b.l <= pos.stop) {
              exit = { price: pos.stop, reason: "\u89E6\u53D1\u6B62\u635F", kind: "stop" };
            } else if (tide === -1) {
              exit = { price: b.c, reason: "\u5468\u7EBF MACD \u67F1\u8F6C\u8DCC\uFF0C\u8D8B\u52BF\u79BB\u573A", kind: "trend" };
            } else if (tide === 1 && K2 != null && Kp2 != null && Kp2 >= params.overbought && K2 < Kp2) {
              exit = { price: b.c, reason: "\u65E5\u7EBF\u632F\u8361\u8D85\u4E70\u56DE\u843D\uFF0C\u6B62\u76C8\u79BB\u573A", kind: "overbought" };
            }
            if (exit) {
              signals.push({
                index: i,
                date: b.t,
                type: "sell",
                price: round3(exit.price),
                reason: exit.reason,
                kind: exit.kind
              });
              trades.push({
                buyDate: pos.entryDate,
                buyPrice: round3(pos.entryPrice),
                sellDate: b.t,
                sellPrice: round3(exit.price),
                pnlPct: Math.round((exit.price - pos.entryPrice) / pos.entryPrice * 1e4) / 100,
                bars: i - pos.entryIndex,
                reason: exit.reason,
                open: false
              });
              pos = null;
              setup = null;
            }
          }
          if (tide === 1 && K2 != null && Kp2 != null) {
            const turnedUpFromOversold = Kp2 < params.oversold && K2 > Kp2;
            if (turnedUpFromOversold) {
              setup = { index: i, expire: i + params.entryWindow };
            } else if (setup && K2 >= params.overbought) {
              setup = null;
            }
          }
          if (!pos && tide === 1 && setup && i > setup.index && i <= setup.expire && i >= 1) {
            const prevHigh2 = daily[i - 1].h;
            if (b.h > prevHigh2) {
              const fill = Math.max(b.o, prevHigh2);
              const atrVal = atrVals[i] != null ? atrVals[i] : atrVals[i - 1] != null ? atrVals[i - 1] : b.c * 0.02;
              const stop = fill - params.atrMult * atrVal;
              pos = { entryIndex: i, entryDate: b.t, entryPrice: fill, stop };
              signals.push({
                index: i,
                date: b.t,
                type: "buy",
                price: round3(fill),
                reason: "\u5468\u7EBF\u591A\u5934 + \u65E5\u7EBF\u8D85\u5356\u62D0\u5934 + \u7A81\u7834\u524D\u65E5\u9AD8\u70B9",
                kind: "buy"
              });
              setup = null;
            }
          }
        }
        const lastIdx = daily.length - 1;
        const last = daily[lastIdx];
        const prev = lastIdx > 0 ? daily[lastIdx - 1] : null;
        const K = stoch.k[lastIdx];
        const D = stoch.d[lastIdx];
        const Kp = lastIdx > 0 ? stoch.k[lastIdx - 1] : null;
        const tideNow = tides[lastIdx];
        const atrNow = atrVals[lastIdx] != null ? atrVals[lastIdx] : last.c * 0.02;
        const prevHigh = prev ? prev.h : null;
        const todayHighBreak = prev ? last.h > prev.h : false;
        const zone = K == null ? "unknown" : K <= params.oversold ? "oversold" : K >= params.overbought ? "overbought" : "neutral";
        let openPosition = null;
        if (pos) {
          const pnl = (last.c - pos.entryPrice) / pos.entryPrice * 100;
          openPosition = {
            entryDate: pos.entryDate,
            entryPrice: round3(pos.entryPrice),
            stop: round3(pos.stop),
            price: round3(last.c),
            pnlPct: Math.round(pnl * 100) / 100,
            bars: lastIdx - pos.entryIndex
          };
        }
        const armed = !pos && tideNow === 1 && setup && lastIdx <= setup.expire ? { setupDate: daily[setup.index].t, setupIndex: setup.index, daysLeft: setup.expire - lastIdx, triggeredToday: setup.index === lastIdx } : null;
        const breakoutLevel = armed ? armed.triggeredToday ? last.h : prevHigh : null;
        const stopRef = breakoutLevel != null ? breakoutLevel - params.atrMult * atrNow : null;
        let advice;
        if (openPosition) {
          advice = `\u6301\u4ED3\u4E2D\uFF1A${openPosition.entryDate} \u4E70\u5165 @ ${fmt(openPosition.entryPrice)}\uFF0C\u6B62\u635F\u4F4D ${fmt(openPosition.stop)}\u3002\u5173\u6CE8\u5468\u7EBF MACD \u67F1\u662F\u5426\u8F6C\u8DCC\u6216\u65E5\u7EBF\u8D85\u4E70\u56DE\u843D\u3002`;
        } else if (tideNow === -1) {
          advice = "\u7B2C\u4E00\u5C4F\u663E\u793A\u5468\u7EBF\u8D8B\u52BF\u5411\u4E0B\uFF0C\u6309\u7CFB\u7EDF\u7A7A\u4ED3\u7B49\u5F85\uFF0C\u4E0D\u9006\u52BF\u505A\u591A\u3002";
        } else if (tideNow === 0) {
          advice = "\u5468\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u6682\u65F6\u65E0\u6CD5\u5224\u65AD\u7B2C\u4E00\u5C4F\u8D8B\u52BF\u3002";
        } else if (armed) {
          if (armed.triggeredToday) {
            advice = `\u7B2C\u4E8C\u5C4F\u4ECA\u65E5\u89E6\u53D1\uFF1A\u65E5\u7EBF\u8D85\u5356\u62D0\u5934\u5411\u4E0A\u3002\u7B49\u5F85\u7B2C\u4E09\u5C4F\u786E\u8BA4\u2014\u2014\u6B21\u65E5\u82E5\u7A81\u7834\u4ECA\u65E5\u9AD8\u70B9 ${fmt(last.h)} \u53EF\u4E70\u5165\uFF0C\u6B62\u635F\u53C2\u8003 ${fmt(stopRef)}\u3002`;
          } else {
            advice = `\u7B2C\u4E8C\u5C4F\u5DF2\u5C31\u7EEA\uFF08${armed.setupDate} \u8D85\u5356\u62D0\u5934\uFF09\uFF0C\u7B49\u5F85\u7B2C\u4E09\u5C4F\u786E\u8BA4\uFF1A\u7A81\u7834\u524D\u4E00\u65E5\u9AD8\u70B9 ${fmt(prevHigh)} \u53EF\u6302\u4E70\u5165\u6B62\u635F\u5355\uFF0C\u6B62\u635F\u53C2\u8003 ${fmt(stopRef)}\u3002`;
          }
        } else if (K != null && K <= params.oversold) {
          advice = `\u5468\u7EBF\u591A\u5934\uFF08\u7B2C\u4E00\u5C4F\u901A\u8FC7\uFF09\uFF0C\u65E5\u7EBF\u5904\u4E8E\u8D85\u5356\u533A\uFF08%K ${fmt(K)}\uFF09\uFF0C\u7B49\u5F85\u632F\u8361\u6307\u6807\u62D0\u5934\u5411\u4E0A\u5F62\u6210\u7B2C\u4E8C\u5C4F\u4FE1\u53F7\u3002`;
        } else {
          advice = `\u5468\u7EBF\u591A\u5934\uFF08\u7B2C\u4E00\u5C4F\u901A\u8FC7\uFF09\uFF0C\u7B49\u5F85\u65E5\u7EBF\u56DE\u843D\u81F3\u8D85\u5356\u533A\uFF08%K < ${params.oversold}\uFF09\u5E76\u62D0\u5934\u5411\u4E0A\u3002`;
        }
        const closedTrades = trades.filter((t) => !t.open);
        const wins = closedTrades.filter((t) => t.pnlPct > 0).length;
        const stats = {
          closedTrades: closedTrades.length,
          wins,
          winRate: closedTrades.length ? Math.round(wins / closedTrades.length * 1e3) / 10 : null,
          totalPnlPct: Math.round(closedTrades.reduce((s, t) => s + t.pnlPct, 0) * 100) / 100
        };
        const wLastIdx = weekly.length - 1;
        const weeklyStatus = {
          date: weekly[wLastIdx].t,
          dif: weeklyMacd.dif[wLastIdx],
          dea: weeklyMacd.dea[wLastIdx],
          hist: weeklyMacd.hist[wLastIdx],
          histPrev: wLastIdx > 0 ? weeklyMacd.hist[wLastIdx - 1] : null,
          tide: weeklyTide[wLastIdx]
        };
        const emaNow = dailyEma[lastIdx];
        const emaPrev = lastIdx > 0 ? dailyEma[lastIdx - 1] : null;
        const forceShortNow = dailyForce.short[lastIdx];
        const forceLongNow = dailyForce.long[lastIdx];
        const elder = {
          ema: emaNow,
          emaPrev,
          emaRising: emaPrev != null ? emaNow > emaPrev : null,
          forceShort: forceShortNow,
          forceShortPrev: lastIdx > 0 ? dailyForce.short[lastIdx - 1] : null,
          forceLong: forceLongNow,
          bull: dailyElderRay.bull[lastIdx],
          bear: dailyElderRay.bear[lastIdx],
          impulse: dailyImpulse[lastIdx]
        };
        return {
          params,
          signals,
          trades,
          stats,
          openPosition,
          weeklyMacd,
          weeklyTide,
          dailyStoch: { k: stoch.k, d: stoch.d },
          dailyTides: tides,
          weeklyStatus,
          dailyEma,
          weeklyEma,
          dailyForce,
          weeklyForce,
          dailyElderRay,
          weeklyElderRay,
          dailyImpulse,
          weeklyImpulse,
          elder,
          status: {
            date: last.t,
            tide: tideNow,
            k: K,
            d: D,
            kPrev: Kp,
            zone,
            turnedUp: K != null && Kp != null ? K > Kp : null,
            turnedDown: K != null && Kp != null ? K < Kp : null,
            armed,
            todayHighBreak,
            todayHigh: last.h,
            prevHigh,
            lastClose: last.c,
            atr: atrNow,
            breakoutLevel,
            stopRef,
            advice
          }
        };
      }
      module.exports = { analyze: analyze2, DEFAULT_PARAMS, PARAM_RULES, normalizeParams, weekKey };
    }
  });

  // src/web/api-web.js
  var { analyze } = require_strategy();
  var KLINE_HOST = "https://web.ifzq.gtimg.cn";
  var QUOTE_HOST = "https://qt.gtimg.cn";
  function decodeEscaped(str) {
    return String(str || "").replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  async function fetchWithTimeout(url, { timeout = 12e3, encoding = "utf-8" } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      let text;
      try {
        text = new TextDecoder(encoding).decode(new Uint8Array(buf));
      } catch {
        text = new TextDecoder("utf-8").decode(new Uint8Array(buf));
      }
      return text;
    } finally {
      clearTimeout(timer);
    }
  }
  function directCandidate(query) {
    const q = String(query || "").trim().toLowerCase();
    if (/^\d{6}$/.test(q)) {
      if (/^(6|9)/.test(q)) return { code: q, name: q, symbol: "sh" + q, market: "\u6CAAA", quoteId: "1." + q };
      if (/^(0|2|3)/.test(q)) return { code: q, name: q, symbol: "sz" + q, market: "\u6DF1A", quoteId: "0." + q };
    }
    if (/^\d{5}$/.test(q)) {
      return { code: q, name: q, symbol: "hk" + q, market: "\u6E2F\u80A1", quoteId: "116." + q };
    }
    const m = /^(sh|sz|hk)(\d{5,6})$/.exec(q);
    if (m) {
      const sym = m[1] + m[2];
      const market = m[1] === "sh" ? "\u6CAAA" : m[1] === "sz" ? "\u6DF1A" : "\u6E2F\u80A1";
      const code = m[1] === "hk" ? m[2].padStart(5, "0") : m[2];
      return { code, name: code, symbol: sym, market, quoteId: null };
    }
    return null;
  }
  function parseSmartbox(value) {
    const text = String(value || "");
    if (!text || text === "N") return [];
    const out = [];
    for (const raw of text.split("^")) {
      const f = raw.split("~");
      if (f.length < 5) continue;
      const [mkt, code, rawName, , type] = f;
      const name = decodeEscaped(rawName);
      let symbol = null;
      let market = null;
      if (mkt === "sh" && type === "GP-A") {
        symbol = "sh" + code;
        market = "\u6CAAA";
      } else if (mkt === "sz" && type === "GP-A") {
        symbol = "sz" + code;
        market = "\u6DF1A";
      } else if (mkt === "hk" && type === "GP") {
        symbol = "hk" + code.padStart(5, "0");
        market = "\u6E2F\u80A1";
      } else {
        continue;
      }
      out.push({ code, name, symbol, market, quoteId: null });
    }
    return out;
  }
  function searchTencentJsonp(query) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        script.onload = null;
        script.onerror = null;
        if (script.parentNode) script.parentNode.removeChild(script);
        try {
          delete window.v_hint;
        } catch {
          window.v_hint = void 0;
        }
      };
      const finish = (fn, arg) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(arg);
      };
      const timer = setTimeout(() => finish(reject, new Error("\u641C\u7D22\u8D85\u65F6")), 8e3);
      script.charset = "gbk";
      script.onload = () => {
        try {
          const value = typeof window.v_hint === "string" ? window.v_hint : "";
          finish(resolve, parseSmartbox(value));
        } catch (e) {
          finish(reject, e);
        }
      };
      script.onerror = () => finish(reject, new Error("\u641C\u7D22\u8BF7\u6C42\u5931\u8D25"));
      script.src = `https://smartbox.gtimg.cn/s3/?q=${encodeURIComponent(query)}&t=all&_=${Date.now()}`;
      document.head.appendChild(script);
    });
  }
  function dedupe(list) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const c of list) {
      if (!c || !c.symbol || seen.has(c.symbol)) continue;
      seen.add(c.symbol);
      out.push(c);
    }
    return out;
  }
  async function resolveStock(query) {
    const q = String(query || "").trim();
    if (!q) throw new Error("\u8BF7\u8F93\u5165\u80A1\u7968\u4EE3\u7801\u6216\u540D\u79F0");
    const direct = directCandidate(q);
    let candidates = [];
    let searchError = null;
    let anySuccess = false;
    try {
      candidates = await searchTencentJsonp(q);
      anySuccess = true;
    } catch (e) {
      searchError = e;
    }
    if (direct) {
      const named = candidates.find((c) => c.symbol === direct.symbol);
      candidates = dedupe([
        named ? { ...direct, name: named.name, quoteId: named.quoteId || direct.quoteId } : direct,
        ...candidates
      ]);
    }
    candidates = dedupe(candidates);
    if (!candidates.length) {
      if (!anySuccess && searchError) throw new Error("\u80A1\u7968\u641C\u7D22\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u8FDE\u63A5\u540E\u91CD\u8BD5");
      throw new Error("\u672A\u627E\u5230\u5339\u914D\u7684\u80A1\u7968\uFF08\u76EE\u524D\u652F\u6301\u6CAA\u6DF1 A \u80A1\u4E0E\u6E2F\u80A1\uFF09");
    }
    return candidates.slice(0, 8);
  }
  function parseKlineRows(rows) {
    const map = /* @__PURE__ */ new Map();
    for (const row of rows || []) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const t = String(row[0]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) continue;
      const o = Number(row[1]);
      const c = Number(row[2]);
      const h = Number(row[3]);
      const l = Number(row[4]);
      const v = Number(row[5]);
      if (![o, c, h, l].every(Number.isFinite)) continue;
      if (o <= 0 || c <= 0 || h <= 0 || l <= 0 || h < l) continue;
      map.set(t, { t, o, h, l, c, v: Number.isFinite(v) ? v : 0 });
    }
    return Array.from(map.values()).sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
  }
  async function fetchKline(symbol, period, count) {
    const url = `${KLINE_HOST}/appstock/app/fqkline/get?param=${symbol},${period},,,${count},qfq`;
    const json = JSON.parse(await fetchWithTimeout(url, { timeout: 15e3 }));
    const node = json?.data?.[symbol];
    if (!node) throw new Error("\u672A\u83B7\u53D6\u5230 K \u7EBF\u6570\u636E");
    const rows = node["qfq" + period] || node[period] || [];
    const bars = parseKlineRows(rows);
    if (!bars.length) throw new Error("\u672A\u83B7\u53D6\u5230\u6709\u6548\u7684 K \u7EBF\u6570\u636E");
    return bars;
  }
  async function fetchQuote(symbol) {
    const text = await fetchWithTimeout(`${QUOTE_HOST}/q=${symbol}`, { encoding: "gbk", timeout: 8e3 });
    const m = new RegExp(`v_${symbol}="([^"]*)"`).exec(text);
    if (!m) return null;
    const f = m[1].split("~");
    if (f.length < 35) return null;
    const num = (x) => {
      const n = parseFloat(x);
      return Number.isFinite(n) ? n : null;
    };
    return {
      name: f[1] || null,
      code: f[2] || null,
      price: num(f[3]),
      prevClose: num(f[4]),
      open: num(f[5]),
      time: f[30] || null,
      change: num(f[31]),
      changePct: num(f[32]),
      high: num(f[33]),
      low: num(f[34])
    };
  }
  function normalizeStockInput(input) {
    if (typeof input === "string") return null;
    if (input && typeof input === "object" && typeof input.symbol === "string") {
      if (!/^(sh|sz)\d{6}$/.test(input.symbol) && !/^hk\d{5}$/.test(input.symbol)) return null;
      return input;
    }
    return null;
  }
  async function loadStock(input, userParams = {}) {
    let candidate = normalizeStockInput(input);
    if (!candidate) {
      const query = typeof input === "string" ? input : input?.code || "";
      const list = await resolveStock(query);
      candidate = list[0];
    }
    let daily;
    let weekly;
    let quote = null;
    try {
      [daily, weekly] = await Promise.all([
        fetchKline(candidate.symbol, "day", 800),
        fetchKline(candidate.symbol, "week", 600)
      ]);
    } catch (e) {
      throw new Error("\u884C\u60C5\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u8FDE\u63A5\u540E\u91CD\u8BD5");
    }
    try {
      quote = await fetchQuote(candidate.symbol);
    } catch {
      quote = null;
    }
    if (daily.length < 60) throw new Error("\u8BE5\u80A1\u7968\u884C\u60C5\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u4E09\u91CD\u8FC7\u6EE4\u7F51\u6307\u6807");
    if (!weekly.length) throw new Error("\u8BE5\u80A1\u7968\u5468\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u7B2C\u4E00\u5C4F\u8D8B\u52BF");
    const lastDailyDate = daily[daily.length - 1].t;
    const weeklyTrimmed = weekly.filter((b) => b.t <= lastDailyDate);
    if (!weeklyTrimmed.length) throw new Error("\u8BE5\u80A1\u7968\u5468\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u7B2C\u4E00\u5C4F\u8D8B\u52BF");
    const analysis = analyze(daily, weeklyTrimmed, userParams);
    const name = candidate.name && candidate.name !== candidate.code ? candidate.name : quote && quote.name || candidate.code;
    const last = daily[daily.length - 1];
    const prev = daily.length > 1 ? daily[daily.length - 2] : null;
    const price = quote && quote.price ? quote.price : last.c;
    const prevClose = quote && quote.prevClose ? quote.prevClose : prev ? prev.c : last.o;
    const changePct = prevClose ? (price - prevClose) / prevClose * 100 : 0;
    return {
      stock: {
        code: candidate.code,
        name,
        symbol: candidate.symbol,
        market: candidate.market
      },
      quote: {
        price,
        prevClose,
        changePct: Math.round(changePct * 100) / 100,
        high: quote && quote.high ? quote.high : last.h,
        low: quote && quote.low ? quote.low : last.l,
        open: quote && quote.open ? quote.open : last.o,
        time: quote && quote.time ? quote.time : last.t,
        date: last.t
      },
      daily,
      weekly: weeklyTrimmed,
      analysis
    };
  }
  window.api = {
    async search(q) {
      try {
        return { ok: true, data: await resolveStock(q) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async load(input, params) {
      try {
        return { ok: true, data: await loadStock(input, params || {}) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    }
  };
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
      });
    });
  }
})();
