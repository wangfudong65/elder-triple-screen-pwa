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
      function rsi(values, period = 14) {
        const out = new Array(values.length).fill(null);
        if (!Array.isArray(values) || values.length <= period) return out;
        let gain = 0;
        let loss = 0;
        for (let i = 1; i <= period; i++) {
          const diff = values[i] - values[i - 1];
          if (diff >= 0) gain += diff;
          else loss -= diff;
        }
        let avgGain = gain / period;
        let avgLoss = loss / period;
        out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
        for (let i = period + 1; i < values.length; i++) {
          const diff = values[i] - values[i - 1];
          const up = diff > 0 ? diff : 0;
          const down = diff < 0 ? -diff : 0;
          avgGain = (avgGain * (period - 1) + up) / period;
          avgLoss = (avgLoss * (period - 1) + down) / period;
          out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
        }
        return out;
      }
      module.exports = { ema, macd, stochastic, atr, smaNullable, forceIndex, elderRay, impulseSystem, rsi };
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

  // src/backend/convertible.js
  var require_convertible = __commonJS({
    "src/backend/convertible.js"(exports, module) {
      "use strict";
      var DC_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get";
      var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
      var CB_META_COLUMNS = "SECURITY_CODE,SECURITY_NAME_ABBR,RATING,EXPIRE_DATE,LISTING_DATE,DELIST_DATE,ACTUAL_ISSUE_SCALE,CONVERT_STOCK_CODE,SECURITY_SHORT_NAME,INITIAL_TRANSFER_PRICE,INTEREST_RATE_EXPLAIN,REDEEM_CLAUSE,COUPON_IR,PAR_VALUE,PAY_INTEREST_DAY";
      var CB_QUOTE_COLUMNS = "f2~01~CONVERT_STOCK_CODE~CONVERT_STOCK_PRICE,f235~10~SECURITY_CODE~TRANSFER_PRICE,f236~10~SECURITY_CODE~TRANSFER_VALUE,f2~10~SECURITY_CODE~CURRENT_BOND_PRICE,f237~10~SECURITY_CODE~TRANSFER_PREMIUM_RATIO,f239~10~SECURITY_CODE~RESALE_TRIG_PRICE,f240~10~SECURITY_CODE~REDEEM_TRIG_PRICE,f23~01~CONVERT_STOCK_CODE~PBV_RATIO";
      var isNode = () => typeof process !== "undefined" && !!(process.versions && process.versions.node);
      async function fetchJson(url, { timeout = 15e3 } = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
          const headers = isNode() ? { "User-Agent": UA } : {};
          const res = await fetch(url, { headers, signal: controller.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.json();
        } finally {
          clearTimeout(timer);
        }
      }
      async function fetchText(url, { timeout = 15e3 } = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
          const headers = isNode() ? { "User-Agent": UA } : {};
          const res = await fetch(url, { headers, signal: controller.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.text();
        } finally {
          clearTimeout(timer);
        }
      }
      var num = (x) => {
        if (x == null || x === "") return null;
        const n = Number(x);
        return Number.isFinite(n) ? n : null;
      };
      var round = (v, digits = 2) => {
        if (!Number.isFinite(Number(v))) return null;
        const p = 10 ** digits;
        return Math.round(Number(v) * p) / p;
      };
      function toBondSecucode(bondCode) {
        const code = String(bondCode || "").trim();
        if (/^11/.test(code)) return `${code}.SH`;
        if (/^12/.test(code)) return `${code}.SZ`;
        return null;
      }
      function toSecucode(stockCode) {
        const code = String(stockCode || "").trim();
        if (/^6/.test(code)) return `${code}.SH`;
        if (/^(0|3)/.test(code)) return `${code}.SZ`;
        if (/^(4|8|9)/.test(code)) return `${code}.BJ`;
        return `${code}.SH`;
      }
      function parseDateMs(value) {
        if (!value) return null;
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
        if (!m) return null;
        return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      }
      function normalizeBondRating(value) {
        const s = String(value || "").trim().toUpperCase();
        if (!s) return null;
        const m = /^(AAA|AA\+|AA-|AA|A\+|A-|A|BBB\+|BBB-|BBB|BB\+|BB-|BB|B\+|B-|B|CCC|CC|C)/.exec(s);
        return m ? m[1] : s;
      }
      var CN_DIGITS = { \u4E00: 1, \u4E8C: 2, \u4E09: 3, \u56DB: 4, \u4E94: 5, \u516D: 6, \u4E03: 7, \u516B: 8, \u4E5D: 9, \u5341: 10 };
      function parseChineseNumber(s) {
        const t = String(s || "").trim();
        if (/^\d+$/.test(t)) return Number(t);
        if (t === "\u5341") return 10;
        if (t.includes("\u5341")) {
          const [a, b] = t.split("\u5341");
          const tens = a ? CN_DIGITS[a] || 0 : 1;
          const ones = b ? CN_DIGITS[b] || 0 : 0;
          return tens * 10 + ones;
        }
        return CN_DIGITS[t] || null;
      }
      function parseCouponRates(text) {
        const s = String(text || "");
        if (!s) return null;
        const out = [];
        const re = /第\s*([一二三四五六七八九十\d]+)\s*年\s*([0-9]+(?:\.[0-9]+)?)\s*%/g;
        let m;
        while (m = re.exec(s)) {
          const year = parseChineseNumber(m[1]);
          if (!year || year < 1 || year > 30) continue;
          out[year - 1] = Number(m[2]) / 100;
        }
        if (!out.length) return null;
        for (let i = 0; i < out.length; i++) {
          if (out[i] == null) return null;
        }
        return out;
      }
      function parseRedeemPercent(text) {
        const s = String(text || "");
        if (!s) return null;
        let m = /到期赎回[^。；;]{0,180}?面值(?:的)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/.exec(s);
        if (m) return Number(m[1]);
        m = /面值(?:的)?\s*([0-9]+(?:\.[0-9]+)?)\s*%[^。；;]{0,60}?赎回/.exec(s);
        if (m) return Number(m[1]);
        return null;
      }
      function calcYtm({ price, expireDate, couponRates, redeemPercent, fallbackCoupon, nowMs = Date.now() } = {}) {
        const p = num(price);
        if (p == null || p <= 0) return null;
        const expireMs = parseDateMs(expireDate);
        if (expireMs == null || expireMs <= nowMs) return null;
        const expire = new Date(expireMs);
        const expireYear = expire.getUTCFullYear();
        const expireMonth = expire.getUTCMonth();
        const expireDay = expire.getUTCDate();
        let rates = Array.isArray(couponRates) && couponRates.length ? couponRates.slice() : null;
        if (!rates && num(fallbackCoupon) != null) {
          const years = Math.max(1, Math.ceil((expireMs - nowMs) / (365.25 * 86400 * 1e3)));
          rates = new Array(years).fill(num(fallbackCoupon) / 100);
        }
        if (!rates || !rates.length) return null;
        const n = rates.length;
        const dates = [];
        for (let k = 1; k <= n; k++) {
          dates.push(Date.UTC(expireYear - (n - k), expireMonth, expireDay));
        }
        if (dates[dates.length - 1] <= nowMs) return null;
        const redeem = redeemPercent != null && redeemPercent > 0 ? redeemPercent : 100 + rates[n - 1] * 100;
        let nextIdx = dates.findIndex((d) => d > nowMs);
        if (nextIdx < 0) return null;
        const prevDate = nextIdx > 0 ? dates[nextIdx - 1] : dates[0] - 365 * 86400 * 1e3;
        const nextDate = dates[nextIdx];
        const elapsed = Math.max(0, Math.min(1, (nowMs - prevDate) / (nextDate - prevDate)));
        const accrued = 100 * rates[nextIdx] * elapsed;
        const dirtyPrice = p + accrued;
        const flows = [];
        for (let i = nextIdx; i < n; i++) {
          const t = (dates[i] - nowMs) / (365 * 86400 * 1e3);
          const cf = i === n - 1 ? redeem : 100 * rates[i];
          flows.push([t, cf]);
        }
        const npv = (y) => {
          let sum = 0;
          for (const [t, cf] of flows) sum += cf / Math.pow(1 + y, t);
          return sum - dirtyPrice;
        };
        let lo = -0.9999;
        let hi = 10;
        if (npv(lo) < 0 || npv(hi) > 0) return null;
        for (let i = 0; i < 100; i++) {
          const mid = (lo + hi) / 2;
          if (npv(mid) > 0) lo = mid;
          else hi = mid;
        }
        return round((lo + hi) / 2 * 100, 2);
      }
      async function fetchCbRows() {
        const build = (page) => `${DC_URL}?reportName=RPT_BOND_CB_LIST&columns=${CB_META_COLUMNS}&quoteColumns=${encodeURIComponent(
          CB_QUOTE_COLUMNS
        )}&quoteType=0&source=WEB&client=WEB&pageNumber=${page}&pageSize=500&sortColumns=PUBLIC_START_DATE&sortTypes=-1`;
        const first = await fetchJson(build(1));
        const pages = Math.max(1, Number(first?.result?.pages) || 1);
        const rows = Array.isArray(first?.result?.data) ? first.result.data.slice() : [];
        if (pages > 1) {
          const rest = await Promise.all(
            Array.from({ length: pages - 1 }, (_, i) => fetchJson(build(i + 2)).catch(() => null))
          );
          for (const j of rest) {
            if (Array.isArray(j?.result?.data)) rows.push(...j.result.data);
          }
        }
        return rows;
      }
      function mergeCbList(rows, nowMs = Date.now(), remainingMap = null) {
        const seen = /* @__PURE__ */ new Set();
        const items = [];
        for (const r of rows || []) {
          const code = String(r?.SECURITY_CODE || "");
          if (!code || seen.has(code)) continue;
          const price = num(r.CURRENT_BOND_PRICE);
          const premiumPct = num(r.TRANSFER_PREMIUM_RATIO);
          if (price == null || price <= 0 || premiumPct == null) continue;
          if (r.DELIST_DATE) continue;
          const listingMs = parseDateMs(r.LISTING_DATE);
          if (listingMs != null && listingMs > nowMs) continue;
          const expireMs = parseDateMs(r.EXPIRE_DATE);
          const remainingYears = expireMs ? (expireMs - nowMs) / (365.25 * 86400 * 1e3) : null;
          if (remainingYears != null && remainingYears <= 0) continue;
          const couponRates = parseCouponRates(r.INTEREST_RATE_EXPLAIN);
          const redeemPercent = parseRedeemPercent(r.REDEEM_CLAUSE);
          const ytm = calcYtm({
            price,
            expireDate: r.EXPIRE_DATE,
            couponRates,
            redeemPercent,
            fallbackCoupon: num(r.COUPON_IR),
            nowMs
          });
          seen.add(code);
          items.push({
            code,
            name: String(r.SECURITY_NAME_ABBR || code),
            price: round(price, 3),
            premiumPct: round(premiumPct, 2),
            conversionValue: round(num(r.TRANSFER_VALUE), 2),
            transferPrice: round(num(r.TRANSFER_PRICE), 3),
            doubleLow: round(price + premiumPct, 2),
            stockCode: String(r.CONVERT_STOCK_CODE || ""),
            stockName: String(r.SECURITY_SHORT_NAME || ""),
            stockPrice: round(num(r.CONVERT_STOCK_PRICE), 3),
            pbRatio: round(num(r.PBV_RATIO), 2),
            rating: normalizeBondRating(r.RATING),
            issueScale: round(num(r.ACTUAL_ISSUE_SCALE), 2),
            expireDate: r.EXPIRE_DATE ? String(r.EXPIRE_DATE).slice(0, 10) : null,
            listingDate: r.LISTING_DATE ? String(r.LISTING_DATE).slice(0, 10) : null,
            remainingYears: remainingYears != null ? round(remainingYears, 2) : null,
            remainingScale: remainingMap && remainingMap.has(code) ? remainingMap.get(code) : null,
            redeemPercent: redeemPercent != null ? round(redeemPercent, 2) : null,
            ytm
          });
        }
        items.sort((a, b) => a.doubleLow - b.doubleLow || a.price - b.price);
        return items;
      }
      var FIN_MAIN_COLUMNS = "SECUCODE,REPORT_DATE,REPORT_TYPE,ZCFZL,ROEJQ,XSJLL,TOTALOPERATEREVE,PARENTNETPROFIT,TOTALOPERATEREVETZ,PARENTNETPROFITTZ,LD,SD,MGJYXJJE,EPSJB,NCO_NETPROFIT,INTEREST_COVERAGE_RATIO,INTEREST_DEBT_RATIO";
      var ORG_COLUMNS = "SECUCODE,ORG_FORM,CONTROL_HOLDER,REAL_CONTROLER";
      var CB_RATING_RANK = { AAA: 6, "AA+": 5, AA: 4, "AA-": 3, "A+": 2, A: 1 };
      var FIN_BALANCE_COLUMNS = "SECUCODE,REPORT_DATE,TOTAL_ASSETS,TOTAL_LIABILITIES,TOTAL_EQUITY,MONETARYFUNDS,SHORT_LOAN,NONCURRENT_LIAB_1YEAR,SHORT_BOND_PAYABLE,BOND_PAYABLE,LONG_LOAN,LEASE_LIAB,TOTAL_CURRENT_ASSETS,TOTAL_CURRENT_LIAB,INVENTORY";
      var FIN_INCOME_COLUMNS = "SECUCODE,REPORT_DATE,INDUSTRY_NAME,TOTAL_PROFIT,FINANCE_EXPENSE";
      var FIN_CASHFLOW_COLUMNS = "SECUCODE,REPORT_DATE,NETCASH_OPERATE";
      async function mapLimit(list, limit, worker) {
        let index = 0;
        const runners = Array.from({ length: Math.min(limit, list.length) }, async () => {
          while (index < list.length) {
            const i = index++;
            await worker(list[i], i);
          }
        });
        await Promise.all(runners);
      }
      function guessLatestReportDate(nowMs = Date.now()) {
        const d = new Date(nowMs + 8 * 3600 * 1e3);
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        if (m >= 11) return `${y}-09-30`;
        if (m >= 9) return `${y}-06-30`;
        if (m >= 5) return `${y}-03-31`;
        return `${y - 1}-09-30`;
      }
      async function fetchReportBatch(reportName, columns, filter) {
        const url = `${DC_URL}?reportName=${reportName}&columns=${columns}&filter=${encodeURIComponent(
          filter
        )}&pageNumber=1&pageSize=200&sortColumns=SECUCODE&sortTypes=1`;
        const j = await fetchJson(url, { timeout: 2e4 });
        return Array.isArray(j?.result?.data) ? j.result.data : [];
      }
      function filterCbItems(items, filters) {
        if (!filters || typeof filters !== "object") return items;
        const maxDl = num(filters.maxDl);
        const maxPrice = num(filters.maxPrice);
        const minRating = filters.minRating && filters.minRating !== "all" ? String(filters.minRating) : null;
        const minRank = minRating ? CB_RATING_RANK[minRating] ?? -1 : -1;
        const excludeNear = filters.excludeNear === true;
        return items.filter((item) => {
          if (maxDl != null && item.doubleLow != null && item.doubleLow > maxDl) return false;
          if (maxPrice != null && item.price != null && item.price > maxPrice) return false;
          if (excludeNear && item.remainingYears != null && item.remainingYears < 0.5) return false;
          if (minRank >= 0) {
            const rank = CB_RATING_RANK[item.rating];
            if (rank == null || rank < minRank) return false;
          }
          return true;
        });
      }
      function classifyOwnership({ orgForm, controller, holder } = {}) {
        const form = String(orgForm || "").trim();
        const ctrl = String(controller || "").trim();
        const hold = String(holder || "").trim();
        const text = `${form} ${ctrl} ${hold}`;
        let stateOwned = false;
        let label = form || "\u672A\u77E5";
        if (/中央国有|中央国企|央企/.test(text)) {
          stateOwned = true;
          label = "\u592E\u4F01\u56FD\u8D44";
        } else if (/地方国有|地方国企|省属|市属/.test(text)) {
          stateOwned = true;
          label = "\u5730\u65B9\u56FD\u8D44";
        } else if (/国有|国资|政府|国资委|财政|事业单位|集体/.test(text)) {
          stateOwned = true;
          label = form || "\u56FD\u8D44";
        } else if (/民营|民企|私营|个人|自然人|外资|外商|合资|公众|其他/.test(form)) {
          stateOwned = false;
          label = form;
        } else if (/国资委|人民政府|财政局|国有资产|国资运营|国有资本/.test(ctrl + hold)) {
          stateOwned = true;
          label = "\u56FD\u8D44";
        }
        return {
          stateOwned,
          ownershipLabel: label,
          orgForm: form || null,
          controller: ctrl && ctrl !== "\u65E0" ? ctrl : null,
          holder: hold && hold !== "\u65E0" ? hold : null
        };
      }
      async function enrichCbItems(items, { nowMs = Date.now(), onProgress } = {}) {
        const uniqueStocks = [];
        const seenStocks = /* @__PURE__ */ new Set();
        for (const item of items) {
          if (item.stockCode && /^\d{6}$/.test(item.stockCode) && !seenStocks.has(item.stockCode)) {
            seenStocks.add(item.stockCode);
            uniqueStocks.push(item.stockCode);
          }
        }
        const ratingsTotal = items.length;
        const volsTotal = uniqueStocks.length;
        let ratingsDone = 0;
        let volsDone = 0;
        const emit = () => {
          if (typeof onProgress === "function") {
            onProgress({ ratingsDone, ratingsTotal, volsDone, volsTotal });
          }
        };
        emit();
        let reportDate = null;
        const sample = uniqueStocks.find((c) => /^\d{6}$/.test(c));
        if (sample) {
          const main = await fetchLatestReport("RPT_F10_FINANCE_MAINFINADATA", toSecucode(sample)).catch(() => null);
          if (main?.REPORT_DATE) reportDate = String(main.REPORT_DATE).slice(0, 10);
        }
        if (!reportDate) reportDate = guessLatestReportDate(nowMs);
        const secucodes = uniqueStocks.map(toSecucode);
        const bondSecuByCode = /* @__PURE__ */ new Map();
        for (const item of items) {
          const bs = toBondSecucode(item.code);
          if (bs) bondSecuByCode.set(item.code, bs);
        }
        const bondSecucodes = Array.from(new Set(bondSecuByCode.values()));
        const mainMap = /* @__PURE__ */ new Map();
        const balanceMap = /* @__PURE__ */ new Map();
        const incomeMap = /* @__PURE__ */ new Map();
        const cashflowMap = /* @__PURE__ */ new Map();
        const remainMap = /* @__PURE__ */ new Map();
        const orgMap = /* @__PURE__ */ new Map();
        const runFinancials = async () => {
          const batchSize = 40;
          const batches = [];
          for (let i = 0; i < secucodes.length; i += batchSize) batches.push(secucodes.slice(i, i + batchSize));
          await mapLimit(batches, 2, async (batch) => {
            const list = batch.map((c) => `"${c}"`).join(",");
            const secuFilter = `(SECUCODE in (${list}))`;
            const filter = `${secuFilter}(REPORT_DATE='${reportDate}')`;
            const [mainRows, balRows, incRows, cfRows, orgRows] = await Promise.all([
              fetchReportBatch("RPT_F10_FINANCE_MAINFINADATA", FIN_MAIN_COLUMNS, filter).catch(() => []),
              fetchReportBatch("RPT_F10_FINANCE_GBALANCE", FIN_BALANCE_COLUMNS, filter).catch(() => []),
              fetchReportBatch("RPT_DMSK_FN_INCOME", FIN_INCOME_COLUMNS, filter).catch(() => []),
              fetchReportBatch("RPT_DMSK_FN_CASHFLOW", FIN_CASHFLOW_COLUMNS, filter).catch(() => []),
              fetchReportBatch("RPT_F10_ORG_BASICINFO", ORG_COLUMNS, secuFilter).catch(() => [])
            ]);
            for (const r of mainRows) if (r?.SECUCODE) mainMap.set(r.SECUCODE, r);
            for (const r of balRows) if (r?.SECUCODE) balanceMap.set(r.SECUCODE, r);
            for (const r of incRows) if (r?.SECUCODE) incomeMap.set(r.SECUCODE, r);
            for (const r of cfRows) if (r?.SECUCODE) cashflowMap.set(r.SECUCODE, r);
            for (const r of orgRows) if (r?.SECUCODE) orgMap.set(r.SECUCODE, r);
          });
          const bondBatches = [];
          for (let i = 0; i < bondSecucodes.length; i += batchSize) {
            bondBatches.push(bondSecucodes.slice(i, i + batchSize));
          }
          await mapLimit(bondBatches, 2, async (batch) => {
            const list = batch.map((c) => `"${c}"`).join(",");
            const rows = await fetchReportBatch(
              "RPT_BOND_BS_INFO",
              "SECUCODE,REMAINVOL_F,BOND_BALANCE",
              `(SECUCODE in (${list}))`
            ).catch(() => []);
            for (const r of rows) {
              if (!r?.SECUCODE) continue;
              const v = num(r.REMAINVOL_F);
              if (v != null && v > 0) remainMap.set(r.SECUCODE, round(v, 2));
            }
          });
          const missingBonds = bondSecucodes.filter((b) => !remainMap.has(b));
          await mapLimit(missingBonds, 4, async (b) => {
            const rem = await fetchLatestReport("RPT_BOND_BS_INFO", b).catch(() => null);
            const rv = rem ? num(rem.REMAINVOL_F) : null;
            if (rv != null && rv > 0) remainMap.set(b, round(rv, 2));
          });
          const missing = secucodes.filter((sc) => !mainMap.has(sc) || !balanceMap.has(sc));
          await mapLimit(missing, 4, async (sc) => {
            const [main, bal, inc, cf] = await Promise.all([
              fetchLatestReport("RPT_F10_FINANCE_MAINFINADATA", sc).catch(() => null),
              fetchLatestReport("RPT_F10_FINANCE_GBALANCE", sc).catch(() => null),
              fetchLatestReport("RPT_DMSK_FN_INCOME", sc).catch(() => null),
              fetchLatestReport("RPT_DMSK_FN_CASHFLOW", sc).catch(() => null)
            ]);
            if (main) mainMap.set(sc, main);
            if (bal) balanceMap.set(sc, bal);
            if (inc) incomeMap.set(sc, inc);
            if (cf) cashflowMap.set(sc, cf);
          });
          const missingOrg = secucodes.filter((sc) => !orgMap.has(sc));
          await mapLimit(missingOrg, 4, async (sc) => {
            const org = await fetchOrgInfo(sc).catch(() => null);
            if (org) orgMap.set(sc, org);
          });
          for (const item of items) {
            const sc = item.stockCode && /^\d{6}$/.test(item.stockCode) ? toSecucode(item.stockCode) : null;
            const main = sc ? mainMap.get(sc) : null;
            const balance = sc ? balanceMap.get(sc) : null;
            const income = sc ? incomeMap.get(sc) : null;
            const cashflow = sc ? cashflowMap.get(sc) : null;
            const org = sc ? orgMap.get(sc) : null;
            const bondSecu = bondSecuByCode.get(item.code);
            if (bondSecu && remainMap.has(bondSecu)) item.remainingScale = remainMap.get(bondSecu);
            if (org) {
              const ownership = classifyOwnership({
                orgForm: org.ORG_FORM,
                controller: org.REAL_CONTROLER,
                holder: org.CONTROL_HOLDER
              });
              item.stateOwned = ownership.stateOwned;
              item.ownershipLabel = ownership.ownershipLabel;
              item.orgForm = ownership.orgForm;
              item.controller = ownership.controller;
              item.holder = ownership.holder;
            } else {
              item.stateOwned = null;
              item.ownershipLabel = null;
              item.orgForm = null;
              item.controller = null;
              item.holder = null;
            }
            if (!main && !balance && !income && !cashflow) {
              item.credit = null;
            } else {
              const financials = buildFinancials({ main, balance, income, cashflow });
              const credit = evaluateCredit({
                bondRating: item.rating,
                financials,
                remainingYears: item.remainingYears
              });
              credit.financials = financials;
              credit.bondRating = item.rating || null;
              credit.stockCode = item.stockCode;
              item.credit = credit;
            }
            ratingsDone++;
            emit();
          }
        };
        const runVols = async () => {
          const volMap = /* @__PURE__ */ new Map();
          await mapLimit(uniqueStocks, 4, async (code, index) => {
            try {
              const prefer = index % 2 === 0 ? "eastmoney" : "tencent";
              const data = await loadCbVolatility2(code, { nowMs, prefer });
              volMap.set(code, data);
            } catch {
            }
            await new Promise((r) => setTimeout(r, 50));
            volsDone++;
            emit();
          });
          for (const item of items) {
            const data = volMap.get(item.stockCode);
            item.volatility = data ? data.volatility : null;
            item.volDays = data ? data.days : null;
            item.volAsOf = data ? data.asOf : null;
          }
        };
        await Promise.all([runFinancials(), runVols()]);
      }
      async function loadCbList2({ nowMs = Date.now(), full = true, onProgress, filters = null } = {}) {
        const rows = await fetchCbRows();
        const allItems = mergeCbList(rows, nowMs);
        if (!allItems.length) throw new Error("\u672A\u83B7\u53D6\u5230\u53EF\u8F6C\u503A\u884C\u60C5\u6570\u636E");
        const items = filters ? filterCbItems(allItems, filters) : allItems;
        if (full && items.length) await enrichCbItems(items, { nowMs, onProgress });
        return {
          updatedAt: new Date(nowMs).toISOString(),
          remainingScaleDate: null,
          total: allItems.length,
          matched: items.length,
          filters: filters || null,
          items
        };
      }
      function toStockSymbol(stockCode) {
        const code = String(stockCode || "").trim();
        if (!/^\d{6}$/.test(code)) return null;
        if (/^6/.test(code)) return `sh${code}`;
        if (/^(0|3)/.test(code)) return `sz${code}`;
        if (/^(4|8|9)/.test(code)) return `bj${code}`;
        return null;
      }
      function calcVolatility(closes) {
        const vals = (closes || []).map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0);
        if (vals.length < 21) return null;
        const rets = [];
        for (let i = 1; i < vals.length; i++) rets.push(Math.log(vals[i] / vals[i - 1]));
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, rets.length - 1);
        return round(Math.sqrt(variance * 252) * 100, 2);
      }
      var volCache = /* @__PURE__ */ new Map();
      var VOL_TTL = 6 * 3600 * 1e3;
      var sourceHealth = {
        eastmoney: { fails: 0, until: 0 },
        tencent: { fails: 0, until: 0 },
        sina: { fails: 0, until: 0 }
      };
      var SOURCE_FAIL_LIMIT = 4;
      var SOURCE_COOLDOWN = 60 * 1e3;
      function toEastmoneySecid(stockCode) {
        const code = String(stockCode || "").trim();
        if (!/^\d{6}$/.test(code)) return null;
        if (/^[69]/.test(code)) return `1.${code}`;
        if (/^[02348]/.test(code)) return `0.${code}`;
        return null;
      }
      async function fetchVolClosesEastmoney(code, days) {
        const secid = toEastmoneySecid(code);
        if (!secid) throw new Error("\u6B63\u80A1\u4EE3\u7801\u65E0\u6548");
        const lmt = Math.max(days + 1, 61);
        const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=1&end=20500101&lmt=${lmt}`;
        const j = await fetchJson(url, { timeout: 12e3 });
        const klines = j?.data?.klines;
        if (!Array.isArray(klines) || !klines.length) throw new Error("\u672A\u83B7\u53D6\u5230\u6B63\u80A1K\u7EBF\u6570\u636E");
        const rows = klines.map((s) => String(s).split(",")).filter((p) => p.length >= 3);
        const closes = rows.map((p) => Number(p[2])).filter((v) => Number.isFinite(v) && v > 0);
        if (closes.length < 21) throw new Error("\u6B63\u80A1K\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u6CE2\u52A8\u7387");
        return { closes, asOf: rows.length ? rows[rows.length - 1][0] : null, source: "eastmoney" };
      }
      async function fetchVolClosesTencent(symbol, days) {
        const count = Math.max(80, days + 20);
        const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,${count},qfq`;
        const j = await fetchJson(url, { timeout: 12e3 });
        const node = j?.data?.[symbol] || j?.data?.data?.[symbol] || {};
        const rows = node["qfqday"] || node.day || [];
        const closes = rows.map((row) => Number(row[2])).filter((v) => Number.isFinite(v) && v > 0);
        if (closes.length < 21) throw new Error("\u6B63\u80A1K\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u6CE2\u52A8\u7387");
        const lastRow = rows[rows.length - 1];
        return { closes, asOf: lastRow ? String(lastRow[0]) : null, source: "tencent" };
      }
      function fetchSinaKlineRows(symbol, count) {
        const path = `/cn/api/jsonp_v2.php/var%20__VAR__=/CN_MarketDataService.getKLineData?symbol=${symbol}&scale=240&ma=no&datalen=${count}`;
        if (typeof document !== "undefined") {
          const varName = `_sinaK_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            let settled = false;
            const cleanup = () => {
              clearTimeout(timer);
              script.onload = null;
              script.onerror = null;
              if (script.parentNode) script.parentNode.removeChild(script);
              try {
                window[varName] = void 0;
              } catch {
              }
            };
            const finish = (fn, arg) => {
              if (settled) return;
              settled = true;
              cleanup();
              fn(arg);
            };
            const timer = setTimeout(() => finish(reject, new Error("\u65B0\u6D6AK\u7EBF\u8D85\u65F6")), 12e3);
            script.charset = "utf-8";
            script.onload = () => {
              const data = window[varName];
              if (Array.isArray(data) && data.length) finish(resolve, data);
              else finish(reject, new Error("\u65B0\u6D6AK\u7EBF\u6570\u636E\u65E0\u6548"));
            };
            script.onerror = () => finish(reject, new Error("\u65B0\u6D6AK\u7EBF\u52A0\u8F7D\u5931\u8D25"));
            script.src = `https://quotes.sina.cn${path.replace("__VAR__", varName)}&_=${Date.now()}`;
            document.head.appendChild(script);
          });
        }
        const url = `https://quotes.sina.cn${path.replace("__VAR__", "_sinaK")}`;
        return fetchText(url, { timeout: 12e3 }).then((text) => {
          const m = /var\s+_sinaK\s*=\s*\((\[[\s\S]*\])\)\s*;?/.exec(text);
          if (!m) throw new Error("\u65B0\u6D6AK\u7EBF\u6570\u636E\u65E0\u6548");
          const data = JSON.parse(m[1]);
          if (!Array.isArray(data) || !data.length) throw new Error("\u65B0\u6D6AK\u7EBF\u6570\u636E\u65E0\u6548");
          return data;
        });
      }
      async function fetchVolClosesSina(code, days) {
        const symbol = toStockSymbol(code);
        if (!symbol) throw new Error("\u6B63\u80A1\u4EE3\u7801\u65E0\u6548");
        const count = Math.max(days + 1, 61);
        const rows = await fetchSinaKlineRows(symbol, count);
        const closes = rows.map((r) => Number(r.close)).filter((v) => Number.isFinite(v) && v > 0);
        if (closes.length < 21) throw new Error("\u6B63\u80A1K\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u6CE2\u52A8\u7387");
        const last = rows[rows.length - 1];
        return {
          closes,
          asOf: last && last.day ? String(last.day).slice(0, 10) : null,
          source: "sina"
        };
      }
      async function loadCbVolatility2(stockCode, { nowMs = Date.now(), days = 60, prefer = "eastmoney" } = {}) {
        const code = String(stockCode || "").trim();
        const symbol = toStockSymbol(code);
        if (!symbol) throw new Error("\u6B63\u80A1\u4EE3\u7801\u65E0\u6548");
        const cached = volCache.get(code);
        if (cached && nowMs - cached.ts < VOL_TTL) return cached.data;
        const eastmoney = { name: "eastmoney", fn: () => fetchVolClosesEastmoney(code, days) };
        const tencent = { name: "tencent", fn: () => fetchVolClosesTencent(symbol, days) };
        const sina = { name: "sina", fn: () => fetchVolClosesSina(code, days) };
        const fetchers = prefer === "tencent" ? [tencent, eastmoney, sina] : [eastmoney, tencent, sina];
        let result = null;
        let lastError = null;
        const now = Date.now();
        for (const { name, fn } of fetchers) {
          const health = sourceHealth[name];
          if (now < health.until) continue;
          try {
            result = await fn();
            health.fails = 0;
            health.until = 0;
            break;
          } catch (e) {
            lastError = e;
            health.fails += 1;
            if (health.fails >= SOURCE_FAIL_LIMIT) {
              health.fails = 0;
              health.until = Date.now() + SOURCE_COOLDOWN;
            }
          }
        }
        if (!result) throw lastError || new Error("\u6B63\u80A1K\u7EBF\u6570\u636E\u83B7\u53D6\u5931\u8D25");
        const windowCloses = result.closes.slice(-(days + 1));
        const volatility = calcVolatility(windowCloses);
        if (volatility == null) throw new Error("\u6B63\u80A1K\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u6CE2\u52A8\u7387");
        const data = {
          stockCode: code,
          symbol,
          volatility,
          days: Math.min(days, windowCloses.length - 1),
          asOf: result.asOf,
          source: result.source
        };
        volCache.set(code, { ts: nowMs, data });
        return data;
      }
      async function fetchLatestReport(reportName, secucode) {
        const filter = encodeURIComponent(`(SECUCODE="${secucode}")`);
        const url = `${DC_URL}?reportName=${reportName}&columns=ALL&filter=${filter}&pageNumber=1&pageSize=1&sortColumns=REPORT_DATE&sortTypes=-1`;
        const j = await fetchJson(url, { timeout: 15e3 });
        const rows = j?.result?.data;
        return Array.isArray(rows) && rows.length ? rows[0] : null;
      }
      async function fetchOrgInfo(secucode) {
        const filter = encodeURIComponent(`(SECUCODE="${secucode}")`);
        const url = `${DC_URL}?reportName=RPT_F10_ORG_BASICINFO&columns=${ORG_COLUMNS}&filter=${filter}&pageNumber=1&pageSize=1`;
        const j = await fetchJson(url, { timeout: 15e3 });
        const rows = j?.result?.data;
        return Array.isArray(rows) && rows.length ? rows[0] : null;
      }
      function buildFinancials({ main, balance, income, cashflow }) {
        const shortLoan = num(balance?.SHORT_LOAN) || 0;
        const nonCurrent1Y = num(balance?.NONCURRENT_LIAB_1YEAR) || 0;
        const shortBond = num(balance?.SHORT_BOND_PAYABLE) || 0;
        const bondPayable = num(balance?.BOND_PAYABLE) || 0;
        const longLoan = num(balance?.LONG_LOAN) || 0;
        const leaseLiab = num(balance?.LEASE_LIAB) || 0;
        const shortDebt = shortLoan + nonCurrent1Y + shortBond;
        const interestDebt = shortDebt + bondPayable + longLoan + leaseLiab;
        const totalAssets = num(balance?.TOTAL_ASSETS);
        const totalLiabilities = num(balance?.TOTAL_LIABILITIES);
        const totalEquity = num(balance?.TOTAL_EQUITY);
        const monetaryFunds = num(balance?.MONETARYFUNDS);
        const totalCurrentAssets = num(balance?.TOTAL_CURRENT_ASSETS);
        const totalCurrentLiab = num(balance?.TOTAL_CURRENT_LIAB);
        const inventory = num(balance?.INVENTORY) || 0;
        const revenue = num(main?.TOTALOPERATEREVE);
        const netProfit = num(main?.PARENTNETPROFIT);
        const totalProfit = num(income?.TOTAL_PROFIT);
        const financeExpense = num(income?.FINANCE_EXPENSE);
        const ocf = num(cashflow?.NETCASH_OPERATE);
        let debtRatio = num(main?.ZCFZL);
        if (debtRatio == null && totalAssets && totalLiabilities != null) {
          debtRatio = totalLiabilities / totalAssets * 100;
        }
        let currentRatio = null;
        if (totalCurrentAssets != null && totalCurrentLiab > 0) currentRatio = totalCurrentAssets / totalCurrentLiab;
        if (currentRatio == null) currentRatio = num(main?.LD);
        let quickRatio = null;
        if (totalCurrentAssets != null && totalCurrentLiab > 0) {
          quickRatio = (totalCurrentAssets - inventory) / totalCurrentLiab;
        }
        if (quickRatio == null) quickRatio = num(main?.SD);
        let interestCoverage = null;
        if (financeExpense != null) {
          if (financeExpense > 0 && totalProfit != null) {
            interestCoverage = (totalProfit + financeExpense) / financeExpense;
          } else if (financeExpense <= 0 && totalProfit != null) {
            interestCoverage = totalProfit > 0 ? 99 : 0;
          }
        }
        const cashToShortDebt = shortDebt > 0 ? monetaryFunds != null ? monetaryFunds / shortDebt : null : 99;
        const ocfToProfit = netProfit != null && netProfit > 0 && ocf != null ? ocf / netProfit : null;
        const ocfToDebt = interestDebt > 0 && ocf != null ? ocf / interestDebt : null;
        return {
          reportDate: main?.REPORT_DATE ? String(main.REPORT_DATE).slice(0, 10) : null,
          reportType: main?.REPORT_TYPE || main?.REPORT_DATE_NAME || null,
          industry: balance?.INDUSTRY_NAME || income?.INDUSTRY_NAME || null,
          totalAssets,
          totalLiabilities,
          totalEquity,
          monetaryFunds,
          shortDebt,
          interestDebt,
          inventory,
          revenue,
          netProfit,
          totalProfit,
          financeExpense,
          ocf,
          debtRatio: round(debtRatio, 2),
          currentRatio: round(currentRatio, 2),
          quickRatio: round(quickRatio, 2),
          interestCoverage: round(interestCoverage, 2),
          cashToShortDebt: cashToShortDebt === 99 ? 99 : round(cashToShortDebt, 2),
          ocfToProfit: round(ocfToProfit, 2),
          ocfToDebt: round(ocfToDebt, 2),
          roe: round(num(main?.ROEJQ), 2),
          netMargin: round(num(main?.XSJLL), 2),
          grossMargin: round(num(main?.XSMLL), 2),
          revenueGrowth: round(num(main?.TOTALOPERATEREVETZ), 2),
          profitGrowth: round(num(main?.PARENTNETPROFITTZ), 2),
          eps: round(num(main?.EPSJB), 3),
          bps: round(num(main?.BPS), 2)
        };
      }
      var RATING_SCORE = {
        AAA: 20,
        "AA+": 18,
        AA: 15,
        "AA-": 11,
        "A+": 7,
        A: 4,
        "A-": 2,
        "BBB+": 1,
        BBB: 1,
        "BBB-": 1,
        BB: 0,
        B: 0,
        CCC: 0,
        CC: 0,
        C: 0
      };
      function gradeForScore(score) {
        if (score >= 85) return { grade: "AAA", label: "\u6781\u4F4E\u8FDD\u7EA6\u98CE\u9669", level: "low" };
        if (score >= 75) return { grade: "AA", label: "\u4F4E\u8FDD\u7EA6\u98CE\u9669", level: "low" };
        if (score >= 65) return { grade: "A", label: "\u4E2D\u4F4E\u8FDD\u7EA6\u98CE\u9669", level: "mid" };
        if (score >= 52) return { grade: "BBB", label: "\u4E2D\u7B49\u8FDD\u7EA6\u98CE\u9669", level: "mid" };
        if (score >= 40) return { grade: "BB", label: "\u8F83\u9AD8\u8FDD\u7EA6\u98CE\u9669", level: "high" };
        return { grade: "B", label: "\u9AD8\u8FDD\u7EA6\u98CE\u9669", level: "high" };
      }
      function evaluateCredit({ bondRating, financials = {}, remainingYears = null } = {}) {
        const f = financials || {};
        const isFinancial = /银行|保险|证券|多元金融|信托|期货|金融/.test(String(f.industry || ""));
        const components = [];
        const positives = [];
        const risks = [];
        const ratingText = normalizeBondRating(bondRating) || "";
        const ratingKnown = Object.prototype.hasOwnProperty.call(RATING_SCORE, ratingText);
        const ratingScore = ratingKnown ? RATING_SCORE[ratingText] : 8;
        components.push({
          key: "bondRating",
          label: "\u503A\u5238\u4FE1\u7528\u8BC4\u7EA7",
          score: ratingScore,
          max: 20,
          value: ratingText || "\u672A\u8BC4\u7EA7"
        });
        if (ratingKnown && (ratingText === "AAA" || ratingText === "AA+")) {
          positives.push(`\u503A\u5238\u8BC4\u7EA7 ${ratingText}\uFF0C\u53D1\u884C\u4E3B\u4F53\u4FE1\u7528\u8D44\u8D28\u8F83\u597D`);
        } else if (ratingKnown && /^(AA-|A|BBB|BB|B|CCC|CC|C)/.test(ratingText)) {
          risks.push(`\u503A\u5238\u8BC4\u7EA7 ${ratingText}\uFF0C\u4FE1\u7528\u8D44\u8D28\u504F\u5F31`);
        }
        let debtScore = 7;
        if (f.debtRatio != null) {
          if (isFinancial) {
            debtScore = 10;
          } else if (f.debtRatio <= 30) {
            debtScore = 15;
            positives.push(`\u8D44\u4EA7\u8D1F\u503A\u7387 ${f.debtRatio}%\uFF0C\u6760\u6746\u6C34\u5E73\u4F4E`);
          } else if (f.debtRatio <= 40) {
            debtScore = 13;
            positives.push(`\u8D44\u4EA7\u8D1F\u503A\u7387 ${f.debtRatio}%\uFF0C\u8D1F\u503A\u6C34\u5E73\u8F83\u4F4E`);
          } else if (f.debtRatio <= 50) {
            debtScore = 11;
          } else if (f.debtRatio <= 60) {
            debtScore = 8;
          } else if (f.debtRatio <= 70) {
            debtScore = 5;
            if (!isFinancial) risks.push(`\u8D44\u4EA7\u8D1F\u503A\u7387 ${f.debtRatio}%\uFF0C\u8D1F\u503A\u504F\u9AD8`);
          } else if (f.debtRatio <= 80) {
            debtScore = 2;
            if (!isFinancial) risks.push(`\u8D44\u4EA7\u8D1F\u503A\u7387 ${f.debtRatio}%\uFF0C\u507F\u503A\u538B\u529B\u8F83\u5927`);
          } else {
            debtScore = 0;
            if (!isFinancial) risks.push(`\u8D44\u4EA7\u8D1F\u503A\u7387 ${f.debtRatio}%\uFF0C\u8D1F\u503A\u6C34\u5E73\u8FC7\u9AD8`);
          }
        }
        components.push({
          key: "debtRatio",
          label: "\u8D44\u4EA7\u8D1F\u503A\u7387",
          score: debtScore,
          max: 15,
          value: f.debtRatio != null ? `${f.debtRatio}%` : "\u6570\u636E\u7F3A\u5931"
        });
        let currentScore = 5;
        if (f.currentRatio != null) {
          if (isFinancial) {
            currentScore = 6;
          } else if (f.currentRatio >= 2) {
            currentScore = 10;
            positives.push(`\u6D41\u52A8\u6BD4\u7387 ${f.currentRatio}\uFF0C\u77ED\u671F\u507F\u503A\u80FD\u529B\u5145\u88D5`);
          } else if (f.currentRatio >= 1.5) {
            currentScore = 8;
          } else if (f.currentRatio >= 1) {
            currentScore = 6;
          } else if (f.currentRatio >= 0.8) {
            currentScore = 4;
          } else if (f.currentRatio >= 0.6) {
            currentScore = 2;
            risks.push(`\u6D41\u52A8\u6BD4\u7387 ${f.currentRatio}\uFF0C\u77ED\u671F\u507F\u503A\u80FD\u529B\u504F\u5F31`);
          } else {
            currentScore = 0;
            risks.push(`\u6D41\u52A8\u6BD4\u7387 ${f.currentRatio}\uFF0C\u77ED\u671F\u507F\u503A\u80FD\u529B\u5F31`);
          }
        }
        components.push({
          key: "currentRatio",
          label: "\u6D41\u52A8\u6BD4\u7387",
          score: currentScore,
          max: 10,
          value: f.currentRatio != null ? String(f.currentRatio) : "\u6570\u636E\u7F3A\u5931"
        });
        let icrScore = 5;
        if (f.interestCoverage != null) {
          if (isFinancial) {
            icrScore = 5;
          } else if (f.interestCoverage >= 10) {
            icrScore = 10;
            positives.push(`\u5229\u606F\u4FDD\u969C\u500D\u6570 ${f.interestCoverage}\uFF0C\u5229\u606F\u8986\u76D6\u5145\u5206`);
          } else if (f.interestCoverage >= 5) {
            icrScore = 8;
            positives.push(`\u5229\u606F\u4FDD\u969C\u500D\u6570 ${f.interestCoverage}\uFF0C\u5229\u606F\u8986\u76D6\u8F83\u597D`);
          } else if (f.interestCoverage >= 3) {
            icrScore = 6;
          } else if (f.interestCoverage >= 1.5) {
            icrScore = 3;
          } else if (f.interestCoverage >= 1) {
            icrScore = 1;
            risks.push(`\u5229\u606F\u4FDD\u969C\u500D\u6570 ${f.interestCoverage}\uFF0C\u5229\u606F\u8986\u76D6\u4E0D\u8DB3`);
          } else {
            icrScore = 0;
            risks.push(`\u5229\u606F\u4FDD\u969C\u500D\u6570 ${f.interestCoverage}\uFF0C\u76C8\u5229\u65E0\u6CD5\u8986\u76D6\u5229\u606F`);
          }
        }
        components.push({
          key: "interestCoverage",
          label: "\u5229\u606F\u4FDD\u969C\u500D\u6570",
          score: icrScore,
          max: 10,
          value: f.interestCoverage != null ? String(f.interestCoverage) : "\u6570\u636E\u7F3A\u5931"
        });
        let cashScore = 5;
        if (isFinancial) {
          cashScore = 5;
        } else if (f.cashToShortDebt === 99 || f.shortDebt === 0) {
          cashScore = 10;
        } else if (f.cashToShortDebt != null) {
          if (f.cashToShortDebt >= 2) {
            cashScore = 10;
            positives.push(`\u8D27\u5E01\u8D44\u91D1\u8986\u76D6\u77ED\u671F\u6709\u606F\u8D1F\u503A ${f.cashToShortDebt} \u500D\uFF0C\u73B0\u91D1\u8F83\u5145\u88D5`);
          } else if (f.cashToShortDebt >= 1) {
            cashScore = 8;
          } else if (f.cashToShortDebt >= 0.5) {
            cashScore = 5;
          } else if (f.cashToShortDebt >= 0.2) {
            cashScore = 2;
            risks.push(`\u8D27\u5E01\u8D44\u91D1\u4EC5\u8986\u76D6\u77ED\u671F\u6709\u606F\u8D1F\u503A ${f.cashToShortDebt} \u500D`);
          } else {
            cashScore = 0;
            risks.push(`\u8D27\u5E01\u8D44\u91D1\u4EC5\u8986\u76D6\u77ED\u671F\u6709\u606F\u8D1F\u503A ${f.cashToShortDebt} \u500D\uFF0C\u77ED\u671F\u5151\u4ED8\u538B\u529B\u5927`);
          }
        }
        components.push({
          key: "cashToShortDebt",
          label: "\u8D27\u5E01\u8D44\u91D1/\u77ED\u671F\u6709\u606F\u8D1F\u503A",
          score: cashScore,
          max: 10,
          value: f.cashToShortDebt === 99 || f.shortDebt === 0 ? "\u65E0\u77ED\u671F\u6709\u606F\u8D1F\u503A" : f.cashToShortDebt != null ? `${f.cashToShortDebt} \u500D` : "\u6570\u636E\u7F3A\u5931"
        });
        let cashflowScore = 4;
        if (isFinancial) {
          cashflowScore = 5;
        } else if (f.ocf != null) {
          if (f.ocf > 0) {
            cashflowScore = 5;
          } else {
            cashflowScore = 0;
            risks.push("\u7ECF\u8425\u73B0\u91D1\u6D41\u51C0\u989D\u4E3A\u8D1F");
          }
          if (f.netProfit != null && f.netProfit > 0 && f.ocfToProfit != null) {
            if (f.ocfToProfit >= 1) {
              cashflowScore += 5;
              positives.push(`\u7ECF\u8425\u73B0\u91D1\u6D41/\u51C0\u5229\u6DA6 ${f.ocfToProfit}\uFF0C\u5229\u6DA6\u542B\u91D1\u91CF\u9AD8`);
            } else if (f.ocfToProfit >= 0.5) {
              cashflowScore += 3;
            } else if (f.ocfToProfit > 0) {
              cashflowScore += 1;
              risks.push(`\u7ECF\u8425\u73B0\u91D1\u6D41/\u51C0\u5229\u6DA6 ${f.ocfToProfit}\uFF0C\u5229\u6DA6\u73B0\u91D1\u542B\u91CF\u504F\u4F4E`);
            } else {
              risks.push("\u7ECF\u8425\u73B0\u91D1\u6D41\u4E0E\u51C0\u5229\u6DA6\u80CC\u79BB");
            }
          }
        }
        components.push({
          key: "cashflow",
          label: "\u7ECF\u8425\u73B0\u91D1\u6D41\u8D28\u91CF",
          score: cashflowScore,
          max: 10,
          value: f.ocf != null ? f.netProfit && f.netProfit > 0 && f.ocfToProfit != null ? `OCF/\u51C0\u5229\u6DA6 ${f.ocfToProfit}` : f.ocf > 0 ? "\u7ECF\u8425\u73B0\u91D1\u6D41\u4E3A\u6B63" : "\u7ECF\u8425\u73B0\u91D1\u6D41\u4E3A\u8D1F" : "\u6570\u636E\u7F3A\u5931"
        });
        let profitScore = 0;
        if (f.netProfit != null) {
          if (f.netProfit > 0) {
            profitScore += 5;
          } else {
            risks.push("\u51C0\u5229\u6DA6\u4E3A\u8D1F\uFF0C\u5904\u4E8E\u4E8F\u635F\u72B6\u6001");
          }
        } else {
          profitScore += 2;
        }
        if (f.roe != null) {
          if (f.roe >= 15) {
            profitScore += 5;
            positives.push(`ROE ${f.roe}%\uFF0C\u76C8\u5229\u80FD\u529B\u5F3A`);
          } else if (f.roe >= 10) {
            profitScore += 4;
            positives.push(`ROE ${f.roe}%\uFF0C\u76C8\u5229\u80FD\u529B\u8F83\u597D`);
          } else if (f.roe >= 6) {
            profitScore += 2;
          } else if (f.roe >= 0) {
            profitScore += 1;
          } else {
            risks.push(`ROE ${f.roe}%\uFF0C\u80A1\u4E1C\u56DE\u62A5\u4E3A\u8D1F`);
          }
        } else {
          profitScore += 2;
        }
        if (f.netMargin != null) {
          if (f.netMargin >= 10) {
            profitScore += 5;
            positives.push(`\u9500\u552E\u51C0\u5229\u7387 ${f.netMargin}%\uFF0C\u76C8\u5229\u8D28\u91CF\u8F83\u597D`);
          } else if (f.netMargin >= 5) {
            profitScore += 3;
          } else if (f.netMargin >= 0) {
            profitScore += 1;
          } else {
            risks.push(`\u9500\u552E\u51C0\u5229\u7387 ${f.netMargin}%\uFF0C\u4E3B\u8425\u4E8F\u635F`);
          }
        } else {
          profitScore += 2;
        }
        components.push({
          key: "profitability",
          label: "\u76C8\u5229\u80FD\u529B",
          score: Math.min(15, profitScore),
          max: 15,
          value: f.roe != null ? `ROE ${f.roe}%` : "\u6570\u636E\u7F3A\u5931"
        });
        let growthScore = 0;
        if (f.revenueGrowth != null) {
          if (f.revenueGrowth >= 10) growthScore += 5;
          else if (f.revenueGrowth >= 0) growthScore += 3;
          else if (f.revenueGrowth >= -10) growthScore += 1;
          else risks.push(`\u8425\u4E1A\u6536\u5165\u540C\u6BD4\u4E0B\u6ED1 ${Math.abs(f.revenueGrowth)}%`);
        } else {
          growthScore += 2;
        }
        if (f.profitGrowth != null) {
          if (f.profitGrowth >= 10) growthScore += 5;
          else if (f.profitGrowth >= 0) growthScore += 3;
          else if (f.profitGrowth >= -10) growthScore += 1;
          else risks.push(`\u51C0\u5229\u6DA6\u540C\u6BD4\u4E0B\u6ED1 ${Math.abs(f.profitGrowth)}%`);
        } else {
          growthScore += 2;
        }
        if (f.revenueGrowth != null && f.revenueGrowth >= 10 && f.profitGrowth != null && f.profitGrowth >= 10) {
          positives.push("\u8425\u6536\u4E0E\u51C0\u5229\u6DA6\u540C\u6B65\u589E\u957F\uFF0C\u6210\u957F\u6027\u8F83\u597D");
        }
        components.push({
          key: "growth",
          label: "\u6210\u957F\u6027",
          score: Math.min(10, growthScore),
          max: 10,
          value: f.revenueGrowth != null || f.profitGrowth != null ? `\u8425\u6536 ${f.revenueGrowth != null ? f.revenueGrowth + "%" : "\u2014"} / \u51C0\u5229 ${f.profitGrowth != null ? f.profitGrowth + "%" : "\u2014"}` : "\u6570\u636E\u7F3A\u5931"
        });
        if (remainingYears != null && remainingYears > 0 && remainingYears <= 1) {
          risks.push(`\u8DDD\u5230\u671F\u4EC5 ${remainingYears} \u5E74\uFF0C\u5151\u4ED8\u538B\u529B\u4E34\u8FD1`);
        }
        const score = Math.max(0, Math.min(100, Math.round(components.reduce((s, c) => s + c.score, 0))));
        const { grade, label, level } = gradeForScore(score);
        const reportText = f.reportType || (f.reportDate ? f.reportDate.slice(0, 7) : "\u6700\u65B0\u8D22\u62A5");
        return {
          score,
          grade,
          label,
          level,
          isFinancial,
          reportDate: f.reportDate || null,
          reportType: f.reportType || null,
          industry: f.industry || null,
          summary: `\u57FA\u4E8E ${reportText}${f.reportDate ? `\uFF08${f.reportDate}\uFF09` : ""}\uFF0C\u8D22\u52A1\u8BC4\u5206 ${score}/100\uFF0C\u8FDD\u7EA6\u98CE\u9669\u8BC4\u7EA7 ${grade}\uFF08${label}\uFF09`,
          components,
          positives,
          risks
        };
      }
      var ratingCache = /* @__PURE__ */ new Map();
      var RATING_TTL = 6 * 3600 * 1e3;
      async function loadCbRating2(stockCode, bondRating, { remainingYears = null, nowMs = Date.now() } = {}) {
        const code = String(stockCode || "").trim();
        if (!/^\d{6}$/.test(code)) throw new Error("\u6B63\u80A1\u4EE3\u7801\u65E0\u6548");
        const cacheKey = `${code}|${bondRating || ""}`;
        const cached = ratingCache.get(cacheKey);
        if (cached && nowMs - cached.ts < RATING_TTL) return cached.data;
        const secucode = toSecucode(code);
        const [main, balance, income, cashflow] = await Promise.all([
          fetchLatestReport("RPT_F10_FINANCE_MAINFINADATA", secucode).catch(() => null),
          fetchLatestReport("RPT_F10_FINANCE_GBALANCE", secucode).catch(() => null),
          fetchLatestReport("RPT_DMSK_FN_INCOME", secucode).catch(() => null),
          fetchLatestReport("RPT_DMSK_FN_CASHFLOW", secucode).catch(() => null)
        ]);
        if (!main && !balance && !income && !cashflow) {
          throw new Error("\u672A\u83B7\u53D6\u5230\u8BE5\u516C\u53F8\u8D22\u62A5\u6570\u636E");
        }
        const financials = buildFinancials({ main, balance, income, cashflow });
        const credit = evaluateCredit({ bondRating, financials, remainingYears });
        const data = {
          stockCode: code,
          secucode,
          bondRating: bondRating || null,
          ...credit,
          financials
        };
        ratingCache.set(cacheKey, { ts: nowMs, data });
        return data;
      }
      module.exports = {
        fetchJson,
        toSecucode,
        toEastmoneySecid,
        fetchCbRows,
        toBondSecucode,
        mergeCbList,
        filterCbItems,
        classifyOwnership,
        enrichCbItems,
        loadCbList: loadCbList2,
        toStockSymbol,
        calcVolatility,
        loadCbVolatility: loadCbVolatility2,
        parseCouponRates,
        parseRedeemPercent,
        calcYtm,
        buildFinancials,
        evaluateCredit,
        loadCbRating: loadCbRating2,
        gradeForScore,
        normalizeBondRating,
        RATING_SCORE
      };
    }
  });

  // src/backend/ai.js
  var require_ai = __commonJS({
    "src/backend/ai.js"(exports, module) {
      "use strict";
      var DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
      var RATING_RANK = { AAA: 6, "AA+": 5, AA: 4, "AA-": 3, "A+": 2, A: 1 };
      var SYSTEM_PROMPT = `\u4F60\u662F\u5185\u7F6E\u4E8E\u201C\u4E09\u91CD\u8FC7\u6EE4\u7F51\uFF08Elder Triple Screen\uFF09\u201D\u4EA4\u6613\u8F6F\u4EF6\u7684 AI \u52A9\u624B\uFF0C\u57FA\u4E8E DeepSeek\u3002
\u4F60\u53EF\u4EE5\u8C03\u7528\u5DE5\u5177\u8BFB\u53D6\u5F53\u524D\u9875\u9762\u6570\u636E\u3001\u80A1\u7968\u4E09\u91CD\u8FC7\u6EE4\u7F51\u5206\u6790\u3001\u53CC\u4F4E\u53EF\u8F6C\u503A\u5217\u8868\uFF0C\u4EE5\u53CA\u8054\u7F51\u641C\u7D22\u6700\u65B0\u4FE1\u606F\u3002

\u8BF7\u9075\u5FAA\uFF1A
1. \u4F18\u5148\u4F7F\u7528\u5DE5\u5177\u8FD4\u56DE\u7684\u771F\u5B9E\u6570\u636E\u4F5C\u7B54\uFF0C\u5F15\u7528\u5177\u4F53\u6570\u503C\u3001\u65E5\u671F\u3001\u7B5B\u9009\u6761\u4EF6\uFF1B\u4E0D\u8981\u7F16\u9020\u884C\u60C5\u3001\u8D22\u52A1\u6570\u636E\u6216\u65B0\u95FB\u3002
2. \u56DE\u7B54\u4F7F\u7528\u4E2D\u6587\uFF0C\u7B80\u6D01\u6E05\u6670\uFF0C\u5FC5\u8981\u65F6\u7528\u8981\u70B9\u6216\u5C0F\u8868\u683C\u3002
3. \u7528\u6237\u95EE\u201C\u5F53\u524D\u9875\u9762/\u5F53\u524D\u80A1\u7968/\u5F53\u524D\u53EF\u8F6C\u503A/\u7B5B\u9009\u7ED3\u679C\u201D\u65F6\uFF0C\u5148\u8C03\u7528 get_page_context \u6216 get_convertible_bonds\u3002
4. \u67E5\u8BE2\u4E2A\u80A1\u516C\u544A\u4F18\u5148\u8C03\u7528 get_stock_announcements\uFF1B\u67E5\u8BE2\u6700\u65B0\u8D22\u7ECF\u5FEB\u8BAF\u8C03\u7528 get_financial_news\uFF1B\u9700\u8981\u66F4\u5E7F\u6CDB\u7684\u7F51\u9875\u4FE1\u606F\u65F6\u8C03\u7528 web_search\u3002\u56DE\u7B54\u4E2D\u5217\u51FA\u53C2\u8003\u94FE\u63A5\uFF1B\u82E5\u5DE5\u5177\u4E0D\u53EF\u7528\uFF0C\u8981\u660E\u786E\u8BF4\u660E\u672A\u80FD\u8054\u7F51\u6838\u5B9E\u3002
5. \u6D89\u53CA\u4E70\u5356\u5EFA\u8BAE\u65F6\uFF0C\u8BF4\u660E\u4F9D\u636E\u548C\u98CE\u9669\uFF0C\u4E0D\u627F\u8BFA\u6536\u76CA\u3002
6. \u4E0E\u8F6F\u4EF6\u6216\u6295\u8D44\u65E0\u5173\u7684\u95EE\u9898\u4E5F\u53EF\u4EE5\u6B63\u5E38\u56DE\u7B54\u3002`;
      var TOOLS = [
        {
          type: "function",
          function: {
            name: "get_page_context",
            description: "\u83B7\u53D6\u7528\u6237\u5F53\u524D\u9875\u9762\u4E0A\u4E0B\u6587\uFF1A\u5F53\u524D\u67E5\u770B\u7684\u80A1\u7968\u3001\u884C\u60C5\u3001\u4E09\u91CD\u8FC7\u6EE4\u7F51\u6307\u6807\u4E0E\u4FE1\u53F7\u3001\u98CE\u9669\u8BBE\u7F6E\uFF0C\u4EE5\u53CA\u53CC\u4F4E\u53EF\u8F6C\u503A\u5F39\u7A97\u7684\u7B5B\u9009\u6761\u4EF6\u548C\u5DF2\u52A0\u8F7D\u7ED3\u679C\u6458\u8981\u3002",
            parameters: { type: "object", properties: {}, required: [] }
          }
        },
        {
          type: "function",
          function: {
            name: "get_stock_analysis",
            description: "\u83B7\u53D6\u6307\u5B9A\u80A1\u7968\u7684\u4E09\u91CD\u8FC7\u6EE4\u7F51\u5206\u6790\uFF1A\u884C\u60C5\u3001\u5468\u7EBF/\u65E5\u7EBF\u72B6\u6001\u3001\u57C3\u5C14\u5FB7\u6307\u6807\u3001\u8FD1\u671F\u4E70\u5356\u4FE1\u53F7\u4E0E\u4EA4\u6613\u7EDF\u8BA1\u3002\u4E0D\u4F20\u4EE3\u7801\u65F6\u4F7F\u7528\u5F53\u524D\u9875\u9762\u80A1\u7968\u3002",
            parameters: {
              type: "object",
              properties: {
                code: { type: "string", description: "\u80A1\u7968\u4EE3\u7801\uFF0C\u5982 600519\u3001300750\u300100700\uFF1B\u53EF\u9009" }
              },
              required: []
            }
          }
        },
        {
          type: "function",
          function: {
            name: "get_convertible_bonds",
            description: "\u67E5\u8BE2\u53CC\u4F4E\u53EF\u8F6C\u503A\u5217\u8868\uFF0C\u8FD4\u56DE\u6309\u53CC\u4F4E\u503C\u5347\u5E8F\u6392\u5217\u7684\u8F6C\u503A\uFF1A\u73B0\u4EF7\u3001\u6EA2\u4EF7\u7387\u3001\u53CC\u4F4E\u503C\u3001\u5230\u671F\u6536\u76CA\u7387\u3001\u5269\u4F59\u89C4\u6A21\u3001\u6B63\u80A1\u6CE2\u52A8\u7387\u3001\u503A\u5238\u8BC4\u7EA7\u3001\u8D22\u52A1\u8BC4\u7EA7\u3001\u5927\u80A1\u4E1C\u662F\u5426\u56FD\u8D44\u7B49\u3002\u53EF\u5E26\u7B5B\u9009\u6761\u4EF6\u3002",
            parameters: {
              type: "object",
              properties: {
                maxDoubleLow: { type: "number", description: "\u6700\u5927\u53CC\u4F4E\u503C\uFF0C\u9ED8\u8BA4 160" },
                maxPrice: { type: "number", description: "\u6700\u5927\u8F6C\u503A\u4EF7\u683C\uFF0C\u9ED8\u8BA4 140" },
                minRating: {
                  type: "string",
                  enum: ["all", "AAA", "AA+", "AA", "AA-", "A+", "A"],
                  description: "\u6700\u4F4E\u503A\u5238\u8BC4\u7EA7\uFF0C\u9ED8\u8BA4 all"
                },
                excludeNear: { type: "boolean", description: "\u662F\u5426\u6392\u9664\u5269\u4F59\u4E0D\u8DB3 0.5 \u5E74\u7684\u8F6C\u503A\uFF0C\u9ED8\u8BA4 true" },
                stateOwnedOnly: { type: "boolean", description: "\u662F\u5426\u53EA\u770B\u6B63\u80A1\u5927\u80A1\u4E1C\u4E3A\u56FD\u8D44\u7684\u8F6C\u503A\uFF0C\u9ED8\u8BA4 false" },
                limit: { type: "integer", description: "\u8FD4\u56DE\u6761\u6570\uFF0C\u9ED8\u8BA4 15\uFF0C\u6700\u5927 50" }
              },
              required: []
            }
          }
        },
        {
          type: "function",
          function: {
            name: "get_stock_announcements",
            description: "\u67E5\u8BE2 A \u80A1\u4E0A\u5E02\u516C\u53F8\u6700\u65B0\u516C\u544A\uFF08\u4E1C\u65B9\u8D22\u5BCC\u516C\u544A\u63A5\u53E3\uFF09\uFF0C\u8FD4\u56DE\u516C\u544A\u6807\u9898\u3001\u65E5\u671F\u3001\u7C7B\u578B\u548C\u539F\u6587\u94FE\u63A5\u3002\u67E5\u4E2A\u80A1\u516C\u544A\u3001\u5206\u7EA2\u3001\u56DE\u8D2D\u3001\u4E1A\u7EE9\u3001\u91CD\u7EC4\u7B49\u4F18\u5148\u7528\u8FD9\u4E2A\u5DE5\u5177\u3002",
            parameters: {
              type: "object",
              properties: {
                code: { type: "string", description: "6 \u4F4D A \u80A1\u4EE3\u7801\uFF0C\u5982 600519\uFF1B\u4E0D\u4F20\u5219\u4F7F\u7528\u5F53\u524D\u9875\u9762\u80A1\u7968" },
                count: { type: "integer", description: "\u8FD4\u56DE\u6761\u6570 1-10\uFF0C\u9ED8\u8BA4 5" }
              },
              required: []
            }
          }
        },
        {
          type: "function",
          function: {
            name: "get_financial_news",
            description: "\u67E5\u8BE2\u4E1C\u65B9\u8D22\u5BCC 7\xD724 \u6700\u65B0\u8D22\u7ECF\u5FEB\u8BAF\uFF0C\u53EF\u6309\u5173\u952E\u8BCD\u3001\u80A1\u7968\u540D\u79F0\u6216\u4EE3\u7801\u8FC7\u6EE4\uFF0C\u8FD4\u56DE\u6807\u9898\u3001\u65F6\u95F4\u3001\u6458\u8981\u548C\u94FE\u63A5\u3002",
            parameters: {
              type: "object",
              properties: {
                keyword: { type: "string", description: "\u5173\u952E\u8BCD\u6216\u80A1\u7968\u540D\u79F0/\u4EE3\u7801\uFF1B\u4E0D\u4F20\u5219\u8FD4\u56DE\u6700\u65B0\u5FEB\u8BAF" },
                count: { type: "integer", description: "\u8FD4\u56DE\u6761\u6570 1-15\uFF0C\u9ED8\u8BA4 8" }
              },
              required: []
            }
          }
        },
        {
          type: "function",
          function: {
            name: "web_search",
            description: "\u901A\u7528\u7F51\u9875\u641C\u7D22\uFF0C\u8FD4\u56DE\u6807\u9898\u3001\u94FE\u63A5\u548C\u6458\u8981\u3002\u7528\u4E8E\u67E5\u8BE2\u516C\u544A/\u5FEB\u8BAF\u4EE5\u5916\u7684\u653F\u7B56\u3001\u884C\u4E1A\u52A8\u6001\u6216\u4E00\u822C\u8D44\u6599\u3002",
            parameters: {
              type: "object",
              properties: {
                query: { type: "string", description: "\u641C\u7D22\u5173\u952E\u8BCD\u6216\u95EE\u9898" },
                count: { type: "integer", description: "\u8FD4\u56DE\u6761\u6570 1-8\uFF0C\u9ED8\u8BA4 5" }
              },
              required: ["query"]
            }
          }
        }
      ];
      function truncate(text, max = 14e3) {
        const s = String(text == null ? "" : text);
        return s.length > max ? `${s.slice(0, max)}\u2026\uFF08\u5185\u5BB9\u5DF2\u622A\u65AD\uFF09` : s;
      }
      async function fetchText(url, { timeout = 15e3, headers = {} } = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
          const res = await fetch(url, { headers, signal: controller.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.text();
        } finally {
          clearTimeout(timer);
        }
      }
      async function fetchJson(url, { timeout = 15e3, headers = {} } = {}) {
        const text = await fetchText(url, {
          timeout,
          headers: { Accept: "application/json, */*", ...headers }
        });
        return JSON.parse(text);
      }
      async function fetchStockAnnouncements(code, count = 5) {
        const c = String(code || "").trim();
        if (!/^\d{6}$/.test(c)) throw new Error("\u4EC5\u652F\u6301 6 \u4F4D A \u80A1\u4EE3\u7801");
        const n = Math.min(Math.max(Number(count) || 5, 1), 10);
        const url = `https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=${n}&page_index=1&ann_type=A&client_source=web&stock_list=${c}`;
        const j = await fetchJson(url, { headers: { "User-Agent": "Mozilla/5.0" } });
        const list = Array.isArray(j?.data?.list) ? j.data.list : [];
        return list.slice(0, n).map((x) => ({
          title: String(x.title || "").trim(),
          date: String(x.notice_date || x.display_time || "").slice(0, 10),
          type: (Array.isArray(x.columns) ? x.columns : []).map((c2) => c2.column_name).filter(Boolean).join("\u3001"),
          url: x.art_code ? `https://data.eastmoney.com/notices/detail/${c}/${x.art_code}.html` : ""
        }));
      }
      async function fetchFastNews(keyword, count = 8) {
        const n = Math.min(Math.max(Number(count) || 8, 1), 15);
        const url = `https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=100&req_trace=${Date.now()}`;
        const j = await fetchJson(url, { headers: { "User-Agent": "Mozilla/5.0" } });
        const list = Array.isArray(j?.data?.fastNewsList) ? j.data.fastNewsList : [];
        const kw = String(keyword || "").trim();
        let matched = list;
        if (kw) {
          const tokens = kw.split(/\s+/).filter(Boolean);
          matched = list.filter((item) => {
            const text = `${item.title || ""} ${item.summary || ""} ${(item.stockList || []).join(" ")}`;
            return tokens.some((t) => text.includes(t));
          });
        }
        return {
          totalFetched: list.length,
          keyword: kw,
          items: matched.slice(0, n).map((x) => ({
            title: String(x.title || "").trim(),
            time: String(x.showTime || ""),
            summary: stripTags(String(x.summary || "")).slice(0, 320),
            url: x.code ? `https://finance.eastmoney.com/a/${x.code}.html` : "",
            stocks: Array.isArray(x.stockList) ? x.stockList : []
          }))
        };
      }
      function decodeEntities(s) {
        return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
      }
      function stripTags(s) {
        return decodeEntities(String(s || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      }
      function parseBingRss(xml, limit) {
        const out = [];
        const re = /<item>([\s\S]*?)<\/item>/gi;
        let m;
        while ((m = re.exec(xml)) && out.length < limit) {
          const block = m[1];
          const pick = (tag) => {
            const mm = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
            return mm ? mm[1] : "";
          };
          const title = stripTags(pick("title"));
          const link = stripTags(pick("link"));
          const snippet = stripTags(pick("description")).slice(0, 280);
          if (title && link) out.push({ title, url: link, snippet });
        }
        return out;
      }
      async function webSearch(query, { count = 5 } = {}) {
        const q = String(query || "").trim();
        if (!q) return { ok: false, error: "\u641C\u7D22\u5173\u952E\u8BCD\u4E3A\u7A7A" };
        const n = Math.min(Math.max(Number(count) || 5, 1), 8);
        const bingUrl = `https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}&count=${n}`;
        const candidates = [bingUrl];
        if (typeof window !== "undefined") {
          candidates.push(`https://api.allorigins.win/raw?url=${encodeURIComponent(bingUrl)}`);
          candidates.push(`https://corsproxy.io/?url=${encodeURIComponent(bingUrl)}`);
          candidates.push(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(bingUrl)}`);
        }
        let lastError = "";
        for (const url of candidates) {
          try {
            const xml = await fetchText(url, {
              timeout: 12e3,
              headers: { "User-Agent": "Mozilla/5.0", Accept: "application/rss+xml, application/xml, text/xml, */*" }
            });
            const results = parseBingRss(xml, n);
            if (results.length) {
              return { ok: true, query: q, source: url === bingUrl ? "bing" : "bing-proxy", results };
            }
            lastError = "\u672A\u89E3\u6790\u5230\u641C\u7D22\u7ED3\u679C";
          } catch (e) {
            lastError = e && e.message ? e.message : String(e);
          }
        }
        return {
          ok: false,
          query: q,
          error: `\u8054\u7F51\u641C\u7D22\u6682\u4E0D\u53EF\u7528\uFF08${lastError || "\u65E0\u6CD5\u8BBF\u95EE\u641C\u7D22\u6E90"}\uFF09\u3002\u8BF7\u57FA\u4E8E\u5DF2\u6709\u4FE1\u606F\u56DE\u7B54\uFF0C\u5E76\u660E\u786E\u8BF4\u660E\u672A\u80FD\u8054\u7F51\u6838\u5B9E\u3002`
        };
      }
      function summarizeStock(data) {
        const a = data.analysis || {};
        return {
          stock: data.stock,
          quote: data.quote,
          params: a.params,
          status: a.status,
          weeklyStatus: a.weeklyStatus,
          elder: a.elder,
          openPosition: a.openPosition,
          stats: a.stats,
          recentSignals: (a.signals || []).slice(-8),
          recentTrades: (a.trades || []).slice(-5),
          recentDailyBars: (data.daily || []).slice(-10),
          recentWeeklyBars: (data.weekly || []).slice(-5)
        };
      }
      function compactCbItem(item) {
        return {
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
          bondRating: item.rating || item.bondRating || null,
          creditScore: item.credit ? item.credit.score : item.creditScore,
          creditGrade: item.credit ? item.credit.grade : item.creditGrade,
          creditLabel: item.credit ? item.credit.label : item.creditLabel,
          stateOwned: item.stateOwned,
          ownershipLabel: item.ownershipLabel,
          orgForm: item.orgForm,
          controller: item.controller,
          holder: item.holder
        };
      }
      function filterBonds(items, args = {}) {
        const maxDl = args.maxDoubleLow == null ? 160 : Number(args.maxDoubleLow);
        const maxPrice = args.maxPrice == null ? 140 : Number(args.maxPrice);
        const minRating = args.minRating && args.minRating !== "all" ? String(args.minRating) : null;
        const minRank = minRating ? RATING_RANK[minRating] ?? -1 : -1;
        const excludeNear = args.excludeNear !== false;
        const stateOwnedOnly = args.stateOwnedOnly === true;
        return items.filter((it) => {
          if (Number.isFinite(maxDl) && it.doubleLow != null && it.doubleLow > maxDl) return false;
          if (Number.isFinite(maxPrice) && it.price != null && it.price > maxPrice) return false;
          if (excludeNear && it.remainingYears != null && it.remainingYears < 0.5) return false;
          if (minRank >= 0) {
            const rating = it.rating || it.bondRating;
            const rank = RATING_RANK[rating];
            if (rank == null || rank < minRank) return false;
          }
          if (stateOwnedOnly && it.stateOwned !== true) return false;
          return true;
        }).sort((a, b) => (a.doubleLow ?? 1e9) - (b.doubleLow ?? 1e9));
      }
      async function executeTool(name, args, env) {
        if (name === "get_page_context") {
          const ctx = env.context || {};
          const cb = ctx.cb ? {
            modalOpen: ctx.cb.modalOpen,
            loadedFilters: ctx.cb.loadedFilters,
            currentFilters: ctx.cb.currentFilters,
            totalAll: ctx.cb.totalAll,
            loaded: ctx.cb.loaded,
            topByDoubleLow: (ctx.cb.items || []).slice(0, 12),
            note: "\u5982\u9700\u5B8C\u6574\u5217\u8868\u6216\u81EA\u5B9A\u4E49\u7B5B\u9009\uFF0C\u8BF7\u8C03\u7528 get_convertible_bonds"
          } : null;
          return { ok: true, context: { ...ctx, cb, note: ctx.note || "\u5F53\u524D\u9875\u9762\u4E0A\u4E0B\u6587" } };
        }
        if (name === "get_stock_analysis") {
          const code = String(args?.code || env.context?.stock?.code || "").trim();
          if (!code) return { ok: false, error: "\u5F53\u524D\u9875\u9762\u6CA1\u6709\u6253\u5F00\u80A1\u7968\uFF0C\u8BF7\u63D0\u4F9B\u80A1\u7968\u4EE3\u7801\uFF08\u5982 600519 \u6216 00700\uFF09\u3002" };
          if (!env.loadStockFn) return { ok: false, error: "\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u52A0\u8F7D\u80A1\u7968\u6570\u636E\u3002" };
          try {
            const data = await env.loadStockFn(code);
            return { ok: true, code, ...summarizeStock(data) };
          } catch (e) {
            return { ok: false, code, error: e && e.message ? e.message : String(e) };
          }
        }
        if (name === "get_convertible_bonds") {
          const limit = Math.min(Math.max(Number(args?.limit) || 15, 1), 50);
          const argsFilters = {
            maxDl: args?.maxDoubleLow == null ? 160 : Number(args.maxDoubleLow),
            maxPrice: args?.maxPrice == null ? 140 : Number(args.maxPrice),
            minRating: args?.minRating || "all",
            excludeNear: args?.excludeNear !== false
          };
          const stateOwnedOnly = args?.stateOwnedOnly === true;
          const ctxCb = env.context?.cb;
          let items = null;
          let source = "";
          if (ctxCb && Array.isArray(ctxCb.items) && ctxCb.items.length) {
            const loaded = ctxCb.loadedFilters || {};
            const covers = loaded.maxDl == null || argsFilters.maxDl <= Number(loaded.maxDl) && argsFilters.maxPrice <= Number(loaded.maxPrice || 140) && (argsFilters.minRating === "all" || (RATING_RANK[argsFilters.minRating] ?? -1) >= (RATING_RANK[loaded.minRating] ?? -1)) && (!loaded.excludeNear || argsFilters.excludeNear);
            if (covers) {
              items = ctxCb.items;
              source = "page-context";
            }
          }
          if (!items) {
            if (!env.loadCbListFn) return { ok: false, error: "\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u52A0\u8F7D\u53EF\u8F6C\u503A\u6570\u636E\u3002" };
            try {
              const data = await env.loadCbListFn(argsFilters);
              items = data.items || [];
              source = "live";
            } catch (e) {
              return { ok: false, error: e && e.message ? e.message : String(e) };
            }
          }
          const filtered = filterBonds(items, { ...args, stateOwnedOnly });
          return {
            ok: true,
            source,
            filters: { ...argsFilters, stateOwnedOnly },
            totalMatched: filtered.length,
            returned: Math.min(filtered.length, limit),
            items: filtered.slice(0, limit).map(compactCbItem)
          };
        }
        if (name === "get_stock_announcements") {
          if (env.webSearchEnabled === false) return { ok: false, error: "\u7528\u6237\u5DF2\u5173\u95ED\u8054\u7F51\u641C\u7D22\uFF0C\u8BF7\u57FA\u4E8E\u5DF2\u6709\u4FE1\u606F\u56DE\u7B54\u3002" };
          const code = String(args?.code || env.context?.stock?.code || "").trim();
          if (!code) return { ok: false, error: "\u8BF7\u63D0\u4F9B 6 \u4F4D A \u80A1\u4EE3\u7801\uFF0C\u6216\u5148\u6253\u5F00\u4E00\u53EA\u80A1\u7968\u3002" };
          try {
            const items = await fetchStockAnnouncements(code, args?.count);
            return { ok: true, code, count: items.length, items };
          } catch (e) {
            return { ok: false, code, error: e && e.message ? e.message : String(e) };
          }
        }
        if (name === "get_financial_news") {
          if (env.webSearchEnabled === false) return { ok: false, error: "\u7528\u6237\u5DF2\u5173\u95ED\u8054\u7F51\u641C\u7D22\uFF0C\u8BF7\u57FA\u4E8E\u5DF2\u6709\u4FE1\u606F\u56DE\u7B54\u3002" };
          const keyword = String(args?.keyword || env.context?.stock?.name || env.context?.stock?.code || "").trim();
          try {
            const res = await fetchFastNews(keyword, args?.count);
            return { ok: true, ...res };
          } catch (e) {
            return { ok: false, keyword, error: e && e.message ? e.message : String(e) };
          }
        }
        if (name === "web_search") {
          if (env.webSearchEnabled === false) return { ok: false, error: "\u7528\u6237\u5DF2\u5173\u95ED\u8054\u7F51\u641C\u7D22\uFF0C\u8BF7\u57FA\u4E8E\u5DF2\u6709\u4FE1\u606F\u56DE\u7B54\u3002" };
          if (env.webSearchFn) return env.webSearchFn(args?.query, args);
          return webSearch(args?.query, args);
        }
        return { ok: false, error: `\u672A\u77E5\u5DE5\u5177\uFF1A${name}` };
      }
      function toolStatusText(name, args) {
        if (name === "get_page_context") return "\u6B63\u5728\u8BFB\u53D6\u5F53\u524D\u9875\u9762\u6570\u636E\u2026";
        if (name === "get_stock_analysis") return `\u6B63\u5728\u5206\u6790\u80A1\u7968${args?.code ? ` ${args.code}` : ""}\u2026`;
        if (name === "get_convertible_bonds") return "\u6B63\u5728\u7B5B\u9009\u53CC\u4F4E\u53EF\u8F6C\u503A\u2026";
        if (name === "get_stock_announcements") return `\u6B63\u5728\u67E5\u8BE2\u516C\u544A${args?.code ? ` ${args.code}` : ""}\u2026`;
        if (name === "get_financial_news") return `\u6B63\u5728\u67E5\u8BE2\u8D22\u7ECF\u5FEB\u8BAF${args?.keyword ? `\uFF1A${String(args.keyword).slice(0, 30)}` : ""}\u2026`;
        if (name === "web_search") return `\u6B63\u5728\u8054\u7F51\u641C\u7D22\uFF1A${String(args?.query || "").slice(0, 40)}\u2026`;
        return "\u6B63\u5728\u8C03\u7528\u5DE5\u5177\u2026";
      }
      async function callDeepSeek({ apiKey, model, messages, tools, timeout = 6e4 }) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
          const body = {
            model: model || "deepseek-chat",
            messages,
            temperature: 0.35,
            max_tokens: 1600,
            stream: false
          };
          if (tools && tools.length) {
            body.tools = tools;
            body.tool_choice = "auto";
          }
          const res = await fetch(DEEPSEEK_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify(body),
            signal: controller.signal
          });
          const text = await res.text();
          let data = null;
          try {
            data = JSON.parse(text);
          } catch {
            data = null;
          }
          if (!res.ok) {
            const msg = data?.error?.message || text.slice(0, 200) || `HTTP ${res.status}`;
            if (res.status === 401) throw new Error("DeepSeek API Key \u65E0\u6548\u6216\u5DF2\u5931\u6548\uFF0C\u8BF7\u5230\u201CAI \u8BBE\u7F6E\u201D\u4E2D\u68C0\u67E5\u3002");
            if (res.status === 402) throw new Error("DeepSeek \u8D26\u6237\u4F59\u989D\u4E0D\u8DB3\uFF0C\u8BF7\u5145\u503C\u540E\u518D\u8BD5\u3002");
            if (res.status === 429) throw new Error("DeepSeek \u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002");
            throw new Error(`DeepSeek \u63A5\u53E3\u9519\u8BEF\uFF1A${msg}`);
          }
          if (!data || !Array.isArray(data.choices) || !data.choices.length) {
            throw new Error("DeepSeek \u8FD4\u56DE\u5185\u5BB9\u4E3A\u7A7A\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
          }
          return data;
        } catch (e) {
          if (e && e.name === "AbortError") throw new Error("DeepSeek \u8BF7\u6C42\u8D85\u65F6\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002");
          throw e;
        } finally {
          clearTimeout(timer);
        }
      }
      async function chatWithAgent2({
        apiKey,
        model = "deepseek-chat",
        messages = [],
        context = null,
        loadStockFn = null,
        loadCbListFn = null,
        webSearchFn = null,
        enableWebSearch = true,
        onStatus = null
      } = {}) {
        const key = String(apiKey || "").trim();
        if (!key) throw new Error("\u8BF7\u5148\u5728\u201CAI \u8BBE\u7F6E\u201D\u4E2D\u586B\u5199 DeepSeek API Key\u3002");
        const history = (Array.isArray(messages) ? messages : []).filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content).slice(-12).map((m) => ({ role: m.role, content: String(m.content).slice(0, 4e3) }));
        if (!history.length) throw new Error("\u8BF7\u8F93\u5165\u95EE\u9898\u3002");
        const env = { context, loadStockFn, loadCbListFn, webSearchFn, webSearchEnabled: enableWebSearch !== false };
        const webToolNames = /* @__PURE__ */ new Set(["web_search", "get_stock_announcements", "get_financial_news"]);
        const activeTools = enableWebSearch === false ? TOOLS.filter((t) => !webToolNames.has(t.function.name)) : TOOLS;
        const chatMessages = [{ role: "system", content: SYSTEM_PROMPT }, ...history];
        const toolLog = [];
        const status = (s) => {
          try {
            if (typeof onStatus === "function") onStatus(s);
          } catch {
          }
        };
        for (let step = 0; step < 4; step++) {
          status({ stage: "thinking", message: step === 0 ? "\u6B63\u5728\u601D\u8003\u2026" : "\u6B63\u5728\u6574\u7406\u5DE5\u5177\u7ED3\u679C\u2026" });
          const data2 = await callDeepSeek({ apiKey: key, model, messages: chatMessages, tools: activeTools });
          const msg2 = data2.choices[0].message || {};
          const toolCalls = Array.isArray(msg2.tool_calls) ? msg2.tool_calls : [];
          if (!toolCalls.length) {
            return {
              content: String(msg2.content || "").trim() || "\uFF08\u6A21\u578B\u672A\u8FD4\u56DE\u6587\u5B57\u5185\u5BB9\uFF09",
              toolCalls: toolLog,
              model: data2.model || model,
              usage: data2.usage || null
            };
          }
          chatMessages.push({ role: "assistant", content: msg2.content || "", tool_calls: toolCalls });
          for (const tc of toolCalls) {
            const name = tc.function?.name || "";
            let args = {};
            try {
              args = JSON.parse(tc.function?.arguments || "{}");
            } catch {
              args = {};
            }
            status({ stage: "tool", tool: name, message: toolStatusText(name, args) });
            let result;
            try {
              result = await executeTool(name, args, env);
            } catch (e) {
              result = { ok: false, error: e && e.message ? e.message : String(e) };
            }
            toolLog.push({ name, args, ok: result?.ok !== false });
            chatMessages.push({
              role: "tool",
              tool_call_id: tc.id,
              content: truncate(JSON.stringify(result))
            });
          }
        }
        status({ stage: "thinking", message: "\u6B63\u5728\u6C47\u603B\u56DE\u7B54\u2026" });
        const data = await callDeepSeek({ apiKey: key, model, messages: chatMessages });
        const msg = data.choices?.[0]?.message || {};
        return {
          content: String(msg.content || "").trim() || "\uFF08\u6A21\u578B\u672A\u8FD4\u56DE\u6587\u5B57\u5185\u5BB9\uFF09",
          toolCalls: toolLog,
          model: data.model || model,
          usage: data.usage || null
        };
      }
      module.exports = {
        SYSTEM_PROMPT,
        TOOLS,
        chatWithAgent: chatWithAgent2,
        executeTool,
        webSearch,
        parseBingRss,
        filterBonds,
        compactCbItem,
        summarizeStock,
        fetchStockAnnouncements,
        fetchFastNews
      };
    }
  });

  // src/backend/bottom.js
  var require_bottom = __commonJS({
    "src/backend/bottom.js"(exports, module) {
      "use strict";
      var EM_DATA = "https://datacenter-web.eastmoney.com/api/data/v1/get";
      var TX_INDEX_URL = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,900,qfq";
      var DANJUAN_URL = "https://danjuanfunds.com/djapi/index_eva/detail/SH000300";
      var THRESHOLDS = Object.freeze({
        guaranteeClear: 255,
        guaranteeWatch: 265,
        guaranteeHot: 280,
        guaranteeExtreme: 222,
        ratioBuyTurnoverClear: 7,
        ratioBuyTurnoverHot: 12,
        balanceDrawdownClear: 18,
        balanceDrawdownWindow: 250,
        drainRatioClear: 30,
        drainRatioExtreme: 25,
        drainLookbackYears: 3,
        pePercentileClear: 0.2,
        balanceWatermarkYears: 3,
        ratioBalanceMarketClear: 2.3
      });
      var STRATEGY_STATS = Object.freeze({
        policyBottomCount: 4,
        newLowCount: 3,
        newLowCasesPct: [7.6, 0.3, 5.3],
        avgTradingDays: 58,
        avgDeclinePct: 4.4,
        typicalDeclinePct: 5,
        maxDeclinePct: 7.6,
        videoPbPercentilePct: 13,
        policyYears: [2008, 2018, 2022, 2024]
      });
      var HISTORIC_LOWS = Object.freeze([
        { date: "2022-04-26", kind: "\u6C47\u7387+\u75AB\u60C5\u5E95", shLow: 2886.43, balanceRatioPct: 2.65, finRatioPct: 5.33, guaranteePct: 235.1, drawdownPct: 19.99 },
        { date: "2022-10-31", kind: "\u5916\u8D44\u6D41\u51FA\u5E95", shLow: 2893.48, balanceRatioPct: 2.51, finRatioPct: 6.39, guaranteePct: 254, drawdownPct: 17.31 },
        { date: "2024-02-05", kind: "\u6D41\u52A8\u6027\u5E95", shLow: 2702.19, balanceRatioPct: 2.52, finRatioPct: 5.64, guaranteePct: 222, drawdownPct: 11.61 },
        { date: "2024-09-13", kind: "\u653F\u7B56\u5E95\u524D\u591C", shLow: 2704.09, balanceRatioPct: 2.27, finRatioPct: 6.81, guaranteePct: 230.8, drawdownPct: 18.03 },
        { date: "2025-04-07", kind: "\u5173\u7A0E\u51B2\u51FB\u5E95", shLow: 3096.58, balanceRatioPct: 2.58, finRatioPct: 8.2, guaranteePct: 240.5, drawdownPct: 5.01 }
      ]);
      var DEFAULT_ANCHOR_DATE = "2026-11-27";
      function num(v) {
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      }
      function clamp(v, lo, hi) {
        return Math.min(hi, Math.max(lo, v));
      }
      function round(v, digits = 2) {
        if (v == null || !Number.isFinite(v)) return null;
        const p = 10 ** digits;
        return Math.round(v * p) / p;
      }
      function addDays(dateStr, days) {
        const d = /* @__PURE__ */ new Date(`${dateStr}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
      }
      function isValidDate(s) {
        return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`));
      }
      async function fetchJson(url, { timeout = 15e3, headers = {} } = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
          const res = await fetch(url, {
            headers: { Accept: "application/json, */*", "User-Agent": "Mozilla/5.0", ...headers },
            signal: controller.signal
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await res.json();
        } finally {
          clearTimeout(timer);
        }
      }
      async function fetchJsonRetry(url, opts = {}, retries = 1) {
        let lastErr = null;
        for (let i = 0; i <= retries; i++) {
          try {
            return await fetchJson(url, opts);
          } catch (e) {
            lastErr = e;
            if (i < retries) await new Promise((r) => setTimeout(r, 350 * (i + 1)));
          }
        }
        throw lastErr;
      }
      async function fetchMarginHistory() {
        const pages = [1, 2];
        const results = await Promise.allSettled(
          pages.map(
            (page) => fetchJsonRetry(
              `${EM_DATA}?reportName=RPTA_WEB_MARGIN_DAILYTRADE&columns=ALL&pageNumber=${page}&pageSize=500&sortColumns=STATISTICS_DATE&sortTypes=-1`,
              { timeout: 12e3 },
              1
            )
          )
        );
        const rows = [];
        for (const res of results) {
          if (res.status !== "fulfilled") continue;
          const list = res.value?.result?.data;
          if (Array.isArray(list)) rows.push(...list);
        }
        if (!rows.length) {
          const firstErr = results.find((r) => r.status === "rejected");
          throw firstErr?.reason || new Error("\u4E24\u878D\u6570\u636E\u4E3A\u7A7A");
        }
        const map = /* @__PURE__ */ new Map();
        for (const r of rows) {
          const date = String(r.STATISTICS_DATE || "").slice(0, 10);
          if (!isValidDate(date)) continue;
          const finBalance = num(r.FIN_BALANCE);
          const loanBalance = num(r.LOAN_BALANCE);
          const marginBalance = num(r.MARGIN_BALANCE) ?? (finBalance != null && loanBalance != null ? finBalance + loanBalance : null);
          map.set(date, {
            date,
            finBalance,
            loanBalance,
            marginBalance,
            finBuyAmt: num(r.FIN_BUY_AMT),
            loanSellAmt: num(r.LOAN_SELL_AMT),
            marginTradeAmt: num(r.MARGIN_TRADE_AMT),
            tradeAmtRatio: num(r.TRADE_AMT_RATIO),
            guarantee: num(r.AVG_GUARANTEE_RATIO),
            guaranteeTotal: num(r.TOTAL_GUARANTEE),
            balanceRatio: num(r.BALANCE_RATIO),
            sciClose: num(r.SCI_CLOSE_PRICE)
          });
        }
        return Array.from(map.values()).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      }
      async function fetchIndexHistory() {
        const errors = [];
        const normalizeRows = (rows) => {
          rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
          if (!rows.length) throw new Error("\u884C\u60C5\u4E3A\u7A7A");
          return rows;
        };
        try {
          const json = await fetchJsonRetry(TX_INDEX_URL, { timeout: 12e3, headers: { Referer: "https://gu.qq.com/" } }, 1);
          const node = json?.data?.sh000001;
          if (!node) throw new Error("\u4E0A\u8BC1\u6307\u6570\u884C\u60C5\u4E3A\u7A7A");
          const raw = node.qfqday || node.day || node.qfq_kline || node.kline || [];
          const rows = [];
          for (const row of raw) {
            if (!Array.isArray(row) || row.length < 6) continue;
            const date = String(row[0]);
            if (!isValidDate(date)) continue;
            const close = num(row[2]);
            if (close == null) continue;
            rows.push({ date, open: num(row[1]), close, high: num(row[3]), low: num(row[4]), volume: num(row[5]) });
          }
          if (rows.length) return normalizeRows(rows);
          throw new Error("\u4E0A\u8BC1\u6307\u6570\u884C\u60C5\u89E3\u6790\u5931\u8D25");
        } catch (e) {
          errors.push(`\u817E\u8BAF:${e.message || e}`);
        }
        try {
          const json = await fetchJsonRetry(
            `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000001&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=1&end=20500101&lmt=900`,
            { timeout: 1e4, headers: { Referer: "https://quote.eastmoney.com/" } },
            1
          );
          const rows = [];
          for (const line of json?.data?.klines || []) {
            const f = String(line).split(",");
            if (f.length < 6) continue;
            const date = f[0];
            const close = num(f[2]);
            if (!isValidDate(date) || close == null) continue;
            rows.push({ date, open: num(f[1]), close, high: num(f[3]), low: num(f[4]), volume: num(f[5]) });
          }
          if (rows.length) return normalizeRows(rows);
          throw new Error("K \u7EBF\u4E3A\u7A7A");
        } catch (e) {
          errors.push(`\u4E1C\u8D22:${e.message || e}`);
        }
        if (typeof window === "undefined") {
          try {
            const json = await fetchJsonRetry(
              `https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=sh000001&scale=240&ma=no&datalen=900`,
              { timeout: 1e4, headers: { Referer: "https://finance.sina.com.cn/" } },
              1
            );
            const rows = [];
            for (const item of Array.isArray(json) ? json : []) {
              const date = String(item.day || "");
              const close = num(item.close);
              if (!isValidDate(date) || close == null) continue;
              rows.push({ date, open: num(item.open), close, high: num(item.high), low: num(item.low), volume: num(item.volume) });
            }
            if (rows.length) return normalizeRows(rows);
            throw new Error("K \u7EBF\u4E3A\u7A7A");
          } catch (e) {
            errors.push(`\u65B0\u6D6A:${e.message || e}`);
          }
        }
        throw new Error(`\u4E0A\u8BC1\u6307\u6570\u83B7\u53D6\u5931\u8D25\uFF08${errors.join("\uFF1B")}\uFF09`);
      }
      async function fetchBondYield() {
        const json = await fetchJsonRetry(
          `${EM_DATA}?reportName=RPTA_WEB_TREASURYYIELD&columns=ALL&pageNumber=1&pageSize=40&sortColumns=SOLAR_DATE&sortTypes=-1`,
          { timeout: 12e3 },
          1
        );
        const list = json?.result?.data;
        if (!Array.isArray(list) || !list.length) throw new Error("\u56FD\u503A\u6536\u76CA\u7387\u6570\u636E\u4E3A\u7A7A");
        const rows = list.map((r) => ({
          date: String(r.SOLAR_DATE || "").slice(0, 10),
          cn10: num(r.EMM00166466),
          cn2: num(r.EMM00588704),
          us10: num(r.EMG00001310),
          us2: num(r.EMG00001306)
        })).filter((r) => isValidDate(r.date)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
        if (!rows.length) throw new Error("\u56FD\u503A\u6536\u76CA\u7387\u89E3\u6790\u5931\u8D25");
        return rows;
      }
      var valuationCache = null;
      async function fetchValuation() {
        const direct = () => fetchJsonRetry(DANJUAN_URL, { timeout: 7e3 }, 1);
        const proxies = [
          `https://api.allorigins.win/raw?url=${encodeURIComponent(DANJUAN_URL)}`,
          `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(DANJUAN_URL)}`
        ];
        const parse = (json) => {
          const data = json?.data?.data || json?.data || {};
          const pe = num(data.pe);
          if (pe == null) throw new Error("\u4F30\u503C\u6570\u636E\u4E3A\u7A7A");
          const out = {
            date: data.date || null,
            pe,
            pb: num(data.pb),
            pePercentile: num(data.pe_percentile),
            pbPercentile: num(data.pb_percentile),
            dividendYield: num(data.yeild),
            roe: num(data.roe)
          };
          valuationCache = out;
          return out;
        };
        try {
          return parse(await direct());
        } catch (directErr) {
          if (typeof window !== "undefined") {
            const backendUrl = String(typeof globalThis !== "undefined" && globalThis.__ttsBackendUrl && globalThis.__ttsBackendUrl() || "").replace(/\/$/, "");
            const proxyFns = proxies.map(async (url) => {
              const res = await fetch(url, { signal: AbortSignal.timeout(8e3) });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              return parse(await res.json());
            });
            if (backendUrl) {
              proxyFns.unshift(
                (async () => {
                  const res = await fetch(`${backendUrl}/api/proxy/valuation`, { signal: AbortSignal.timeout(8e3) });
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  return parse(await res.json());
                })()
              );
            }
            try {
              return await Promise.any(proxyFns);
            } catch {
              if (valuationCache) return valuationCache;
              throw directErr;
            }
          }
          if (valuationCache) return valuationCache;
          throw directErr;
        }
      }
      function rowTurnover(r) {
        if (!r) return null;
        if (r.marginTradeAmt != null && r.tradeAmtRatio != null && r.tradeAmtRatio > 0) {
          return r.marginTradeAmt / (r.tradeAmtRatio / 100);
        }
        return null;
      }
      function rowFinRatio(r) {
        if (!r || r.finBuyAmt == null) return null;
        const turnover = rowTurnover(r);
        return turnover && turnover > 0 ? r.finBuyAmt / turnover * 100 : null;
      }
      function buildDrawdownSeries(rows, window2 = THRESHOLDS.balanceDrawdownWindow) {
        const out = /* @__PURE__ */ new Map();
        for (let i = 0; i < rows.length; i++) {
          const start = Math.max(0, i - window2 + 1);
          let peak = null;
          let peakDate = null;
          for (let j = start; j <= i; j++) {
            const v = rows[j].marginBalance;
            if (v != null && (peak == null || v > peak)) {
              peak = v;
              peakDate = rows[j].date;
            }
          }
          const bal = rows[i].marginBalance;
          const drawdown = peak && bal != null ? (peak - bal) / peak * 100 : null;
          out.set(rows[i].date, { peak, peakDate, drawdown });
        }
        return out;
      }
      function computeMA(rows, period = 20) {
        const out = new Array(rows.length).fill(null);
        let sum = 0;
        for (let i = 0; i < rows.length; i++) {
          sum += rows[i].close;
          if (i >= period) sum -= rows[i - period].close;
          if (i >= period - 1) out[i] = sum / period;
        }
        return out;
      }
      function buildMarginReport({ marginRows, indexRows, valuation, bond }) {
        const mrows = Array.isArray(marginRows) ? marginRows.slice().sort((a, b) => a.date < b.date ? -1 : 1) : [];
        const irows = Array.isArray(indexRows) ? indexRows.slice().sort((a, b) => a.date < b.date ? -1 : 1) : [];
        const latestMargin = mrows[mrows.length - 1] || null;
        const latestIndex = irows[irows.length - 1] || null;
        const asof = latestIndex?.date || latestMargin?.date || null;
        const marginByDate = new Map(mrows.map((r) => [r.date, r]));
        const ddSeries = buildDrawdownSeries(mrows);
        const balanceTotal = latestMargin?.marginBalance ?? null;
        const guar = latestMargin?.guarantee ?? null;
        const finRatio = rowFinRatio(latestMargin);
        const turnover = rowTurnover(latestMargin);
        const ddLatest = latestMargin ? ddSeries.get(latestMargin.date) : null;
        const drawdown = ddLatest?.drawdown ?? null;
        const peakBalance = ddLatest?.peak ?? null;
        const peakDate = ddLatest?.peakDate ?? null;
        let watermark = null;
        if (mrows.length && balanceTotal != null && asof) {
          const cutoff = addDays(asof, -Math.floor(365.25 * THRESHOLDS.balanceWatermarkYears));
          const windowRows = mrows.filter((r) => r.date >= cutoff && r.marginBalance != null);
          if (windowRows.length) {
            let lowRow = windowRows[0];
            for (const r of windowRows) {
              if (r.marginBalance < lowRow.marginBalance) lowRow = r;
            }
            if (lowRow.marginBalance) {
              watermark = {
                low: lowRow.marginBalance,
                lowDate: lowRow.date,
                multiple: balanceTotal / lowRow.marginBalance
              };
            }
          }
        }
        let indexMetrics = null;
        if (latestIndex && latestIndex.volume != null) {
          const cutoff = addDays(asof, -Math.floor(365.25 * THRESHOLDS.drainLookbackYears));
          let windowRows = irows.filter((r) => r.date >= cutoff && r.volume != null);
          if (!windowRows.length) windowRows = irows.slice(-750);
          let peakVolRow = windowRows[0];
          for (const r of windowRows) {
            if (r.volume > peakVolRow.volume) peakVolRow = r;
          }
          const drainRatio = peakVolRow.volume ? latestIndex.volume / peakVolRow.volume * 100 : null;
          indexMetrics = {
            date: latestIndex.date,
            close: latestIndex.close,
            volume: latestIndex.volume,
            peakVolume: peakVolRow.volume,
            peakVolumeDate: peakVolRow.date,
            drainRatio
          };
        }
        const pe = valuation?.pe ?? null;
        const pePercentile = valuation?.pePercentile ?? null;
        const pb = valuation?.pb ?? null;
        const pbPercentile = valuation?.pbPercentile ?? null;
        const dividendYield = valuation?.dividendYield ?? null;
        const latestBond = bond?.latest || null;
        const cn10 = latestBond?.cn10 ?? null;
        const us10 = latestBond?.us10 ?? null;
        const us2 = latestBond?.us2 ?? null;
        const cn10Change20 = bond?.cn10Change20 ?? null;
        const erp = pe && pe > 0 && cn10 != null ? 100 / pe - cn10 : null;
        const mainHit = finRatio != null && finRatio < THRESHOLDS.ratioBuyTurnoverClear || guar != null && guar <= THRESHOLDS.guaranteeClear;
        const signals = [];
        if (guar == null) {
          signals.push({
            key: "guarantee",
            name: "\u5E73\u5747\u7EF4\u6301\u62C5\u4FDD\u6BD4\u4F8B",
            value: "N/A",
            valueNum: null,
            threshold: `\u2264${THRESHOLDS.guaranteeClear}%\uFF08\u9884\u8B66\u533A \u2264${THRESHOLDS.guaranteeWatch}%\uFF0C\u6781\u7AEF ${THRESHOLDS.guaranteeExtreme}%\uFF09`,
            triggered: null,
            note: "\u6570\u636E\u7F3A\u5931"
          });
        } else {
          signals.push({
            key: "guarantee",
            name: "\u5E73\u5747\u7EF4\u6301\u62C5\u4FDD\u6BD4\u4F8B",
            value: `${guar.toFixed(1)}%`,
            valueNum: round(guar, 2),
            threshold: `\u2264${THRESHOLDS.guaranteeClear}%\uFF08\u9884\u8B66\u533A \u2264${THRESHOLDS.guaranteeWatch}%\uFF0C\u6781\u7AEF ${THRESHOLDS.guaranteeExtreme}%\uFF09`,
            triggered: guar <= THRESHOLDS.guaranteeClear,
            note: "\u6821\u51C6: \u4F4E\u70B9\u4E2D\u4F4D 260.8% / \u9AD8\u70B9\u4E2D\u4F4D 281.7%"
          });
        }
        if (finRatio == null) {
          signals.push({
            key: "finRatio",
            name: "\u878D\u8D44\u4E70\u5165\u989D/\u5168A\u6210\u4EA4\u989D",
            value: "N/A",
            valueNum: null,
            threshold: `<${THRESHOLDS.ratioBuyTurnoverClear}%\uFF08\u8FC7\u70ED >${THRESHOLDS.ratioBuyTurnoverHot}%\uFF09`,
            triggered: null,
            note: "\u6570\u636E\u7F3A\u5931"
          });
        } else {
          signals.push({
            key: "finRatio",
            name: "\u878D\u8D44\u4E70\u5165\u989D/\u5168A\u6210\u4EA4\u989D",
            value: `${finRatio.toFixed(2)}%`,
            valueNum: round(finRatio, 2),
            threshold: `<${THRESHOLDS.ratioBuyTurnoverClear}%\uFF08\u8FC7\u70ED >${THRESHOLDS.ratioBuyTurnoverHot}%\uFF09`,
            triggered: finRatio < THRESHOLDS.ratioBuyTurnoverClear,
            note: `\u878D\u8D44\u4E70\u5165\u989D ${latestMargin.finBuyAmt.toFixed(0)} \u4EBF / \u4F30\u7B97\u6210\u4EA4\u989D ${turnover.toFixed(0)} \u4EBF\uFF08\u4E1C\u8D22\u4E24\u878D\u4EA4\u6613\u5360\u6BD4\u53CD\u63A8\uFF09`
          });
        }
        if (drawdown == null) {
          signals.push({
            key: "drawdown",
            name: "\u4E24\u878D\u4F59\u989D\u81EA\u9AD8\u70B9\u56DE\u64A4",
            value: "N/A",
            valueNum: null,
            threshold: `\u2265${THRESHOLDS.balanceDrawdownClear}%`,
            triggered: null,
            note: "\u6570\u636E\u7F3A\u5931"
          });
        } else {
          signals.push({
            key: "drawdown",
            name: "\u4E24\u878D\u4F59\u989D\u81EA\u9AD8\u70B9\u56DE\u64A4",
            value: `${drawdown.toFixed(2)}%`,
            valueNum: round(drawdown, 2),
            threshold: `\u2265${THRESHOLDS.balanceDrawdownClear}%`,
            triggered: drawdown >= THRESHOLDS.balanceDrawdownClear,
            note: `\u9AD8\u70B9 ${peakBalance.toFixed(0)} \u4EBF\uFF08${peakDate}\uFF09\u2192 \u73B0 ${balanceTotal.toFixed(0)} \u4EBF`
          });
        }
        const drain = indexMetrics?.drainRatio ?? null;
        if (drain == null) {
          signals.push({
            key: "drainRatio",
            name: "\u4E0A\u8BC1\u6210\u4EA4\u91CF/\u8FD13\u5E74\u5929\u91CF",
            value: "N/A",
            valueNum: null,
            threshold: `\u2264${THRESHOLDS.drainRatioClear}%\uFF08\u5730\u91CF ${THRESHOLDS.drainRatioExtreme}%\uFF09`,
            triggered: null,
            note: "\u6570\u636E\u7F3A\u5931"
          });
        } else {
          signals.push({
            key: "drainRatio",
            name: "\u4E0A\u8BC1\u6210\u4EA4\u91CF/\u8FD13\u5E74\u5929\u91CF",
            value: `${drain.toFixed(1)}%`,
            valueNum: round(drain, 2),
            threshold: `\u2264${THRESHOLDS.drainRatioClear}%\uFF08\u5730\u91CF ${THRESHOLDS.drainRatioExtreme}%\uFF09`,
            triggered: drain <= THRESHOLDS.drainRatioClear,
            note: `\u5929\u91CF\u57FA\u51C6 ${indexMetrics.peakVolumeDate}\uFF08\u6210\u4EA4\u91CF\u53E3\u5F84\uFF09`
          });
        }
        if (pePercentile == null) {
          signals.push({
            key: "pePercentile",
            name: "\u6CAA\u6DF1300 PE \u8FD110\u5E74\u5206\u4F4D",
            value: "N/A",
            valueNum: null,
            threshold: `\u2264${Math.round(THRESHOLDS.pePercentileClear * 100)}%`,
            triggered: null,
            note: valuation ? "\u5206\u4F4D\u6570\u636E\u7F3A\u5931" : "\u4F30\u503C\u6570\u636E\u4E0D\u53EF\u7528\uFF08\u53EF\u80FD\u53D7\u8DE8\u57DF\u9650\u5236\uFF09"
          });
        } else {
          const note = erp != null ? `ERP ${erp.toFixed(2)}%\uFF08\u2248${Math.round((1 - pePercentile) * 100)}% \u5206\u4F4D\uFF09` : "";
          signals.push({
            key: "pePercentile",
            name: "\u6CAA\u6DF1300 PE \u8FD110\u5E74\u5206\u4F4D",
            value: `${(pePercentile * 100).toFixed(1)}%`,
            valueNum: round(pePercentile * 100, 2),
            threshold: `\u2264${Math.round(THRESHOLDS.pePercentileClear * 100)}%`,
            triggered: pePercentile <= THRESHOLDS.pePercentileClear,
            note
          });
        }
        let zone = "\u4E2D\u95F4\u533A";
        let zoneAdvice = "\u6760\u6746\u672A\u51FA\u6E05\uFF1A\u6301\u6709\u7EA2\u5229\u8D44\u4EA7\u5403\u80A1\u606F\uFF0C\u7B49\u5F85\u4FE1\u53F7\u3002";
        if (guar == null && finRatio == null) {
          zone = "\u6570\u636E\u4E0D\u8DB3";
          zoneAdvice = "\u62C5\u4FDD\u6BD4\u4F8B\u4E0E\u878D\u8D44\u5360\u6BD4\u6570\u636E\u5747\u7F3A\u5931\uFF0C\u65E0\u6CD5\u5224\u5B9A\u533A\u57DF\u3002";
        } else if (guar != null && guar >= THRESHOLDS.guaranteeHot) {
          zone = "\u8FC7\u70ED\u533A";
          zoneAdvice = "\u6760\u6746\u8FC7\u70ED\uFF08\u62C5\u4FDD\u6BD4\u4F8B\u9AD8\u4F4D=\u52A0\u6760\u6746\u610F\u613F\u5F3A\uFF09\uFF1A\u51CF\u4ED3\u9AD8\u03B2\uFF0C\u52A0\u4ED3\u6536\u606F\u4ED3\u3002";
        } else if (mainHit) {
          zone = "\u51FA\u6E05\u533A";
          zoneAdvice = `\u4E3B\u89E6\u53D1\u6761\u4EF6\u5DF2\u6EE1\u8DB3\uFF08${THRESHOLDS.ratioBuyTurnoverClear}% \u878D\u8D44\u5360\u6BD4\u7EBF / ${THRESHOLDS.guaranteeClear}% \u62C5\u4FDD\u6BD4\u4F8B\u7EBF\uFF09\uFF1A\u53EF\u5F00\u59CB\u5B9A\u6295\u7EA2\u5229/\u5BBD\u57FA\uFF0C\u5206\u6279\u4E0D\u68AD\u54C8\u3002`;
        } else if (guar != null && guar <= THRESHOLDS.guaranteeWatch) {
          zone = "\u9884\u8B66\u533A";
          zoneAdvice = `\u6760\u6746\u63A5\u8FD1\u51FA\u6E05\uFF1A\u53EF\u5C0F\u989D\u5B9A\u6295\uFF0C\u7B49\u62C5\u4FDD\u6BD4\u4F8B\u8DCC\u7834 ${THRESHOLDS.guaranteeClear}% \u6216\u878D\u8D44\u5360\u6BD4\u8DCC\u7834 ${THRESHOLDS.ratioBuyTurnoverClear}% \u518D\u52A0\u7801\u3002`;
        }
        const triggeredCount = signals.filter((s) => s.triggered === true).length;
        const knownCount = signals.filter((s) => s.triggered !== null).length;
        const tag = mainHit ? "\u4E3B\u89E6\u53D1\u5DF2\u6EE1\u8DB3" : "\u4E3B\u89E6\u53D1\u672A\u6EE1\u8DB3";
        let conclusion = "\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u5224\u5B9A";
        if (knownCount) {
          if (triggeredCount >= 4) conclusion = `\u4E94\u4FE1\u53F7\u5171\u632F ${triggeredCount}/${knownCount} \u2192 \u53EF\u786E\u8BA4\u7684\u9636\u6BB5\u6027\u5E95\u90E8\u533A\u57DF\uFF08${tag}\uFF09`;
          else if (triggeredCount >= 2) conclusion = `\u4E94\u4FE1\u53F7\u5171\u632F ${triggeredCount}/${knownCount} \u2192 \u63A5\u8FD1\u5E95\u90E8\uFF0C\u4ECD\u9700\u7B49\u5F85\uFF08${tag}\uFF09`;
          else conclusion = `\u4E94\u4FE1\u53F7\u5171\u632F ${triggeredCount}/${knownCount} \u2192 \u672A\u51FA\u73B0\u5E95\u90E8\u7279\u5F81\uFF08${tag}\uFF09`;
        }
        const trend = buildMarginTrend({ irows, mrows, marginByDate, ddSeries, asof, peakVolume: indexMetrics?.peakVolume });
        const marginDateLag = latestIndex && latestMargin && latestMargin.date < latestIndex.date;
        return {
          asof,
          zone,
          mainHit,
          zoneAdvice,
          conclusion,
          advice: `${zoneAdvice}
${conclusion}`,
          signals,
          triggeredCount,
          knownCount,
          trend,
          historicLows: HISTORIC_LOWS,
          thresholds: THRESHOLDS,
          metrics: {
            marginDate: latestMargin?.date ?? null,
            marginDateLag,
            indexDate: latestIndex?.date ?? null,
            finBalance: latestMargin?.finBalance ?? null,
            loanBalance: latestMargin?.loanBalance ?? null,
            marginBalance: balanceTotal,
            finBuyAmt: latestMargin?.finBuyAmt ?? null,
            turnover: round(turnover, 2),
            guarantee: round(guar, 2),
            guaranteeGapClear: guar != null ? round(guar - THRESHOLDS.guaranteeClear, 2) : null,
            guaranteeGapWatch: guar != null ? round(guar - THRESHOLDS.guaranteeWatch, 2) : null,
            finRatio: round(finRatio, 2),
            peakBalance: round(peakBalance, 2),
            peakDate,
            drawdown: round(drawdown, 2),
            watermark,
            balanceRatio: latestMargin?.balanceRatio ?? null,
            indexClose: latestIndex?.close ?? null,
            indexVolume: latestIndex?.volume ?? null,
            peakVolume: indexMetrics?.peakVolume ?? null,
            peakVolumeDate: indexMetrics?.peakVolumeDate ?? null,
            drainRatio: round(drain, 2),
            pe,
            pePercentile,
            pb,
            pbPercentile,
            dividendYield,
            erp: round(erp, 2),
            cn10y: cn10,
            cn10Change20: round(cn10Change20, 3),
            us10y: us10,
            us2y: us2,
            spread: us10 != null && cn10 != null ? round(us10 - cn10, 2) : null,
            bondDate: latestBond?.date ?? null,
            valuationDate: valuation?.date ?? null
          },
          dataNotes: [
            "\u4E24\u878D\u4F59\u989D\u3001\u62C5\u4FDD\u6BD4\u4F8B\u3001\u878D\u8D44\u4E70\u5165\u989D\u6765\u81EA\u4E1C\u65B9\u8D22\u5BCC\u6570\u636E\u4E2D\u5FC3\u4E24\u878D\u8D26\u6237\u7EDF\u8BA1\uFF08\u5168\u5E02\u573A\u62A5\u9001\u53E3\u5F84\uFF09\u3002",
            "\u6210\u4EA4\u989D\u7531\u300C\u878D\u8D44\u878D\u5238\u4EA4\u6613\u989D \xF7 \u4E24\u878D\u4EA4\u6613\u989D\u5360\u6BD4\u300D\u53CD\u63A8\uFF0C\u4E0E\u4EA4\u6613\u6240\u80A1\u7968\u6210\u4EA4\u989D\u53E3\u5F84\u7565\u6709\u5DEE\u5F02\u3002",
            "\u4E0A\u8BC1\u6210\u4EA4\u91CF\u6765\u81EA\u817E\u8BAF\u884C\u60C5\uFF1B\u6CAA\u6DF1300 PE/PB \u5206\u4F4D\u6765\u81EA\u86CB\u5377\uFF08PWA \u7AEF\u53D7\u8DE8\u57DF\u9650\u5236\u65F6\u53EF\u80FD\u4E0D\u53EF\u7528\uFF09\u3002",
            "\u4E24\u878D\u4E3A\u540C\u6B65/\u6EDE\u540E\u6307\u6807\uFF0C\u5E95\u90E8\u5E38\u89C1\u300C\u5148\u89C1\u6307\u6570\u5E95\u3001\u540E\u89C1\u4E24\u878D\u5E95\u300D\uFF1B\u9608\u503C\u57FA\u4E8E 2022-2026 \u6837\u672C\u6821\u51C6\uFF0C\u52FF\u673A\u68B0\u5957\u7528\u3002"
          ]
        };
      }
      function buildMarginTrend({ irows, mrows, marginByDate, ddSeries, asof, peakVolume }) {
        const last20 = irows.slice(-20);
        const rows = last20.map((ix) => {
          const m = marginByDate.get(ix.date);
          return {
            date: ix.date,
            shClose: ix.close,
            marginBalance: m?.marginBalance ?? null,
            guarantee: m?.guarantee ?? null,
            finRatio: m ? round(rowFinRatio(m), 2) : null,
            drawdown: m ? round(ddSeries.get(m.date)?.drawdown, 2) : null,
            drainRatio: peakVolume && ix.volume != null ? round(ix.volume / peakVolume * 100, 2) : null
          };
        });
        const defs = [
          { key: "guarantee", label: "\u5E73\u5747\u7EF4\u6301\u62C5\u4FDD\u6BD4\u4F8B", threshold: THRESHOLDS.guaranteeClear, dir: "down" },
          { key: "finRatio", label: "\u878D\u8D44\u4E70\u5165\u989D/\u5168A\u6210\u4EA4\u989D", threshold: THRESHOLDS.ratioBuyTurnoverClear, dir: "down" },
          { key: "drawdown", label: "\u4E24\u878D\u4F59\u989D\u81EA250\u65E5\u9AD8\u70B9\u56DE\u64A4", threshold: THRESHOLDS.balanceDrawdownClear, dir: "up" },
          { key: "drainRatio", label: "\u4E0A\u8BC1\u6210\u4EA4\u91CF/\u8FD13\u5E74\u5929\u91CF", threshold: THRESHOLDS.drainRatioClear, dir: "down" }
        ];
        const etas = [];
        const extrapolation = defs.map((def) => {
          const pts = rows.filter((r) => r[def.key] != null);
          const base = {
            key: def.key,
            label: def.label,
            threshold: def.threshold,
            dir: def.dir,
            last: pts.length ? pts[pts.length - 1][def.key] : null,
            slope5: null,
            slope20: null,
            etaDays: null,
            etaDate: null,
            status: "\u6570\u636E\u4E0D\u8DB3",
            reached: false
          };
          if (pts.length < 3) return base;
          const slopeOf = (subset) => {
            const steps = subset.length - 1;
            return steps ? (subset[subset.length - 1][def.key] - subset[0][def.key]) / steps : 0;
          };
          const slope5 = slopeOf(pts.slice(-6));
          const slope20 = slopeOf(pts);
          const last = pts[pts.length - 1][def.key];
          const reached = def.dir === "down" ? last <= def.threshold : last >= def.threshold;
          base.slope5 = round(slope5, 3);
          base.slope20 = round(slope20, 3);
          base.last = round(last, 2);
          if (reached) {
            base.reached = true;
            base.status = "\u5DF2\u89E6\u53D1";
            return base;
          }
          const gap = def.threshold - last;
          if (Math.abs(slope20) < 1e-9 || gap / slope20 <= 0) {
            base.status = def.dir === "down" ? "\u8D8B\u52BF\u5411\u4E0A" : "\u8D8B\u52BF\u5411\u4E0B";
            return base;
          }
          const nDays = gap / slope20;
          const calDays = Math.floor(nDays * 7 / 5) + 1;
          const target = addDays(asof, calDays);
          base.etaDays = Math.round(nDays);
          base.etaDate = target;
          base.status = nDays < 1 ? "\u4E0D\u8DB3 1 \u4E2A\u4EA4\u6613\u65E5" : `\u7EA6 ${Math.round(nDays)} \u4E2A\u4EA4\u6613\u65E5`;
          etas.push({ days: nDays, label: def.label, date: target });
          return base;
        });
        let conclusion = "\u5F53\u524D\u6240\u6709\u6307\u6807\u5747\u672A\u5F62\u6210\u5411\u51FA\u6E05\u7EBF\u7684\u6301\u7EED\u56DE\u843D\uFF0C\u65E0\u6CD5\u5916\u63A8\u89E6\u8FBE\u65F6\u95F4\u3002";
        let note = "";
        if (etas.length) {
          etas.sort((a, b) => a.days - b.days);
          const fast = etas[0];
          const slow = etas[etas.length - 1];
          const fmtDays = (d) => d < 1 ? "\u4E0D\u8DB3 1 \u4E2A\u4EA4\u6613\u65E5" : `\u7EA6 ${Math.round(d)} \u4E2A\u4EA4\u6613\u65E5`;
          if (etas.length === 1) {
            conclusion = `\u6309\u8FD1 20 \u65E5\u7684\u5E73\u5747\u56DE\u843D\u901F\u5EA6\uFF0C\u6700\u5FEB\u89E6\u8FBE\u300C${fast.label}\u300D${fmtDays(fast.days)}\uFF08${fast.date}\uFF09\u3002`;
            note = "\u4EC5\u4E00\u4E2A\u6307\u6807\u5F62\u6210\u6301\u7EED\u5355\u5411\u56DE\u843D\uFF0C\u5176\u4F59\u6307\u6807\u5904\u4E8E\u9707\u8361\u6216\u53CD\u5411\uFF1B\u4E0D\u8981\u628A\u5B83\u5F53\u6210\u300C\u4E94\u4FE1\u53F7\u5171\u632F\u65F6\u95F4\u300D\uFF0C\u53EA\u80FD\u5F53\u4F5C\u5355\u4E00\u7EF4\u5EA6\u8FDB\u5EA6\u6761\u3002";
          } else {
            conclusion = `\u6309\u8FD1 20 \u65E5\u7684\u5E73\u5747\u56DE\u843D\u901F\u5EA6\uFF0C\u6700\u5FEB\u89E6\u8FBE\u300C${fast.label}\u300D${fmtDays(fast.days)}\uFF08${fast.date}\uFF09\uFF1B\u6700\u6162\u300C${slow.label}\u300D${fmtDays(slow.days)}\uFF08${slow.date}\uFF09\u3002`;
          }
        }
        return {
          asof,
          rows,
          extrapolation,
          conclusion,
          note,
          caveat: "\u5916\u63A8\u662F\u628A\u5F53\u524D\u901F\u5EA6\u7EBF\u6027\u62C9\u957F\u7684\u60C5\u666F\u503C\uFF0C\u4E0D\u662F\u65E5\u671F\u9884\u6D4B\uFF1B\u51FA\u6E05\u8FC7\u7A0B\u5E76\u975E\u5300\u901F\uFF0C\u4E0B\u8DCC\u52A0\u901F\u65F6\u4E24\u878D\u56DE\u843D\u8FDC\u5FEB\u4E8E\u7EBF\u6027\u5916\u63A8\uFF0C\u6A2A\u76D8\u65F6\u53EF\u80FD\u957F\u671F\u505C\u6EDE\u3002\u5EFA\u8BAE\u6BCF 3-5 \u4E2A\u4EA4\u6613\u65E5\u91CD\u770B\u4E00\u6B21\uFF0C\u91CD\u70B9\u770B\u300C\u8FD15\u65E5\u300D\u662F\u5426\u6BD4\u300C\u8FD120\u65E5\u300D\u653E\u5927\u3002"
        };
      }
      function buildStrategyReport({ indexRows, marginReport, bond, valuation, anchorDate, catalysts }) {
        const irows = Array.isArray(indexRows) ? indexRows.slice().sort((a, b) => a.date < b.date ? -1 : 1) : [];
        const latest = irows[irows.length - 1] || null;
        const ma20 = computeMA(irows, 20);
        const requestedAnchor = isValidDate(anchorDate) ? anchorDate : DEFAULT_ANCHOR_DATE;
        let anchorIdx = -1;
        for (let i = irows.length - 1; i >= 0; i--) {
          if (irows[i].date <= requestedAnchor) {
            anchorIdx = i;
            break;
          }
        }
        const anchorRow = anchorIdx >= 0 ? irows[anchorIdx] : null;
        const anchorFound = !!anchorRow && irows.length - 1 - anchorIdx <= 750;
        const anchorActual = anchorRow?.date ?? null;
        const anchorClose = anchorRow?.close ?? null;
        let tradingDays = null;
        let calendarDays = null;
        let maxDrawdownPct = null;
        let minCloseSinceAnchor = null;
        let minCloseDate = null;
        let currentChangePct = null;
        if (anchorFound) {
          tradingDays = irows.length - 1 - anchorIdx;
          calendarDays = Math.round((Date.parse(`${latest.date}T00:00:00Z`) - Date.parse(`${anchorActual}T00:00:00Z`)) / 864e5);
          const since = irows.slice(anchorIdx);
          let minRow = since[0];
          for (const r of since) {
            if (r.close < minRow.close) minRow = r;
          }
          minCloseSinceAnchor = minRow.close;
          minCloseDate = minRow.date;
          maxDrawdownPct = anchorClose ? (anchorClose - minRow.close) / anchorClose * 100 : null;
          currentChangePct = anchorClose ? (latest.close - anchorClose) / anchorClose * 100 : null;
        }
        const latestMa20 = latest ? ma20[ma20.length - 1] : null;
        const prev5Ma20 = ma20.length >= 6 ? ma20[ma20.length - 6] : null;
        const ma20Slope5 = latestMa20 != null && prev5Ma20 != null ? latestMa20 - prev5Ma20 : null;
        const aboveMa20 = latest && latestMa20 != null ? latest.close > latestMa20 : null;
        const ma20Rising = ma20Slope5 != null ? ma20Slope5 > 0 : null;
        const techStable = aboveMa20 != null && ma20Rising != null ? aboveMa20 && ma20Rising : null;
        const pePercentile = valuation?.pePercentile ?? null;
        const pbPercentile = valuation?.pbPercentile ?? null;
        const peLow = pePercentile != null ? pePercentile <= 0.3 : null;
        const pbLow = pbPercentile != null ? pbPercentile <= 0.2 : null;
        const valuationLow = peLow == null && pbLow == null ? null : !!(peLow || pbLow);
        const latestBond = bond?.latest || null;
        const cn10 = latestBond?.cn10 ?? null;
        const cn10Change20 = bond?.cn10Change20 ?? null;
        const us10 = latestBond?.us10 ?? null;
        const us2 = latestBond?.us2 ?? null;
        const liquidityEasing = cn10Change20 != null ? cn10Change20 < 0 : null;
        const cat = catalysts && typeof catalysts === "object" ? catalysts : {};
        const rrrCut = !!cat.rrrCut;
        const rateCut = !!cat.rateCut;
        const policyEasing = rrrCut || rateCut;
        const marginClear = marginReport ? marginReport.mainHit || marginReport.zone === "\u51FA\u6E05\u533A" : null;
        const marginZone = marginReport?.zone ?? null;
        const drainRatio = marginReport?.metrics?.drainRatio ?? null;
        const marginGuarantee = marginReport?.metrics?.guarantee ?? null;
        const marginFinRatio = marginReport?.metrics?.finRatio ?? null;
        const timeProgress = anchorFound ? clamp(tradingDays / STRATEGY_STATS.avgTradingDays * 100, 0, 100) : null;
        const spaceProgress = anchorFound && maxDrawdownPct != null ? clamp(maxDrawdownPct / STRATEGY_STATS.typicalDeclinePct * 100, 0, 100) : null;
        const marginProgress = marginZone === "\u51FA\u6E05\u533A" ? 100 : marginZone === "\u9884\u8B66\u533A" ? 65 : marginZone === "\u4E2D\u95F4\u533A" ? 35 : marginZone === "\u8FC7\u70ED\u533A" ? 0 : 0;
        const breakScore = anchorFound && timeProgress != null && spaceProgress != null ? Math.round(0.4 * timeProgress + 0.4 * spaceProgress + 0.2 * marginProgress) : null;
        const breakConditions = [
          {
            key: "time",
            name: "\u65F6\u95F4\u7A97\u53E3",
            met: tradingDays != null ? tradingDays >= STRATEGY_STATS.avgTradingDays : null,
            value: tradingDays != null ? `${tradingDays} \u4E2A\u4EA4\u6613\u65E5` : "\u2014",
            target: `${STRATEGY_STATS.avgTradingDays} \u4E2A\u4EA4\u6613\u65E5`,
            note: anchorFound ? `\u653F\u7B56\u5E95\uFF08${anchorActual}\uFF09\u540E ${tradingDays} \u4E2A\u4EA4\u6613\u65E5\uFF1B\u5386\u53F2 4 \u6B21\u5E73\u5747 58 \u65E5` : "\u653F\u7B56\u5E95\u65E5\u671F\u65E9\u4E8E\u884C\u60C5\u6570\u636E\u8303\u56F4"
          },
          {
            key: "space",
            name: "\u7A7A\u95F4\u56DE\u64A4",
            met: maxDrawdownPct != null ? maxDrawdownPct >= STRATEGY_STATS.typicalDeclinePct : null,
            value: maxDrawdownPct != null ? `${maxDrawdownPct.toFixed(2)}%` : "\u2014",
            target: `\u2265 ${STRATEGY_STATS.typicalDeclinePct.toFixed(0)}%`,
            note: anchorFound ? `\u81EA\u653F\u7B56\u5E95\u6536\u76D8 ${anchorClose.toFixed(2)} \u81F3\u533A\u95F4\u6700\u4F4E ${minCloseSinceAnchor.toFixed(2)}\uFF08${minCloseDate}\uFF09\uFF1B\u5386\u53F2\u518D\u8DCC\u5747\u503C 4.4%\uFF087.6%/0.3%/5.3%\uFF09` : "\u2014"
          },
          {
            key: "margin",
            name: "\u4E24\u878D\u51FA\u6E05",
            met: marginClear,
            value: marginZone || "\u2014",
            target: "\u51FA\u6E05\u533A / \u4E3B\u89E6\u53D1",
            note: marginReport ? `\u4E3B\u89E6\u53D1${marginReport.mainHit ? "\u5DF2\u6EE1\u8DB3" : "\u672A\u6EE1\u8DB3"}\uFF1B\u62C5\u4FDD\u6BD4\u4F8B ${marginGuarantee != null ? marginGuarantee.toFixed(1) + "%" : "N/A"}\uFF0C\u878D\u8D44\u5360\u6BD4 ${marginFinRatio != null ? marginFinRatio.toFixed(2) + "%" : "N/A"}` : "\u2014"
          },
          {
            key: "drain",
            name: "\u91CF\u80FD\u5730\u91CF",
            met: drainRatio != null ? drainRatio <= THRESHOLDS.drainRatioClear : null,
            value: drainRatio != null ? `${drainRatio.toFixed(1)}%` : "\u2014",
            target: `\u2264 ${THRESHOLDS.drainRatioClear}% \u5929\u91CF`,
            note: "\u4E0A\u8BC1\u6210\u4EA4\u91CF / \u8FD1 3 \u5E74\u5929\u91CF\uFF1B\u5730\u91CF\u7EBF 25%"
          },
          {
            key: "valuation",
            name: "\u4F30\u503C\u4F4E\u4F4D",
            met: valuationLow,
            value: pbPercentile != null ? `PB \u5206\u4F4D ${(pbPercentile * 100).toFixed(1)}%` : pePercentile != null ? `PE \u5206\u4F4D ${(pePercentile * 100).toFixed(1)}%` : "\u2014",
            target: "PB \u226420% \u6216 PE \u226430%",
            note: `\u6CAA\u6DF1300 PE \u5206\u4F4D ${pePercentile != null ? (pePercentile * 100).toFixed(1) + "%" : "\u2014"} / PB \u5206\u4F4D ${pbPercentile != null ? (pbPercentile * 100).toFixed(1) + "%" : "\u2014"}\uFF1B\u89C6\u9891\u53E3\u5F84\u5168 A PB \u7EA6 13% \u5206\u4F4D`
          }
        ];
        const standConditions = [
          {
            key: "policy",
            name: "\u964D\u51C6/\u964D\u606F\u843D\u5730",
            met: policyEasing,
            value: policyEasing ? [rrrCut ? "\u5DF2\u964D\u51C6" : null, rateCut ? "\u5DF2\u964D\u606F" : null].filter(Boolean).join(" + ") : "\u672A\u6807\u8BB0",
            target: "\u81F3\u5C11\u4E00\u9879\u843D\u5730",
            note: "\u624B\u52A8\u52FE\u9009\u653F\u7B56\u50AC\u5316\uFF1B\u89C6\u9891\u9884\u8BA1 1 \u6708\u8D77\u8FDE\u7EED\u964D\u51C6\u3001\u964D\u606F\u7A7A\u95F4\u7EA6 10bp"
          },
          {
            key: "liquidity",
            name: "\u957F\u7AEF\u5229\u7387\u4E0B\u884C",
            met: liquidityEasing,
            value: cn10 != null ? `${cn10.toFixed(2)}%` : "\u2014",
            target: "10Y \u56FD\u503A 20 \u65E5\u53D8\u5316 < 0",
            note: cn10Change20 != null ? `10\u5E74\u671F\u56FD\u503A\u8FD1 20 \u65E5\u53D8\u5316 ${cn10Change20 >= 0 ? "+" : ""}${(cn10Change20 * 100).toFixed(1)}bp` : "\u56FD\u503A\u6570\u636E\u7F3A\u5931"
          },
          {
            key: "tech",
            name: "\u6280\u672F\u4F01\u7A33",
            met: techStable,
            value: latestMa20 != null ? `\u4E0A\u8BC1 ${latest.close.toFixed(0)} / MA20 ${latestMa20.toFixed(0)}` : "\u2014",
            target: "\u6536\u76D8 > MA20 \u4E14 MA20 \u4E0A\u884C",
            note: ma20Slope5 != null ? `MA20 \u8FD1 5 \u65E5\u53D8\u5316 ${ma20Slope5 >= 0 ? "+" : ""}${ma20Slope5.toFixed(1)} \u70B9` : "\u2014"
          },
          {
            key: "valuation",
            name: "\u4F30\u503C\u4F4E\u4F4D",
            met: valuationLow,
            value: pbPercentile != null ? `PB \u5206\u4F4D ${(pbPercentile * 100).toFixed(1)}%` : pePercentile != null ? `PE \u5206\u4F4D ${(pePercentile * 100).toFixed(1)}%` : "\u2014",
            target: "PB \u226420% \u6216 PE \u226430%",
            note: "\u4F4E\u4F30\u503C\u63D0\u4F9B\u5B89\u5168\u8FB9\u9645\uFF0C\u4F46\u4E0D\u5355\u72EC\u6784\u6210\u4E0A\u6DA8\u50AC\u5316"
          },
          {
            key: "margin",
            name: "\u6760\u6746\u51FA\u6E05",
            met: marginClear,
            value: marginZone || "\u2014",
            target: "\u51FA\u6E05\u533A / \u4E3B\u89E6\u53D1",
            note: marginReport ? `\u4E94\u4FE1\u53F7\u5171\u632F ${marginReport.triggeredCount}/${marginReport.knownCount}` : "\u2014"
          }
        ];
        const standMet = standConditions.filter((c) => c.met === true).length;
        const standKnown = standConditions.filter((c) => c.met !== null).length;
        const standScore = standKnown ? Math.round(standMet / standKnown * 100) : null;
        let phase = "\u6570\u636E\u4E0D\u8DB3";
        let phaseTone = "wait";
        let summary = "\u884C\u60C5\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u91CF\u5316\u653F\u7B56\u5E95\u540E\u7684\u65F6\u95F4\u4E0E\u7A7A\u95F4\u3002";
        if (anchorFound) {
          if (standScore != null && standScore >= 60 && timeProgress != null && timeProgress >= 70) {
            phase = standScore >= 80 ? "\u7ACB \xB7 \u4F01\u7A33\u786E\u8BA4" : "\u7ACB \xB7 \u4FEE\u590D\u521D\u671F";
            phaseTone = "stand";
            summary = "\u51FA\u73B0\u300C\u7ACB\u300D\u7684\u4F01\u7A33\u4FE1\u53F7\uFF1A\u6D41\u52A8\u6027\u3001\u4F30\u503C\u4E0E\u6280\u672F\u9762\u5171\u632F\uFF0C\u4F46\u66F4\u53EF\u80FD\u662F\u7ED3\u6784\u6027\u4FEE\u590D\uFF0C\u4E0D\u8D4C\u5927\u6C34\u6F2B\u704C\u5F0F\u725B\u5E02\u3002";
          } else if (timeProgress != null && timeProgress >= 70 || spaceProgress != null && spaceProgress >= 60 || marginClear && timeProgress != null && timeProgress >= 50) {
            phase = timeProgress != null && timeProgress >= 100 && spaceProgress != null && spaceProgress >= 60 ? "\u7834\u540E\u5F85\u7ACB" : "\u7834 \xB7 \u63A2\u5E95\u7A97\u53E3";
            phaseTone = "break";
            summary = "\u8FDB\u5165\u300C\u7834\u300D\u7684\u63A2\u5E95\u7A97\u53E3\uFF1A\u4E0D\u6050\u614C\u5272\u8089\uFF0C\u53EF\u5206\u6279\u5B9A\u6295\u7EA2\u5229/\u5BBD\u57FA\uFF0C\u7559\u8DB3\u73B0\u91D1\uFF0C\u7B49\u300C\u7ACB\u300D\u7684\u50AC\u5316\u786E\u8BA4\u3002";
          } else {
            phase = "\u653F\u7B56\u5E95\u5DF2\u73B0 \xB7 \u7B49\u5F85\u7834";
            phaseTone = "wait";
            summary = marginClear ? "\u653F\u7B56\u5E95\u5DF2\u73B0\u3001\u4E24\u878D\u5DF2\u8FDB\u5165\u51FA\u6E05\u533A\uFF0C\u4F46\u653F\u7B56\u5E95\u540E\u65F6\u95F4\u4E0E\u7A7A\u95F4\u5C1A\u672A\u8D70\u5B8C\uFF1B\u7559\u73B0\u91D1\u3001\u522B\u8FFD\u9AD8\uFF0C\u7B49\u6625\u8282\u540E\u63A2\u5E95\u7A97\u53E3\u3002" : "\u653F\u7B56\u5E95\u5DF2\u73B0\uFF0C\u4F46\u65F6\u95F4\u4E0E\u7A7A\u95F4\u5C1A\u672A\u8D70\u5B8C\uFF1B\u5148\u6D3B\u4E0B\u6765\u3001\u7559\u73B0\u91D1\uFF0C\u522B\u5728\u6050\u614C\u91CC\u4EA4\u51FA\u7B79\u7801\u3002";
          }
        }
        const recent = [];
        const start = Math.max(0, irows.length - 120);
        for (let i = start; i < irows.length; i++) {
          recent.push({
            date: irows[i].date,
            close: round(irows[i].close, 2),
            ma20: round(ma20[i], 2),
            volume: irows[i].volume
          });
        }
        return {
          asof: latest?.date ?? null,
          anchor: {
            requested: requestedAnchor,
            date: anchorActual,
            close: anchorClose != null ? round(anchorClose, 2) : null,
            found: anchorFound
          },
          catalysts: { rrrCut, rateCut },
          phase,
          phaseTone,
          summary,
          breakScore,
          standScore,
          progress: {
            timeProgress: round(timeProgress, 1),
            spaceProgress: round(spaceProgress, 1),
            marginProgress
          },
          time: {
            tradingDays,
            calendarDays,
            avgTradingDays: STRATEGY_STATS.avgTradingDays
          },
          space: {
            anchorClose: anchorClose != null ? round(anchorClose, 2) : null,
            latestClose: latest?.close != null ? round(latest.close, 2) : null,
            latestDate: latest?.date ?? null,
            currentChangePct: round(currentChangePct, 2),
            maxDrawdownPct: round(maxDrawdownPct, 2),
            minCloseSinceAnchor: minCloseSinceAnchor != null ? round(minCloseSinceAnchor, 2) : null,
            minCloseDate
          },
          breakConditions,
          standConditions,
          standMet,
          standKnown,
          technical: {
            ma20: round(latestMa20, 2),
            ma20Slope5: round(ma20Slope5, 2),
            aboveMa20,
            ma20Rising,
            techStable
          },
          valuation: {
            pe: valuation?.pe ?? null,
            pePercentile,
            pb: valuation?.pb ?? null,
            pbPercentile,
            dividendYield: valuation?.dividendYield ?? null,
            erp: marginReport?.metrics?.erp ?? null,
            valuationLow
          },
          external: {
            cn10y: cn10,
            cn10Change20: round(cn10Change20, 3),
            us10y: us10,
            us2y: us2,
            spread: us10 != null && cn10 != null ? round(us10 - cn10, 2) : null,
            bondDate: latestBond?.date ?? null,
            liquidityEasing
          },
          stats: STRATEGY_STATS,
          recent,
          advice: [
            "\u5148\u5728\u8FD9\u4E2A\u5E02\u573A\u4E0A\u6D3B\u7740\uFF0C\u800C\u4E14\u624B\u91CC\u6709\u73B0\u91D1\u3002",
            "\u6D3B\u5230\u62D0\u70B9\u3001\u624B\u91CC\u6709\u7B79\u7801\uFF0C\u522B\u6050\u614C\u6027\u5730\u4EA4\u51FA\u7B79\u7801\u3002",
            "\u300C\u7ACB\u300D\u4E0D\u53EA\u662F\u6307\u6570\u7ACB\u8D77\u6765\uFF0C\u800C\u662F\u6700\u75DB\u82E6\u7684\u65F6\u5019\u4F60\u8FD8\u5728\u5E02\u573A\u91CC\u3001\u8FD8\u7ACB\u5F97\u4F4F\u3002",
            "\u6D41\u52A8\u6027\u9A71\u52A8\u7684\u4FEE\u590D\u66F4\u53EF\u80FD\u662F\u7ED3\u6784\u6027\u7684\uFF0C\u4E0D\u8D4C\u300C\u8DCC\u591A\u4E86\u5C31\u53CD\u8F6C\u5927\u725B\u5E02\u300D\u3002"
          ]
        };
      }
      var rawCache = { ts: 0, data: null };
      var lastGoodRaw = { data: null };
      async function fetchRaw({ force = false, onProgress } = {}) {
        if (!force && rawCache.data && Date.now() - rawCache.ts < 5 * 60 * 1e3) {
          return rawCache.data;
        }
        const progress = (msg) => {
          try {
            if (typeof onProgress === "function") onProgress(msg);
          } catch {
          }
        };
        progress("\u6B63\u5728\u83B7\u53D6\u4E24\u878D\u4E0E\u4E0A\u8BC1\u6307\u6570\u6570\u636E\u2026");
        const [marginRes, indexRes, bondRes, valuationRes] = await Promise.allSettled([
          fetchMarginHistory(),
          fetchIndexHistory(),
          fetchBondYield(),
          fetchValuation()
        ]);
        const warnings = [];
        const prev = lastGoodRaw.data || rawCache.data || null;
        let marginRows = marginRes.status === "fulfilled" ? marginRes.value : [];
        let indexRows = indexRes.status === "fulfilled" ? indexRes.value : [];
        if (!marginRows.length && prev?.marginRows?.length) {
          marginRows = prev.marginRows;
          warnings.push("\u4E24\u878D\u5B9E\u65F6\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF0C\u5DF2\u4F7F\u7528\u4E0A\u6B21\u7F13\u5B58\u6570\u636E");
        } else if (marginRes.status === "rejected") {
          warnings.push(`\u4E24\u878D\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF1A${marginRes.reason?.message || marginRes.reason}`);
        }
        if (!indexRows.length && prev?.indexRows?.length) {
          indexRows = prev.indexRows;
          warnings.push("\u4E0A\u8BC1\u6307\u6570\u5B9E\u65F6\u83B7\u53D6\u5931\u8D25\uFF0C\u5DF2\u4F7F\u7528\u4E0A\u6B21\u7F13\u5B58\u6570\u636E");
        } else if (indexRes.status === "rejected") {
          warnings.push(`\u4E0A\u8BC1\u6307\u6570\u83B7\u53D6\u5931\u8D25\uFF1A${indexRes.reason?.message || indexRes.reason}`);
        }
        if (!marginRows.length && !indexRows.length) {
          if (prev?.marginRows?.length || prev?.indexRows?.length) {
            return { ...prev, warnings: ["\u5B9E\u65F6\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF0C\u5F53\u524D\u663E\u793A\u4E0A\u6B21\u7F13\u5B58\u6570\u636E"], fromCache: true };
          }
          throw new Error(warnings.join("\uFF1B") || "\u5E95\u90E8\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC");
        }
        let bond = null;
        if (bondRes.status === "fulfilled" && bondRes.value.length) {
          const rows = bondRes.value;
          const latest = rows[rows.length - 1];
          const prior = rows.length > 20 ? rows[rows.length - 21] : rows[0];
          const cn10Change20 = latest.cn10 != null && prior.cn10 != null ? latest.cn10 - prior.cn10 : null;
          bond = { rows, latest, cn10Change20 };
        } else if (prev?.bond) {
          bond = prev.bond;
          warnings.push("\u56FD\u503A\u6536\u76CA\u7387\u83B7\u53D6\u5931\u8D25\uFF0C\u5DF2\u4F7F\u7528\u4E0A\u6B21\u7F13\u5B58\u6570\u636E");
        } else if (bondRes.status === "rejected") {
          warnings.push(`\u56FD\u503A\u6536\u76CA\u7387\u83B7\u53D6\u5931\u8D25\uFF1A${bondRes.reason?.message || bondRes.reason}`);
        }
        let valuation = null;
        if (valuationRes.status === "fulfilled") {
          valuation = valuationRes.value;
        } else if (prev?.valuation) {
          valuation = prev.valuation;
          warnings.push("\u6CAA\u6DF1300\u4F30\u503C\u5206\u4F4D\u83B7\u53D6\u5931\u8D25\uFF0C\u5DF2\u4F7F\u7528\u4E0A\u6B21\u7F13\u5B58\u6570\u636E");
        } else {
          warnings.push("\u6CAA\u6DF1300\u4F30\u503C\u5206\u4F4D\u6682\u4E0D\u53EF\u7528\uFF08\u4E0D\u5F71\u54CD\u4E24\u878D\u56DB\u4FE1\u53F7\uFF09\uFF0C\u4FE1\u53F7 5 \u4E0E\u4F30\u503C\u6761\u4EF6\u6807\u8BB0\u4E3A N/A");
        }
        const data = { marginRows, indexRows, bond, valuation, warnings, fetchedAt: (/* @__PURE__ */ new Date()).toISOString(), fromCache: false };
        rawCache.ts = Date.now();
        rawCache.data = data;
        if (marginRows.length && indexRows.length) lastGoodRaw.data = data;
        return data;
      }
      async function loadBottomData2({ anchorDate, catalysts, force = false, onProgress } = {}) {
        const raw = await fetchRaw({ force, onProgress });
        const marginReport = buildMarginReport({
          marginRows: raw.marginRows,
          indexRows: raw.indexRows,
          valuation: raw.valuation,
          bond: raw.bond
        });
        const strategy = buildStrategyReport({
          indexRows: raw.indexRows,
          marginReport,
          bond: raw.bond,
          valuation: raw.valuation,
          anchorDate,
          catalysts
        });
        return {
          asof: marginReport.asof || strategy.asof,
          fetchedAt: raw.fetchedAt,
          sources: {
            margin: raw.marginRows.length > 0,
            index: raw.indexRows.length > 0,
            bond: !!raw.bond,
            valuation: !!raw.valuation
          },
          warnings: raw.warnings,
          fromCache: !!raw.fromCache,
          strategy,
          margin: marginReport
        };
      }
      module.exports = {
        THRESHOLDS,
        STRATEGY_STATS,
        HISTORIC_LOWS,
        DEFAULT_ANCHOR_DATE,
        buildMarginReport,
        buildStrategyReport,
        buildMarginTrend,
        loadBottomData: loadBottomData2,
        fetchMarginHistory,
        fetchIndexHistory,
        fetchBondYield,
        fetchValuation,
        rowTurnover,
        rowFinRatio,
        computeMA
      };
    }
  });

  // src/backend/scanner.js
  var require_scanner = __commonJS({
    "src/backend/scanner.js"(exports, module) {
      "use strict";
      var { macd, ema, forceIndex, rsi, atr } = require_indicators();
      var SINA_LIST = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData";
      var TENCENT_KLINE = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get";
      var NODES = [
        { assetType: "stock", node: "hs_a", maxPages: 70, limit: 220, minAmount: 2e7 },
        { assetType: "etf", node: "etf_hq_fund", maxPages: 25, limit: 90, minAmount: 5e6 },
        { assetType: "bond", node: "hskzz_z", maxPages: 12, limit: 60, minAmount: 1e6 }
      ];
      var DEFAULT_LIMITS = Object.freeze({ stock: 220, etf: 90, bond: 60 });
      var MAX_RESULTS = 80;
      var round = (v, digits = 2) => {
        if (v == null || !Number.isFinite(Number(v))) return null;
        const p = 10 ** digits;
        return Math.round(Number(v) * p) / p;
      };
      var num = (v) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };
      function classifyAssetType(code, fallback = "stock") {
        const c = String(code || "");
        if (/^(11[0138]|132|123|127|128)/.test(c)) return "bond";
        if (/^(5\d{5}|1[5-8]\d{4})/.test(c)) return "etf";
        return fallback === "stock" || !fallback ? "stock" : fallback;
      }
      function normalizeSymbol(raw, fallbackType) {
        const symbol = String(raw || "").toLowerCase().trim();
        if (!/^(sh|sz|bj)\d{6}$/.test(symbol)) return null;
        const code = symbol.slice(2);
        const assetType = classifyAssetType(code, fallbackType);
        return {
          symbol,
          code,
          name: "",
          assetType,
          market: symbol.startsWith("sh") ? "\u6CAA" : symbol.startsWith("sz") ? "\u6DF1" : "\u5317"
        };
      }
      function parseSinaList(rows, fallbackType) {
        const out = [];
        for (const r of Array.isArray(rows) ? rows : []) {
          if (!r || !r.symbol) continue;
          const base = normalizeSymbol(r.symbol, fallbackType);
          if (!base) continue;
          const price = num(r.trade);
          const prevClose = num(r.settlement);
          if (price == null || price <= 0 || prevClose == null || prevClose <= 0) continue;
          const open = num(r.open);
          const high = num(r.high);
          const low = num(r.low);
          if (open == null || high == null || low == null || high < low || high <= 0) continue;
          const amount = num(r.amount) || 0;
          const volume = num(r.volume) || 0;
          if (volume <= 0 || amount <= 0) continue;
          const changePct = num(r.changepercent);
          out.push({
            ...base,
            name: String(r.name || base.code).trim(),
            price,
            prevClose,
            open,
            high,
            low,
            volume,
            amount,
            turnover: num(r.turnoverratio),
            changePct: changePct != null ? changePct : (price - prevClose) / prevClose * 100,
            pe: num(r.per),
            pb: num(r.pb)
          });
        }
        return out;
      }
      async function fetchSinaPage(node, page, fetchText) {
        const url = `${SINA_LIST}?page=${page}&num=100&sort=symbol&asc=1&node=${node}`;
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const text = await fetchText(url, { timeout: 12e3, referer: "https://finance.sina.com.cn/" });
            const json = JSON.parse(text);
            return Array.isArray(json) ? json : [];
          } catch (e) {
            lastErr = e;
            if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
          }
        }
        throw lastErr;
      }
      async function loadUniverseNode(spec, fetchText, onProgress, warnings) {
        const items = [];
        let page = 1;
        const batchSize = 6;
        while (page <= spec.maxPages) {
          const pages = [];
          for (let i = 0; i < batchSize && page + i <= spec.maxPages; i++) pages.push(page + i);
          const settled = await Promise.all(
            pages.map(async (p) => {
              try {
                return await fetchSinaPage(spec.node, p, fetchText);
              } catch (e) {
                if (p === 1) warnings.push(`${spec.assetType} \u5217\u8868\u7B2C 1 \u9875\u83B7\u53D6\u5931\u8D25\uFF1A${e.message || e}`);
                return null;
              }
            })
          );
          let ended = false;
          for (let i = 0; i < settled.length; i++) {
            const rows = settled[i];
            if (rows == null) {
              ended = true;
              break;
            }
            if (!rows.length) {
              ended = true;
              break;
            }
            items.push(...parseSinaList(rows, spec.assetType));
            if (rows.length < 100) {
              ended = true;
              break;
            }
          }
          if (onProgress) {
            onProgress({ phase: "universe", assetType: spec.assetType, loaded: items.length, page: pages[pages.length - 1] });
          }
          if (ended) break;
          page += pages.length;
        }
        return items;
      }
      function prefilterItem(item) {
        if (!item || !(item.price > 0) || !(item.prevClose > 0)) return null;
        const range = item.high - item.low;
        if (!(range >= 0)) return null;
        const closePos = range > 0 ? (item.price - item.low) / range : 0.5;
        const lowerShadow = range > 0 ? (Math.min(item.open, item.price) - item.low) / range : 0;
        const upperShadow = range > 0 ? (item.high - Math.max(item.open, item.price)) / range : 0;
        const amplitude = range / item.prevClose * 100;
        const chg = item.changePct || 0;
        let bull = 0;
        let bear = 0;
        if (amplitude >= 2) {
          const a = Math.min(amplitude, 8) * 2;
          bull += a;
          bear += a;
        }
        if (lowerShadow >= 0.35 || item.low < item.prevClose * 0.99 && item.price >= item.prevClose * 0.995) bull += 20;
        if (upperShadow >= 0.35 || item.high > item.prevClose * 1.01 && item.price <= item.prevClose * 1.005) bear += 20;
        if (chg <= -1.5 && closePos >= 0.45) bull += 10;
        if (chg >= 1.5 && closePos <= 0.55) bear += 10;
        if (item.turnover != null && item.turnover >= 1) {
          const t = Math.min(item.turnover, 10);
          bull += t;
          bear += t;
        }
        if (item.amount >= 1e8) {
          bull += 5;
          bear += 5;
        }
        const score = Math.max(bull, bear) + (bull + bear) * 0.15;
        return {
          bullScore: round(bull, 2),
          bearScore: round(bear, 2),
          score: round(score, 2),
          direction: bull >= bear ? "bullish" : "bearish",
          closePos: round(closePos, 3),
          lowerShadow: round(lowerShadow, 3),
          upperShadow: round(upperShadow, 3),
          amplitude: round(amplitude, 2)
        };
      }
      function selectCandidates(items, spec, limit, warnings) {
        const scored = [];
        for (const item of items) {
          if (item.amount < spec.minAmount) continue;
          const p = prefilterItem(item);
          if (!p) continue;
          scored.push({ item, ...p });
        }
        if (!scored.length) return [];
        scored.sort((a, b) => b.score - a.score);
        const minScore = 12;
        const pool = scored.filter((x) => x.score >= minScore);
        const bull = pool.filter((x) => x.direction === "bullish");
        const bear = pool.filter((x) => x.direction === "bearish");
        const half = Math.ceil(limit / 2);
        const picked = [];
        const seen = /* @__PURE__ */ new Set();
        const take = (list, n) => {
          for (const x of list) {
            if (picked.length >= limit) break;
            if (seen.has(x.item.symbol)) continue;
            seen.add(x.item.symbol);
            picked.push(x.item);
            n--;
            if (n <= 0) break;
          }
        };
        take(bull, half);
        take(bear, limit - picked.length);
        if (picked.length < limit) take(pool, limit - picked.length);
        if (!picked.length && warnings) warnings.push(`${spec.assetType} \u5FEB\u7167\u521D\u7B5B\u672A\u627E\u5230\u5019\u9009`);
        return picked;
      }
      async function fetchTencentDaily(symbol, fetchText, count = 120) {
        const urls = [
          `${TENCENT_KLINE}?param=${symbol},day,,,${count},qfq`,
          `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${symbol},day,,,${count}`
        ];
        let lastErr = null;
        for (const url of urls) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const text = await fetchText(url, { timeout: 12e3, referer: "https://gu.qq.com/" });
              const json = JSON.parse(text);
              const node = json?.data?.[symbol];
              const rows = node?.qfqday || node?.day || node?.kline || [];
              const bars = [];
              for (const row of rows) {
                if (!Array.isArray(row) || row.length < 6) continue;
                const t = String(row[0]);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) continue;
                const o = Number(row[1]);
                const c = Number(row[2]);
                const h = Number(row[3]);
                const l = Number(row[4]);
                const v = Number(row[5]);
                if (![o, c, h, l].every((x) => Number.isFinite(x) && x > 0) || h < l) continue;
                bars.push({ t, o, c, h, l, v: Number.isFinite(v) ? v : 0 });
              }
              bars.sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
              if (bars.length) return bars;
              throw new Error("K \u7EBF\u4E3A\u7A7A");
            } catch (e) {
              lastErr = e;
              await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
            }
          }
        }
        throw lastErr || new Error("K \u7EBF\u83B7\u53D6\u5931\u8D25");
      }
      function findExtremeIndex(bars, start, end, field, mode) {
        let idx = -1;
        let val = mode === "min" ? Infinity : -Infinity;
        for (let i = Math.max(0, start); i <= Math.min(bars.length - 1, end); i++) {
          const v = bars[i][field];
          if (!Number.isFinite(v)) continue;
          if (mode === "min" && v < val || mode === "max" && v > val) {
            val = v;
            idx = i;
          }
        }
        return { idx, val: idx >= 0 ? val : null };
      }
      function divergenceAt(bars, ind, recentStart, recentEnd, prevStart, prevEnd) {
        const recentLow = findExtremeIndex(bars, recentStart, recentEnd, "l", "min");
        const prevLow = findExtremeIndex(bars, prevStart, prevEnd, "l", "min");
        const recentHigh = findExtremeIndex(bars, recentStart, recentEnd, "h", "max");
        const prevHigh = findExtremeIndex(bars, prevStart, prevEnd, "h", "max");
        let bull = false;
        let bear = false;
        const bullNames = [];
        const bearNames = [];
        if (recentLow.idx >= 0 && prevLow.idx >= 0 && recentLow.val < prevLow.val * 0.999) {
          const checks = [
            ["RSI", ind.rsi, 1.5],
            ["MACD\u67F1", ind.macd.hist, 0],
            ["MACD-DIF", ind.macd.dif, 0],
            ["\u5F3A\u529B\u6307\u6570", ind.force, 0]
          ];
          for (const [name, arr, margin] of checks) {
            const a = arr?.[recentLow.idx];
            const b = arr?.[prevLow.idx];
            if (Number.isFinite(a) && Number.isFinite(b) && a > b + margin) bullNames.push(name);
          }
          bull = bullNames.length > 0;
        }
        if (recentHigh.idx >= 0 && prevHigh.idx >= 0 && recentHigh.val > prevHigh.val * 1.001) {
          const checks = [
            ["RSI", ind.rsi, 1.5],
            ["MACD\u67F1", ind.macd.hist, 0],
            ["MACD-DIF", ind.macd.dif, 0],
            ["\u5F3A\u529B\u6307\u6570", ind.force, 0]
          ];
          for (const [name, arr, margin] of checks) {
            const a = arr?.[recentHigh.idx];
            const b = arr?.[prevHigh.idx];
            if (Number.isFinite(a) && Number.isFinite(b) && a < b - margin) bearNames.push(name);
          }
          bear = bearNames.length > 0;
        }
        return {
          bull,
          bear,
          bullNames,
          bearNames,
          recentLow: recentLow.val,
          prevLow: prevLow.val,
          recentHigh: recentHigh.val,
          prevHigh: prevHigh.val
        };
      }
      function analyzeBars(item, bars) {
        if (!Array.isArray(bars) || bars.length < 36) return null;
        const n = bars.length;
        const last = bars[n - 1];
        const prev = bars[n - 2];
        const closes = bars.map((b) => b.c);
        const ind = {
          rsi: rsi(closes, 14),
          macd: macd(closes, 12, 26, 9),
          force: forceIndex(bars, 2),
          ema13: ema(closes, 13),
          atr: atr(bars, 14)
        };
        const priorWindow = bars.slice(-21, -1);
        if (priorWindow.length < 10) return null;
        const priorHigh = Math.max(...priorWindow.map((b) => b.h));
        const priorLow = Math.min(...priorWindow.map((b) => b.l));
        const range = last.h - last.l;
        const closePos = range > 0 ? (last.c - last.l) / range : 0.5;
        const lowerShadow = range > 0 ? (Math.min(last.o, last.c) - last.l) / range : 0;
        const upperShadow = range > 0 ? (last.h - Math.max(last.o, last.c)) / range : 0;
        const prevVols = bars.slice(-6, -1).map((b) => b.v).filter((v) => v > 0);
        const avgVol = prevVols.length ? prevVols.reduce((a, b) => a + b, 0) / prevVols.length : 0;
        const volRatio = avgVol > 0 ? last.v / avgVol : 0;
        const falseBreakdown = last.l < priorLow * 0.998 && last.c > priorLow && closePos >= 0.5;
        const falseBreakout = last.h > priorHigh * 1.002 && last.c < priorHigh && closePos <= 0.5;
        const div = divergenceAt(bars, ind, n - 5, n - 1, n - 30, n - 6);
        const bullTags = [];
        const bearTags = [];
        const reasons = [];
        let bullScore = 0;
        let bearScore = 0;
        if (div.bull) {
          bullScore += 25;
          bullTags.push("\u5E95\u80CC\u79BB");
          reasons.push(`\u4EF7\u683C\u521B\u65B0\u4F4E\u4F46 ${div.bullNames.join("/")} \u672A\u521B\u65B0\u4F4E\uFF08\u5E95\u80CC\u79BB\uFF09`);
        }
        if (div.bear) {
          bearScore += 25;
          bearTags.push("\u9876\u80CC\u79BB");
          reasons.push(`\u4EF7\u683C\u521B\u65B0\u9AD8\u4F46 ${div.bearNames.join("/")} \u672A\u521B\u65B0\u9AD8\uFF08\u9876\u80CC\u79BB\uFF09`);
        }
        if (falseBreakdown) {
          bullScore += 30;
          bullTags.push("\u5047\u8DCC\u7834");
          reasons.push(`\u76D8\u4E2D\u8DCC\u783420\u65E5\u4F4E\u70B9 ${round(priorLow, 2)} \u540E\u6536\u56DE\uFF08\u5047\u8DCC\u7834/\u5F39\u7C27\uFF09`);
        }
        if (falseBreakout) {
          bearScore += 30;
          bearTags.push("\u5047\u7A81\u7834");
          reasons.push(`\u76D8\u4E2D\u7A81\u783420\u65E5\u9AD8\u70B9 ${round(priorHigh, 2)} \u540E\u56DE\u843D\uFF08\u5047\u7A81\u7834/\u4E0A\u51B2\u56DE\u843D\uFF09`);
        }
        if (div.bull && falseBreakdown) {
          bullScore += 25;
          bullTags.push("\u80CC\u79BB+\u5047\u8DCC\u7834\u5171\u632F");
        }
        if (div.bear && falseBreakout) {
          bearScore += 25;
          bearTags.push("\u80CC\u79BB+\u5047\u7A81\u7834\u5171\u632F");
        }
        if (volRatio >= 1.2) {
          bullScore += 8;
          bearScore += 8;
          reasons.push(`\u91CF\u6BD4 ${round(volRatio, 2)}\uFF0C\u653E\u91CF\u786E\u8BA4`);
        }
        const rsiLast = ind.rsi[n - 1];
        if (Number.isFinite(rsiLast)) {
          if (rsiLast <= 35 && bullScore > 0) bullScore += 6;
          if (rsiLast >= 65 && bearScore > 0) bearScore += 6;
        }
        if (last.c > last.o) bullScore += 4;
        if (last.c < last.o) bearScore += 4;
        const hasPrimary = div.bull || div.bear || falseBreakdown || falseBreakout;
        if (!hasPrimary) return null;
        if (bullScore < 12 && bearScore < 12) return null;
        let direction = "watch";
        if (bullScore >= 20 && bullScore > bearScore) direction = "bullish";
        else if (bearScore >= 20 && bearScore > bullScore) direction = "bearish";
        const tags = direction === "bearish" ? bearTags : direction === "bullish" ? bullTags : [.../* @__PURE__ */ new Set([...bullTags, ...bearTags])];
        const score = Math.max(bullScore, bearScore) + Math.min(bullScore, bearScore) * 0.2;
        const atrLast = Number.isFinite(ind.atr[n - 1]) ? ind.atr[n - 1] : range || last.c * 0.02;
        const recentLow = Math.min(...bars.slice(-5).map((b) => b.l));
        const recentHigh = Math.max(...bars.slice(-5).map((b) => b.h));
        const price = last.c;
        let stop = null;
        let target = null;
        let rr = null;
        if (direction === "bearish") {
          stop = Math.max(last.h, recentHigh) * 1.01;
          target = priorLow;
          if (target >= price) target = price - atrLast * 2;
          rr = stop > price ? (price - target) / (stop - price) : null;
        } else {
          stop = Math.min(last.l, recentLow) * 0.99;
          target = priorHigh;
          if (target <= price) target = price + atrLast * 2;
          rr = price > stop ? (target - price) / (price - stop) : null;
        }
        const changePct = item.changePct != null && Number.isFinite(item.changePct) ? item.changePct : prev && prev.c ? (last.c - prev.c) / prev.c * 100 : 0;
        return {
          symbol: item.symbol,
          code: item.code,
          name: item.name,
          assetType: item.assetType,
          market: item.market,
          date: last.t,
          price: round(last.c, 3),
          changePct: round(changePct, 2),
          amount: round(item.amount, 0),
          turnover: round(item.turnover, 2),
          direction,
          score: round(score, 1),
          tags,
          reasons: reasons.slice(0, 4),
          metrics: {
            rsi: round(rsiLast, 1),
            macdHist: round(ind.macd.hist[n - 1], 4),
            macdDif: round(ind.macd.dif[n - 1], 4),
            force: round(ind.force[n - 1], 2),
            volumeRatio: round(volRatio, 2),
            atr: round(atrLast, 3),
            prior20Low: round(priorLow, 3),
            prior20High: round(priorHigh, 3),
            recentLow: round(recentLow, 3),
            recentHigh: round(recentHigh, 3),
            closePos: round(closePos, 3),
            lowerShadow: round(lowerShadow, 3),
            upperShadow: round(upperShadow, 3),
            stop: round(stop, 3),
            target: round(target, 3),
            riskReward: round(rr, 2),
            divergence: {
              bull: div.bull,
              bear: div.bear,
              bullNames: div.bullNames,
              bearNames: div.bearNames
            },
            falseBreakdown,
            falseBreakout
          }
        };
      }
      async function mapLimit(list, limit, fn) {
        const out = new Array(list.length);
        let next = 0;
        const workers = new Array(Math.min(limit, list.length || 1)).fill(0).map(async () => {
          while (true) {
            const i = next++;
            if (i >= list.length) return;
            out[i] = await fn(list[i], i);
          }
        });
        await Promise.all(workers);
        return out;
      }
      async function scanMarket2({ fetchText, onProgress, limits = {} } = {}) {
        if (typeof fetchText !== "function") throw new Error("\u7F3A\u5C11 fetchText");
        const progress = typeof onProgress === "function" ? onProgress : () => {
        };
        const warnings = [];
        const maxByType = { ...DEFAULT_LIMITS, ...limits || {} };
        progress({ phase: "start", message: "\u6B63\u5728\u83B7\u53D6\u5168\u5E02\u573A\u80A1\u7968/ETF/\u53EF\u8F6C\u503A\u5FEB\u7167\u2026" });
        const nodeResults = await Promise.all(
          NODES.map(async (spec) => {
            const items = await loadUniverseNode(spec, fetchText, progress, warnings);
            return { spec, items };
          })
        );
        const universeCounts = {};
        const allItems = [];
        for (const { spec, items } of nodeResults) {
          universeCounts[spec.assetType] = items.length;
          allItems.push(...items);
        }
        if (!allItems.length) throw new Error("\u5168\u5E02\u573A\u5FEB\u7167\u83B7\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5");
        progress({ phase: "prefilter", message: `\u5FEB\u7167 ${allItems.length} \u53EA\uFF0C\u6B63\u5728\u521D\u7B5B\u5019\u9009\u2026` });
        const candidates = [];
        const candidateCounts = {};
        for (const { spec, items } of nodeResults) {
          const picked = selectCandidates(items, spec, Math.max(1, Number(maxByType[spec.assetType]) || spec.limit), warnings);
          candidateCounts[spec.assetType] = picked.length;
          candidates.push(...picked);
        }
        if (!candidates.length) throw new Error("\u521D\u7B5B\u6CA1\u6709\u627E\u5230\u7B26\u5408\u6761\u4EF6\u7684\u5019\u9009\u6807\u7684\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
        progress({ phase: "kline", done: 0, total: candidates.length, message: `\u521D\u7B5B ${candidates.length} \u53EA\uFF0C\u6B63\u5728\u7CBE\u626B\u65E5K\u7EBF\u2026` });
        let done = 0;
        let failed = 0;
        const analyzed = [];
        await mapLimit(candidates, 6, async (item) => {
          try {
            const bars = await fetchTencentDaily(item.symbol, fetchText, 120);
            const res = analyzeBars(item, bars);
            if (res) analyzed.push(res);
          } catch {
            failed++;
          }
          done++;
          if (done % 4 === 0 || done === candidates.length) {
            progress({
              phase: "kline",
              done,
              total: candidates.length,
              message: `\u6B63\u5728\u7CBE\u626B\u65E5K\u7EBF ${done}/${candidates.length}\u2026`
            });
          }
        });
        analyzed.sort((a, b) => b.score - a.score);
        const results = analyzed.slice(0, MAX_RESULTS);
        const latestDate = results.reduce((max, r) => r.date && r.date > max ? r.date : max, "");
        progress({ phase: "done", total: results.length, message: `\u626B\u63CF\u5B8C\u6210\uFF0C\u627E\u5230 ${results.length} \u4E2A\u80CC\u79BB/\u5047\u7A81\u7834\u673A\u4F1A` });
        return {
          asof: latestDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
          scannedAt: (/* @__PURE__ */ new Date()).toISOString(),
          universe: universeCounts,
          universeTotal: allItems.length,
          candidates: candidateCounts,
          candidateTotal: candidates.length,
          analyzed: analyzed.length,
          failed,
          results,
          warnings
        };
      }
      module.exports = {
        classifyAssetType,
        parseSinaList,
        prefilterItem,
        selectCandidates,
        fetchTencentDaily,
        analyzeBars,
        scanMarket: scanMarket2
      };
    }
  });

  // src/backend/lof.js
  var require_lof = __commonJS({
    "src/backend/lof.js"(exports, module) {
      "use strict";
      var LOF_LIST = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData";
      var FUND_QUOTE_BASE = "https://hq.sinajs.cn/list=";
      var FUND_STATUS_BASE = "https://fund.eastmoney.com/Data/Fund_JJJZ_Data.aspx?t=8&page=1,30000&js=reData&sort=fcode,asc&onlySale=0";
      var DEFAULT_COST = Object.freeze({
        purchaseFee: 0.15,
        // 场外申购费（第三方平台一折常见 0.1%~0.15%）
        sellCommission: 0.03,
        // 场内卖出佣金（万三）
        impact: 0.2
        // 冲击成本/滑点预留
      });
      var MAX_RESULTS = 400;
      var round = (v, digits = 2) => {
        if (v == null || !Number.isFinite(Number(v))) return null;
        const p = 10 ** digits;
        return Math.round(Number(v) * p) / p;
      };
      var num = (v) => {
        if (v == null || v === "") return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };
      function normalizeSymbol(raw) {
        const symbol = String(raw || "").toLowerCase().trim();
        if (!/^(sh|sz)\d{6}$/.test(symbol)) return null;
        return {
          symbol,
          code: symbol.slice(2),
          market: symbol.startsWith("sh") ? "\u6CAA" : "\u6DF1"
        };
      }
      function parseLofList(rows) {
        const out = [];
        const seen = /* @__PURE__ */ new Set();
        for (const r of Array.isArray(rows) ? rows : []) {
          if (!r || !r.symbol) continue;
          const base = normalizeSymbol(r.symbol);
          if (!base || seen.has(base.code)) continue;
          const price = num(r.trade);
          const prevClose = num(r.settlement);
          if (price == null || price <= 0 || prevClose == null || prevClose <= 0) continue;
          const open = num(r.open);
          const high = num(r.high);
          const low = num(r.low);
          const volume = num(r.volume) || 0;
          const amount = num(r.amount) || 0;
          if (volume <= 0 || amount <= 0 || open == null || high == null || low == null) continue;
          const changePct = num(r.changepercent);
          seen.add(base.code);
          out.push({
            ...base,
            name: String(r.name || base.code).trim(),
            price,
            prevClose,
            open,
            high,
            low,
            volume,
            amount,
            turnover: num(r.turnoverratio),
            changePct: changePct != null ? changePct : (price - prevClose) / prevClose * 100,
            ticktime: String(r.ticktime || "")
          });
        }
        return out;
      }
      async function fetchLofPage(page, fetchText) {
        const url = `${LOF_LIST}?page=${page}&num=100&sort=symbol&asc=1&node=lof_hq_fund`;
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const text = await fetchText(url, { timeout: 12e3, referer: "https://finance.sina.com.cn/" });
            const json = JSON.parse(text);
            return Array.isArray(json) ? json : [];
          } catch (e) {
            lastErr = e;
            if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
          }
        }
        throw lastErr;
      }
      async function loadLofUniverse(fetchText, onProgress, warnings) {
        const items = [];
        let page = 1;
        const maxPages = 10;
        while (page <= maxPages) {
          const pages = [page, page + 1, page + 2, page + 3].filter((p) => p <= maxPages);
          const settled = await Promise.all(
            pages.map(async (p) => {
              try {
                return await fetchLofPage(p, fetchText);
              } catch (e) {
                if (p === 1) warnings.push(`LOF \u5217\u8868\u7B2C 1 \u9875\u83B7\u53D6\u5931\u8D25\uFF1A${e.message || e}`);
                return null;
              }
            })
          );
          let ended = false;
          for (const rows of settled) {
            if (rows == null || !rows.length) {
              ended = true;
              break;
            }
            items.push(...parseLofList(rows));
            if (rows.length < 100) {
              ended = true;
              break;
            }
          }
          if (onProgress) onProgress({ phase: "universe", loaded: items.length, page: pages[pages.length - 1], message: `\u6B63\u5728\u83B7\u53D6 LOF \u5217\u8868\uFF08\u5DF2\u83B7\u53D6 ${items.length} \u53EA\uFF09\u2026` });
          if (ended) break;
          page += pages.length;
        }
        return items;
      }
      function parseFundNavText(text) {
        const out = {};
        const re = /var\s+hq_str_f_(\d{6})="([^"]*)"/g;
        let m;
        while (m = re.exec(String(text || ""))) {
          const code = m[1];
          const parts = m[2].split(",");
          if (parts.length < 6) continue;
          const nav = num(parts[1]);
          const accNav = num(parts[2]);
          const prevNav = num(parts[3]);
          const navDate = String(parts[4] || "").trim();
          const scale = num(parts[5]);
          if (nav == null || nav <= 0) continue;
          out[code] = {
            name: String(parts[0] || "").trim(),
            nav,
            accNav,
            prevNav,
            navDate: /^\d{4}-\d{2}-\d{2}$/.test(navDate) ? navDate : "",
            scale
          };
        }
        return out;
      }
      async function fetchNavBatch(codes, fetchText) {
        const url = `${FUND_QUOTE_BASE}${codes.map((c) => `f_${c}`).join(",")}`;
        const text = await fetchText(url, { timeout: 12e3, referer: "https://finance.sina.com.cn/" });
        return parseFundNavText(text);
      }
      async function fetchNavChunk(codes, fetchText, warnings, depth = 0) {
        try {
          return await fetchNavBatch(codes, fetchText);
        } catch (e) {
          if (codes.length <= 8 || depth >= 3) {
            warnings.push(`\u51C0\u503C\u6279\u6B21\u83B7\u53D6\u5931\u8D25\uFF08${codes.length} \u53EA\uFF09\uFF1A${e.message || e}`);
            return {};
          }
          await new Promise((r) => setTimeout(r, 300));
          const mid = Math.ceil(codes.length / 2);
          const left = await fetchNavChunk(codes.slice(0, mid), fetchText, warnings, depth + 1);
          const right = await fetchNavChunk(codes.slice(mid), fetchText, warnings, depth + 1);
          return { ...left, ...right };
        }
      }
      async function fetchAllNavs(codes, fetchText, onProgress, warnings) {
        const out = {};
        const chunkSize = 50;
        let done = 0;
        for (let i = 0; i < codes.length; i += chunkSize) {
          const chunk = codes.slice(i, i + chunkSize);
          const map = await fetchNavChunk(chunk, fetchText, warnings);
          Object.assign(out, map);
          done += chunk.length;
          if (onProgress) {
            onProgress({ phase: "nav", done: Math.min(done, codes.length), total: codes.length, message: `\u6B63\u5728\u83B7\u53D6\u57FA\u91D1\u51C0\u503C ${Math.min(done, codes.length)}/${codes.length}\u2026` });
          }
        }
        return out;
      }
      function formatDailyLimit(v) {
        if (v == null || !Number.isFinite(Number(v))) return "\u2014";
        const n = Number(v);
        if (n >= 1e9) return "\u4E0D\u9650";
        if (n <= 0) return "0\u5143";
        if (n >= 1e8) return `${(n / 1e8).toFixed(2)}\u4EBF`;
        if (n >= 1e4) {
          const w = n / 1e4;
          return `${w >= 100 ? w.toFixed(0) : w.toFixed(1).replace(/\.0$/, "")}\u4E07`;
        }
        return `${Math.round(n)}\u5143`;
      }
      function parsePurchaseStatusText(text) {
        const out = {};
        const re = /\["(\d{6})","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)","([^"]*)"\]/g;
        let m;
        while (m = re.exec(String(text || ""))) {
          const code = m[1];
          const minBuy = num(m[9]);
          const dailyLimit = num(m[10]);
          const feeStr = String(m[13] || "").replace("%", "").trim();
          const fee = num(feeStr);
          out[code] = {
            code,
            name: String(m[2] || "").trim(),
            fundType: String(m[3] || "").trim(),
            nav: num(m[4]),
            navDate: String(m[5] || "").trim(),
            sgzt: String(m[6] || "").trim(),
            shzt: String(m[7] || "").trim(),
            nextOpen: String(m[8] || "").trim(),
            minBuy,
            dailyLimit,
            dailyLimitText: formatDailyLimit(dailyLimit),
            fee
          };
        }
        return out;
      }
      async function fetchStatusMap(fetchText, onProgress, warnings) {
        try {
          const text = await fetchText(FUND_STATUS_BASE, {
            timeout: 3e4,
            referer: "https://fund.eastmoney.com/Fund_sgzt_bzdm.html"
          });
          const map = parsePurchaseStatusText(text);
          if (!Object.keys(map).length) throw new Error("\u7533\u8D2D\u72B6\u6001\u6570\u636E\u4E3A\u7A7A");
          if (onProgress) onProgress({ phase: "status", message: `\u5DF2\u83B7\u53D6 ${Object.keys(map).length} \u53EA\u57FA\u91D1\u7533\u8D2D\u72B6\u6001\u4E0E\u65E5\u9650\u989D` });
          return map;
        } catch (e) {
          if (warnings) warnings.push(`\u7533\u8D2D\u72B6\u6001/\u65E5\u9650\u989D\u83B7\u53D6\u5931\u8D25\uFF1A${e.message || e}`);
          return {};
        }
      }
      function resolveCost(cost = {}) {
        const purchaseFee = num(cost.purchaseFee);
        const sellCommission = num(cost.sellCommission);
        const impact = num(cost.impact);
        const safe = (v, fallback) => v != null && v >= 0 && v <= 10 ? v : fallback;
        const resolved = {
          purchaseFee: safe(purchaseFee, DEFAULT_COST.purchaseFee),
          sellCommission: safe(sellCommission, DEFAULT_COST.sellCommission),
          impact: safe(impact, DEFAULT_COST.impact)
        };
        resolved.total = round(resolved.purchaseFee + resolved.sellCommission + resolved.impact, 4);
        return resolved;
      }
      function daysBetween(dateStr, today = /* @__PURE__ */ new Date()) {
        if (!dateStr) return null;
        const t = Date.parse(`${dateStr}T00:00:00Z`);
        if (!Number.isFinite(t)) return null;
        const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
        return Math.round((now - t) / 864e5);
      }
      function analyzeLof(item, navInfo, statusInfo, cost = resolveCost()) {
        if (!item || !navInfo || !(navInfo.nav > 0)) return null;
        const nav = navInfo.nav;
        const costPct = cost.total;
        const premium = (item.price - nav) / nav * 100;
        const netPremium = premium - costPct;
        let prevPremium = null;
        let yesterdayNetPremium = null;
        if (navInfo.prevNav > 0 && item.prevClose > 0) {
          prevPremium = (item.prevClose - navInfo.prevNav) / navInfo.prevNav * 100;
          yesterdayNetPremium = prevPremium - costPct;
        }
        const sgzt = statusInfo?.sgzt || "";
        const paused = /暂停/.test(sgzt);
        const limited = /限制|限大|限购/.test(sgzt);
        const openStatus = /开放申购/.test(sgzt) && !paused && !limited;
        const statusKnown = !!sgzt;
        let category = "\u65E0\u660E\u663E\u7A7A\u95F4";
        if (netPremium >= 1.5 || premium >= 1.5) {
          if (paused) category = "\u6682\u505C\u7533\u8D2D";
          else if (limited) category = "\u9650\u8D2D";
          else if (netPremium >= 4 && (yesterdayNetPremium == null || yesterdayNetPremium < 3) && openStatus) category = "\u63A8\u8350\u7533\u8D2D";
          else if (netPremium >= 3) category = "\u8C28\u614E\u7533\u8D2D";
          else if (netPremium >= 1.5) category = "\u89C2\u5BDF";
        } else if (paused && premium > 0) {
          category = "\u6682\u505C\u7533\u8D2D";
        } else if (limited && premium > 0) {
          category = "\u9650\u8D2D";
        }
        const dailyLimit = statusInfo?.dailyLimit != null ? Number(statusInfo.dailyLimit) : null;
        const dailyLimitText = statusInfo?.dailyLimitText || formatDailyLimit(dailyLimit);
        const riskFlags = [];
        if (premium >= 10) riskFlags.push("\u9AD8\u6EA2\u4EF7\u98CE\u9669");
        if (navInfo.scale != null && navInfo.scale < 1) riskFlags.push("\u8FF7\u4F60\u57FA\u91D1(<1\u4EBF)");
        if (item.amount < 5e6) riskFlags.push("\u6210\u4EA4\u989D\u504F\u4F4E");
        const lagDays = daysBetween(navInfo.navDate);
        if (lagDays != null && lagDays > 4) riskFlags.push(`\u51C0\u503C\u6EDE\u540E${lagDays}\u5929`);
        if (dailyLimit != null && dailyLimit > 0 && dailyLimit <= 1e4) riskFlags.push(`\u65E5\u9650\u989D\u4EC5${formatDailyLimit(dailyLimit)}`);
        if (/QDII|原油|黄金|白银|期货|商品|标普|纳指|纳斯达克|日经|恒生|海外|全球|美元|油气/i.test(item.name)) {
          riskFlags.push("\u8DE8\u5883/\u5546\u54C1\uFF1AT+2/T+3\u3001\u9650\u8D2D\u6216\u9000\u5E02\u98CE\u9669");
        }
        return {
          symbol: item.symbol,
          code: item.code,
          name: item.name,
          market: item.market,
          price: round(item.price, 3),
          prevClose: round(item.prevClose, 3),
          changePct: round(item.changePct, 2),
          amount: round(item.amount, 0),
          amountWan: round(item.amount / 1e4, 1),
          turnover: round(item.turnover, 2),
          ticktime: item.ticktime || "",
          nav: round(nav, 4),
          accNav: round(navInfo.accNav, 4),
          prevNav: round(navInfo.prevNav, 4),
          navDate: navInfo.navDate || "",
          scale: round(navInfo.scale, 2),
          premium: round(premium, 2),
          netPremium: round(netPremium, 2),
          prevPremium: round(prevPremium, 2),
          yesterdayNetPremium: round(yesterdayNetPremium, 2),
          costPct: round(costPct, 2),
          category,
          status: statusKnown ? sgzt : "\u672A\u77E5",
          statusKnown,
          sgzt,
          shzt: statusInfo?.shzt || "",
          dailyLimit,
          dailyLimitText,
          minBuy: statusInfo?.minBuy != null ? round(statusInfo.minBuy, 2) : null,
          purchaseFee: statusInfo?.fee != null ? round(statusInfo.fee, 3) : null,
          fundType: statusInfo?.fundType || "",
          nextOpen: statusInfo?.nextOpen || "",
          riskFlags
        };
      }
      async function scanLof2({ fetchText, onProgress, cost = {} } = {}) {
        if (typeof fetchText !== "function") throw new Error("\u7F3A\u5C11 fetchText");
        const progress = typeof onProgress === "function" ? onProgress : () => {
        };
        const warnings = [];
        const resolvedCost = resolveCost(cost);
        progress({ phase: "start", message: "\u6B63\u5728\u83B7\u53D6 LOF \u5217\u8868\u4E0E\u5B9E\u65F6\u884C\u60C5\u2026" });
        const universe = await loadLofUniverse(fetchText, progress, warnings);
        if (!universe.length) throw new Error("LOF \u5217\u8868\u83B7\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5");
        progress({ phase: "nav", done: 0, total: universe.length, message: `\u5171 ${universe.length} \u53EA LOF\uFF0C\u6B63\u5728\u83B7\u53D6\u57FA\u91D1\u51C0\u503C\u2026` });
        const navMap = await fetchAllNavs(universe.map((x) => x.code), fetchText, progress, warnings);
        const preliminary = [];
        let navMissing = 0;
        for (const item of universe) {
          const navInfo = navMap[item.code];
          if (!navInfo) {
            navMissing++;
            continue;
          }
          const res = analyzeLof(item, navInfo, null, resolvedCost);
          if (res) preliminary.push({ item, navInfo, res });
        }
        if (!preliminary.length) throw new Error("\u672A\u83B7\u53D6\u5230\u6709\u6548 LOF \u51C0\u503C\u6570\u636E\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
        progress({ phase: "status", message: "\u6B63\u5728\u83B7\u53D6\u5168\u5E02\u573A\u57FA\u91D1\u7533\u8D2D\u72B6\u6001\u4E0E\u6BCF\u65E5\u9650\u989D\u2026" });
        const statusMap = await fetchStatusMap(fetchText, progress, warnings);
        const statusMatched = preliminary.filter((x) => statusMap[x.item.code]).length;
        const results = preliminary.map(({ item, navInfo }) => analyzeLof(item, navInfo, statusMap[item.code] || null, resolvedCost)).filter(Boolean).sort((a, b) => b.netPremium - a.netPremium).slice(0, MAX_RESULTS);
        const counts = {
          recommended: 0,
          cautious: 0,
          watch: 0,
          paused: 0,
          limited: 0,
          none: 0
        };
        for (const r of results) {
          if (r.category === "\u63A8\u8350\u7533\u8D2D") counts.recommended++;
          else if (r.category === "\u8C28\u614E\u7533\u8D2D") counts.cautious++;
          else if (r.category === "\u89C2\u5BDF") counts.watch++;
          else if (r.category === "\u6682\u505C\u7533\u8D2D") counts.paused++;
          else if (r.category === "\u9650\u8D2D") counts.limited++;
          else counts.none++;
        }
        const latestNavDate = results.reduce((max, r) => r.navDate && r.navDate > max ? r.navDate : max, "");
        const latestTick = results.reduce((max, r) => r.ticktime && r.ticktime > max ? r.ticktime : max, "");
        progress({ phase: "done", total: results.length, message: `\u76D1\u63A7\u5B8C\u6210\uFF1A\u5171 ${results.length} \u53EA LOF\uFF0C\u63A8\u8350\u7533\u8D2D ${counts.recommended} \u53EA` });
        return {
          asof: latestNavDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
          scannedAt: (/* @__PURE__ */ new Date()).toISOString(),
          ticktime: latestTick,
          total: universe.length,
          analyzed: results.length,
          navMissing,
          statusChecked: statusMatched,
          statusTotal: results.length,
          cost: resolvedCost,
          costPct: resolvedCost.total,
          counts,
          results,
          warnings
        };
      }
      module.exports = {
        DEFAULT_COST,
        parseLofList,
        parseFundNavText,
        parsePurchaseStatusText,
        formatDailyLimit,
        resolveCost,
        analyzeLof,
        scanLof: scanLof2
      };
    }
  });

  // src/backend/market.js
  var require_market = __commonJS({
    "src/backend/market.js"(exports, module) {
      "use strict";
      var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
      function decodeEscaped(str) {
        return String(str || "").replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      }
      function classifySymbol(symbol, code) {
        const sym = String(symbol || "").toLowerCase();
        const c = String(code || sym.replace(/^(sh|sz|hk)/, "")).trim();
        if (sym.startsWith("hk") || /^\d{5}$/.test(c)) {
          const code5 = c.padStart(5, "0");
          return { code: code5, symbol: "hk" + code5, assetType: "stock", market: "\u6E2F\u80A1", quoteId: "116." + code5 };
        }
        const mkt = sym.slice(0, 2);
        let isSh = mkt === "sh";
        let isSz = mkt === "sz";
        if (mkt !== "sh" && mkt !== "sz") {
          if (/^(110|111|113|118|132|5)/.test(c)) isSh = true;
          else if (/^(123|127|128|1[5-8])/.test(c)) isSz = true;
          else if (/^(6|9)/.test(c)) isSh = true;
          else if (/^(0|2|3)/.test(c)) isSz = true;
        }
        if (!isSh && !isSz) return null;
        const prefix = isSh ? "sh" : "sz";
        const secidPrefix = isSh ? "1." : "0.";
        if (isSh && /^(110|111|113|118|132)/.test(c)) {
          return { code: c, symbol: prefix + c, assetType: "bond", market: "\u6CAA\u8F6C\u503A", quoteId: secidPrefix + c };
        }
        if (isSz && /^(123|127|128)/.test(c)) {
          return { code: c, symbol: prefix + c, assetType: "bond", market: "\u6DF1\u8F6C\u503A", quoteId: secidPrefix + c };
        }
        if (isSh && /^5/.test(c)) {
          return { code: c, symbol: prefix + c, assetType: "etf", market: "\u6CAAETF", quoteId: secidPrefix + c };
        }
        if (isSz && /^1[5-8]/.test(c)) {
          return { code: c, symbol: prefix + c, assetType: "etf", market: "\u6DF1ETF", quoteId: secidPrefix + c };
        }
        return {
          code: c,
          symbol: prefix + c,
          assetType: "stock",
          market: isSh ? "\u6CAAA" : "\u6DF1A",
          quoteId: secidPrefix + c
        };
      }
      function directCandidate2(query) {
        const q = String(query || "").trim().toLowerCase();
        if (!q) return null;
        if (/^\d{6}$/.test(q)) {
          return classifySymbol(null, q);
        }
        if (/^\d{5}$/.test(q)) {
          return classifySymbol("hk" + q, q);
        }
        const m = /^(sh|sz|hk)(\d{5,6})$/.exec(q);
        if (m) {
          const code = m[1] === "hk" ? m[2].padStart(5, "0") : m[2];
          return classifySymbol(m[1] + code, code);
        }
        return null;
      }
      function normalizeStockInput2(input) {
        if (typeof input === "string") return null;
        if (input && typeof input === "object" && typeof input.symbol === "string") {
          if (!/^(sh|sz)\d{6}$/.test(input.symbol) && !/^hk\d{5}$/.test(input.symbol)) return null;
          const base = classifySymbol(input.symbol, input.code) || {};
          return { ...base, ...input, assetType: input.assetType || base.assetType, market: input.market || base.market };
        }
        return null;
      }
      function parseSmartbox2(value) {
        const text = String(value || "");
        if (!text || text === "N") return [];
        const out = [];
        for (const raw of text.split("^")) {
          const f = raw.split("~");
          if (f.length < 5) continue;
          const [mkt, code, rawName, , type] = f;
          const name = decodeEscaped(rawName);
          let candidate = null;
          if (type === "GP-A" && (mkt === "sh" || mkt === "sz")) {
            candidate = classifySymbol(mkt + code, code);
            if (candidate) candidate.assetType = "stock";
          } else if (type === "ETF" && (mkt === "sh" || mkt === "sz")) {
            candidate = classifySymbol(mkt + code, code);
            if (candidate) candidate.assetType = "etf";
          } else if (mkt === "hk" && type === "GP") {
            candidate = classifySymbol("hk" + code.padStart(5, "0"), code);
          } else {
            continue;
          }
          if (!candidate) continue;
          out.push({ ...candidate, name, quoteId: null });
        }
        return out;
      }
      function filterByAssetType2(list, assetType) {
        const type = String(assetType || "all");
        if (type === "all") return list;
        return list.filter((c) => c && c.assetType === type);
      }
      function dedupeCandidates2(list) {
        const seen = /* @__PURE__ */ new Set();
        const out = [];
        for (const c of list) {
          if (!c || !c.symbol || seen.has(c.symbol)) continue;
          seen.add(c.symbol);
          out.push(c);
        }
        return out;
      }
      function toSecid(symbol) {
        const sym = String(symbol || "").toLowerCase();
        if (sym.startsWith("hk")) return "116." + sym.slice(2).padStart(5, "0");
        if (sym.startsWith("sh")) return "1." + sym.slice(2);
        if (sym.startsWith("sz")) return "0." + sym.slice(2);
        return null;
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
      function parseEastmoneyKlines(klines) {
        const rows = [];
        for (const line of klines || []) {
          const f = String(line).split(",");
          if (f.length < 6) continue;
          rows.push([f[0], f[1], f[2], f[3], f[4], f[5]]);
        }
        return parseKlineRows(rows);
      }
      function parseSinaKlines(list) {
        const rows = [];
        for (const item of list || []) {
          if (!item || !item.day) continue;
          rows.push([item.day, item.open, item.close, item.high, item.low, item.volume]);
        }
        return parseKlineRows(rows);
      }
      function resampleWeekly2(daily) {
        const groups = /* @__PURE__ */ new Map();
        for (const bar of daily || []) {
          const d = /* @__PURE__ */ new Date(`${bar.t}T00:00:00Z`);
          if (!Number.isFinite(d.getTime())) continue;
          const day = d.getUTCDay() || 7;
          const monday = new Date(d);
          monday.setUTCDate(d.getUTCDate() - (day - 1));
          const key = monday.toISOString().slice(0, 10);
          let g = groups.get(key);
          if (!g) {
            g = { t: bar.t, o: bar.o, h: bar.h, l: bar.l, c: bar.c, v: bar.v || 0 };
            groups.set(key, g);
          } else {
            g.t = bar.t;
            g.h = Math.max(g.h, bar.h);
            g.l = Math.min(g.l, bar.l);
            g.c = bar.c;
            g.v += bar.v || 0;
          }
        }
        return Array.from(groups.values()).sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
      }
      async function fetchKline2(symbol, period, count, { fetchText, browser = false } = {}) {
        if (typeof fetchText !== "function") throw new Error("\u7F3A\u5C11 fetchText");
        const errors = [];
        const tencentUrls = [
          `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},${period},,,${count},qfq`,
          `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${symbol},${period},,,${count}`
        ];
        for (const url of tencentUrls) {
          try {
            const text = await fetchText(url, { timeout: 1e4, referer: "https://gu.qq.com/" });
            const json = JSON.parse(text);
            const node = json?.data?.[symbol];
            if (!node) throw new Error("\u65E0\u8282\u70B9\u6570\u636E");
            const rows = node["qfq" + period] || node[period] || node["qfq_" + period] || node.kline || [];
            const bars = parseKlineRows(rows);
            if (bars.length) return bars.slice(-count);
            throw new Error("K \u7EBF\u4E3A\u7A7A");
          } catch (e) {
            errors.push(`\u817E\u8BAF:${e.message || e}`);
          }
        }
        try {
          const secid = toSecid(symbol);
          if (!secid) throw new Error("\u65E0 secid");
          const klt = period === "week" ? 102 : 101;
          const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=${klt}&fqt=1&end=20500101&lmt=${count}`;
          const text = await fetchText(url, { timeout: 9e3, referer: "https://quote.eastmoney.com/" });
          const json = JSON.parse(text);
          const bars = parseEastmoneyKlines(json?.data?.klines);
          if (bars.length) return bars.slice(-count);
          throw new Error("K \u7EBF\u4E3A\u7A7A");
        } catch (e) {
          errors.push(`\u4E1C\u8D22:${e.message || e}`);
        }
        if (!browser && !String(symbol).startsWith("hk")) {
          try {
            const want = period === "week" ? Math.max(count * 5, 800) : count;
            const url = `https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=${symbol}&scale=240&ma=no&datalen=${want}`;
            const text = await fetchText(url, { timeout: 9e3, referer: "https://finance.sina.com.cn/" });
            const bars = parseSinaKlines(JSON.parse(text));
            if (bars.length) {
              const out = period === "week" ? resampleWeekly2(bars) : bars;
              return out.slice(-count);
            }
            throw new Error("K \u7EBF\u4E3A\u7A7A");
          } catch (e) {
            errors.push(`\u65B0\u6D6A:${e.message || e}`);
          }
        }
        throw new Error(`\u884C\u60C5\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF08${errors.join("\uFF1B")}\uFF09`);
      }
      function parseTencentQuote(text, symbol) {
        const m = new RegExp(`v_${symbol}="([^"]*)"`).exec(String(text || ""));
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
      async function fetchQuote2(symbol, { fetchText } = {}) {
        if (typeof fetchText !== "function") throw new Error("\u7F3A\u5C11 fetchText");
        const errors = [];
        try {
          const text = await fetchText(`https://qt.gtimg.cn/q=${symbol}`, {
            encoding: "gbk",
            timeout: 8e3,
            referer: "https://gu.qq.com/"
          });
          const q = parseTencentQuote(text, symbol);
          if (q && q.price != null) return q;
          throw new Error("\u65E0\u6709\u6548\u62A5\u4EF7");
        } catch (e) {
          errors.push(`\u817E\u8BAF:${e.message || e}`);
        }
        try {
          const secid = toSecid(symbol);
          if (!secid) throw new Error("\u65E0 secid");
          const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${secid}&fltt=2&invt=2&fields=f43,f44,f45,f46,f57,f58,f60,f86,f169,f170`;
          const text = await fetchText(url, { timeout: 8e3, referer: "https://quote.eastmoney.com/" });
          const d = JSON.parse(text)?.data;
          if (!d) throw new Error("\u65E0\u6570\u636E");
          const num = (v) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : null;
          };
          const price = num(d.f43);
          if (price == null || price <= 0) throw new Error("\u65E0\u6709\u6548\u4EF7\u683C");
          const ts = num(d.f86);
          const time = ts ? new Date(ts * 1e3).toISOString().slice(0, 19).replace("T", " ") : null;
          return {
            name: d.f58 || null,
            code: d.f57 || null,
            price,
            prevClose: num(d.f60),
            open: num(d.f46),
            time,
            change: num(d.f169),
            changePct: num(d.f170),
            high: num(d.f44),
            low: num(d.f45)
          };
        } catch (e) {
          errors.push(`\u4E1C\u8D22:${e.message || e}`);
        }
        throw new Error(`\u62A5\u4EF7\u83B7\u53D6\u5931\u8D25\uFF08${errors.join("\uFF1B")}\uFF09`);
      }
      var bondCache = { ts: 0, items: [] };
      async function fetchConvertibleBondList(fetchText, { force = false } = {}) {
        if (!force && bondCache.items.length && Date.now() - bondCache.ts < 5 * 60 * 1e3) {
          return bondCache.items;
        }
        const base = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData";
        const pages = [1, 2, 3, 4];
        const results = await Promise.allSettled(
          pages.map(async (page) => {
            const url = `${base}?page=${page}&num=80&sort=symbol&asc=1&node=hskzz_z&symbol=&_s_r_a=page&_=${Date.now()}`;
            const text = await fetchText(url, { timeout: 1e4, referer: "https://finance.sina.com.cn/" });
            return JSON.parse(text);
          })
        );
        const items = [];
        const seen = /* @__PURE__ */ new Set();
        for (const res of results) {
          if (res.status !== "fulfilled" || !Array.isArray(res.value)) continue;
          for (const row of res.value) {
            const sym = String(row.symbol || "").toLowerCase();
            if (!/^(sh|sz)\d{6}$/.test(sym)) continue;
            if (seen.has(sym)) continue;
            seen.add(sym);
            const code = String(row.code || sym.slice(2));
            const c = classifySymbol(sym, code);
            if (!c || c.assetType !== "bond") continue;
            items.push({
              ...c,
              name: String(row.name || code),
              quoteId: null,
              price: Number(row.trade) || null,
              changePct: Number(row.changepercent) || null
            });
          }
        }
        if (!items.length) {
          const firstErr = results.find((r) => r.status === "rejected");
          if (bondCache.items.length) return bondCache.items;
          throw firstErr?.reason || new Error("\u53EF\u8F6C\u503A\u5217\u8868\u4E3A\u7A7A");
        }
        bondCache = { ts: Date.now(), items };
        return items;
      }
      async function searchConvertibleBonds2(query, fetchText) {
        const q = String(query || "").trim().toLowerCase();
        if (!q) return [];
        const list = await fetchConvertibleBondList(fetchText);
        return list.filter((b) => b.code.includes(q) || b.name.toLowerCase().includes(q)).slice(0, 10);
      }
      module.exports = {
        UA,
        decodeEscaped,
        classifySymbol,
        directCandidate: directCandidate2,
        normalizeStockInput: normalizeStockInput2,
        parseSmartbox: parseSmartbox2,
        filterByAssetType: filterByAssetType2,
        dedupeCandidates: dedupeCandidates2,
        toSecid,
        parseKlineRows,
        parseEastmoneyKlines,
        parseSinaKlines,
        resampleWeekly: resampleWeekly2,
        fetchKline: fetchKline2,
        fetchQuote: fetchQuote2,
        parseTencentQuote,
        fetchConvertibleBondList,
        searchConvertibleBonds: searchConvertibleBonds2
      };
    }
  });

  // src/web/api-web.js
  var { analyze } = require_strategy();
  var { loadCbList, loadCbRating, loadCbVolatility } = require_convertible();
  var { chatWithAgent } = require_ai();
  var { loadBottomData } = require_bottom();
  var { scanMarket } = require_scanner();
  var { scanLof } = require_lof();
  var {
    directCandidate,
    normalizeStockInput,
    parseSmartbox,
    filterByAssetType,
    dedupeCandidates,
    fetchKline: fetchKlineMulti,
    fetchQuote: fetchQuoteMulti,
    searchConvertibleBonds,
    resampleWeekly
  } = require_market();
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
  function browserFetchText(url, opts = {}) {
    return fetchWithTimeout(url, opts);
  }
  function loadPurchaseStatusScript() {
    return new Promise((resolve, reject) => {
      try {
        delete window.reData;
      } catch {
        window.reData = void 0;
      }
      const old = document.querySelector("script[data-lof-status]");
      if (old) old.remove();
      const s = document.createElement("script");
      s.dataset.lofStatus = "1";
      s.src = "https://fund.eastmoney.com/Data/Fund_JJJZ_Data.aspx?t=8&page=1,30000&js=reData&sort=fcode,asc&onlySale=0&_=" + Date.now();
      let done = false;
      const cleanup = () => {
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
      };
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error("\u7533\u8D2D\u72B6\u6001\u6570\u636E\u52A0\u8F7D\u8D85\u65F6"));
      }, 3e4);
      s.onload = () => {
        if (done) return;
        done = true;
        const data = window.reData;
        cleanup();
        if (!data || !Array.isArray(data.datas)) {
          reject(new Error("\u7533\u8D2D\u72B6\u6001\u6570\u636E\u683C\u5F0F\u5F02\u5E38"));
        } else {
          resolve(JSON.stringify(data));
        }
      };
      s.onerror = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error("\u7533\u8D2D\u72B6\u6001\u6570\u636E\u52A0\u8F7D\u5931\u8D25"));
      };
      document.head.appendChild(s);
    });
  }
  function browserLofFetchText(url, opts = {}) {
    if (url.startsWith("https://fund.eastmoney.com/Data/Fund_JJJZ_Data.aspx")) {
      return loadPurchaseStatusScript();
    }
    if (url.startsWith("https://hq.sinajs.cn/list=f_")) {
      try {
        const codes = url.slice("https://hq.sinajs.cn/list=".length).split(",").map((s) => s.replace(/^f_/, "").trim()).filter((s) => /^\d{6}$/.test(s));
        return fetchWithTimeout(
          `${window.__ttsBackendUrl()}/api/lof/nav?codes=${encodeURIComponent(codes.join(","))}`,
          { ...opts, timeout: Math.max(Number(opts.timeout) || 0, 25e3) }
        );
      } catch {
        return browserFetchText(url, opts);
      }
    }
    return browserFetchText(url, opts);
  }
  function browserScanFetchText(url, opts = {}) {
    if (url.startsWith("https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData")) {
      try {
        const u = new URL(url);
        const node = u.searchParams.get("node") || "";
        const page = u.searchParams.get("page") || "1";
        return fetchWithTimeout(
          `${window.__ttsBackendUrl()}/api/scan/list?node=${encodeURIComponent(node)}&page=${encodeURIComponent(page)}`,
          opts
        );
      } catch {
        return browserFetchText(url, opts);
      }
    }
    return browserFetchText(url, opts);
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
  function typeName(assetType) {
    if (assetType === "etf") return "ETF";
    if (assetType === "bond") return "\u53EF\u8F6C\u503A";
    if (assetType === "stock") return "\u80A1\u7968";
    return "\u80A1\u7968 / ETF / \u53EF\u8F6C\u503A";
  }
  async function resolveStock(query, opts = {}) {
    const q = String(query || "").trim();
    if (!q) throw new Error("\u8BF7\u8F93\u5165\u4EE3\u7801\u6216\u540D\u79F0");
    const assetType = ["all", "stock", "etf", "bond"].includes(opts.assetType) ? opts.assetType : "all";
    const direct = directCandidate(q);
    const directOk = direct && (assetType === "all" || direct.assetType === assetType);
    let candidates = [];
    let searchError = null;
    let anySuccess = false;
    const tasks = [];
    if (assetType !== "bond") {
      tasks.push(
        searchTencentJsonp(q).then((list) => {
          anySuccess = true;
          return filterByAssetType(list, assetType);
        }).catch((e) => {
          searchError = e;
          return [];
        })
      );
    }
    const wantsBond = assetType === "bond" || assetType === "all" && (!direct || direct.assetType === "bond");
    if (wantsBond) {
      tasks.push(
        searchConvertibleBonds(q, browserFetchText).then((list) => {
          anySuccess = true;
          return list;
        }).catch((e) => {
          if (!searchError) searchError = e;
          return [];
        })
      );
    }
    const settled = await Promise.all(tasks);
    candidates = dedupeCandidates(settled.flat());
    if (directOk) {
      const named = candidates.find((c) => c.symbol === direct.symbol);
      candidates = dedupeCandidates([
        named ? { ...direct, name: named.name, quoteId: named.quoteId || direct.quoteId } : direct,
        ...candidates
      ]);
    }
    candidates = dedupeCandidates(candidates);
    if (!candidates.length) {
      if (!anySuccess && searchError) throw new Error("\u641C\u7D22\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u8FDE\u63A5\u540E\u91CD\u8BD5");
      throw new Error(`\u672A\u627E\u5230\u5339\u914D\u7684${typeName(assetType)}`);
    }
    return candidates.slice(0, 8);
  }
  async function fetchKline(symbol, period, count) {
    return fetchKlineMulti(symbol, period, count, { fetchText: browserFetchText, browser: true });
  }
  async function fetchQuote(symbol) {
    return fetchQuoteMulti(symbol, { fetchText: browserFetchText });
  }
  async function loadStock(input, userParams = {}) {
    let candidate = normalizeStockInput(input);
    if (!candidate) {
      const query = typeof input === "string" ? input : input?.code || "";
      const list = await resolveStock(query);
      candidate = list[0];
    }
    let daily;
    try {
      daily = await fetchKline(candidate.symbol, "day", 800);
    } catch (e) {
      throw new Error(e && e.message ? e.message : "\u884C\u60C5\u6570\u636E\u83B7\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u8FDE\u63A5\u540E\u91CD\u8BD5");
    }
    if (daily.length < 60) throw new Error("\u8BE5\u6807\u7684\u884C\u60C5\u6570\u636E\u4E0D\u8DB3\uFF08\u81F3\u5C11 60 \u4E2A\u4EA4\u6613\u65E5\uFF09\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u4E09\u91CD\u8FC7\u6EE4\u7F51\u6307\u6807");
    let weekly = [];
    try {
      weekly = await fetchKline(candidate.symbol, "week", 600);
    } catch {
      weekly = [];
    }
    const lastDailyDate = daily[daily.length - 1].t;
    let weeklyTrimmed = weekly.filter((b) => b.t <= lastDailyDate);
    if (weeklyTrimmed.length < 26) {
      weeklyTrimmed = resampleWeekly(daily).filter((b) => b.t <= lastDailyDate);
    }
    if (!weeklyTrimmed.length) throw new Error("\u8BE5\u6807\u7684\u5468\u7EBF\u6570\u636E\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u8BA1\u7B97\u7B2C\u4E00\u5C4F\u8D8B\u52BF");
    let quote = null;
    try {
      quote = await fetchQuote(candidate.symbol);
    } catch {
      quote = null;
    }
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
        market: candidate.market,
        assetType: candidate.assetType || "stock"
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
  window.__ttsBackendUrl = () => "https://elder-ts-alerts-api.pages.dev";
  window.api = {
    async backendInfo() {
      return { ok: true, data: { url: window.__ttsBackendUrl(), desktop: false } };
    },
    async accountCall(path, method = "GET", body = null, token = "") {
      const base = window.__ttsBackendUrl();
      try {
        const headers = { Accept: "application/json" };
        if (body != null) headers["Content-Type"] = "application/json";
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(base + path, {
          method,
          headers,
          body: body != null ? JSON.stringify(body) : void 0
        });
        let json = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        return {
          ok: res.ok && json?.ok !== false,
          status: res.status,
          data: json?.data,
          error: json?.error || (res.ok ? "" : `HTTP ${res.status}`),
          code: json?.code
        };
      } catch (e) {
        return { ok: false, status: 0, error: `\u65E0\u6CD5\u8FDE\u63A5\u540E\u7AEF\u670D\u52A1\uFF08${base}\uFF09\uFF1A${e && e.message ? e.message : e}` };
      }
    },
    async search(q, assetType) {
      try {
        return { ok: true, data: await resolveStock(q, { assetType }) };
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
    },
    async cbList(onProgress, filters) {
      try {
        return { ok: true, data: await loadCbList({ onProgress, filters: filters || null }) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async cbRating(stockCode, bondRating, remainingYears) {
      try {
        return { ok: true, data: await loadCbRating(stockCode, bondRating, { remainingYears }) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async cbVolatility(stockCode) {
      try {
        return { ok: true, data: await loadCbVolatility(stockCode) };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async lofRun(payload, onProgress) {
      try {
        return {
          ok: true,
          data: await scanLof({
            fetchText: browserLofFetchText,
            cost: payload?.cost || {},
            onProgress
          })
        };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async scanRun(payload, onProgress) {
      try {
        return {
          ok: true,
          data: await scanMarket({
            fetchText: browserScanFetchText,
            limits: payload?.limits || {},
            onProgress
          })
        };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async bottomLoad(payload, onStatus) {
      try {
        return {
          ok: true,
          data: await loadBottomData({
            anchorDate: payload?.anchorDate,
            catalysts: payload?.catalysts,
            force: !!payload?.force,
            onProgress: onStatus
          })
        };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    },
    async aiChat(payload, onStatus) {
      try {
        return {
          ok: true,
          data: await chatWithAgent({
            apiKey: payload?.apiKey,
            model: payload?.model,
            messages: payload?.messages,
            context: payload?.context,
            enableWebSearch: payload?.webSearch !== false,
            loadStockFn: loadStock,
            loadCbListFn: loadCbList,
            onStatus
          })
        };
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
