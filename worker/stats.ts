// TILT stats engine. Pure functions, no network, no model.
// Every number shown on a report card comes from this file.

export type Fill = {
  coin: string; px: string; sz: string; side: "B" | "A"; time: number;
  startPosition: string; dir: string; closedPnl: string; fee: string;
  crossed: boolean; tid?: number; liquidation?: { liquidatedUser: string };
};
export type FundingRow = { time: number; delta: { coin: string; usdc: string } };
export type ValuePoint = [number, string];

export type Trade = {
  coin: string; side: "long" | "short";
  openTime: number; closeTime: number;
  pnl: number;        // realised, before fees
  fees: number; net: number;
  notional: number;   // peak position size in USD
  fills: number;
  liquidated: boolean;
  partial: boolean;   // opened before the readable window
  open: boolean;      // still open at the end of the window
  lev: number | null; // peak notional / account value at the time (estimate)
};

export type Habit = {
  id: "revenge" | "losers_run" | "oversize" | "fees" | "funding" | "liquidation" | "tilt" | "one_coin";
  title: string; cost: number; count: number; fact: string; fix: string;
};

export type Report = {
  address: string; generatedAt: number;
  window: { from: number; to: number; fills: number; capped: boolean };
  grade: string | null; score: number | null; skill: number | null; scoreParts: Record<string, number> | null;
  totals: {
    net: number; realized: number; fees: number; funding: number; volume: number;
    trades: number; wins: number; losses: number; winRate: number | null;
    avgWin: number; avgLoss: number; payoff: number | null; profitFactor: number | null;
    holdWinMs: number | null; holdLossMs: number | null;
    takerShare: number; liquidations: number;
    levAvg: number | null; levMax: number | null; levNow: number | null;
    accountValue: number | null; fundingPartial: boolean; typicalSize: number;
  };
  habits: Habit[];
  best: Trade[]; worst: Trade[];
  coins: { coin: string; net: number; trades: number }[];
  curve: [number, number][];
  advice: string;
  ai: { status: "off" | "on" | "rejected" | "error"; model: string | null; verdict?: string; habits?: Record<string, string>; best?: string; advice?: string };
};

const EPS = 1e-9;
const MIN = 60_000, HOUR = 3_600_000;
const num = (s: string | number | undefined) => { const n = Number(s); return Number.isFinite(n) ? n : 0; };
const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

export const isPerpFill = (f: Fill) =>
  !f.coin.startsWith("@") && !f.coin.includes("/") && f.dir !== "Buy" && f.dir !== "Sell" && !/Spot/i.test(f.dir);

export function usd(n: number, signed = false): string {
  const a = Math.abs(n);
  const s = a >= 1e9 ? (a / 1e9).toFixed(2) + "B" : a >= 1e6 ? (a / 1e6).toFixed(2) + "M" : a >= 1e4 ? (a / 1e3).toFixed(1) + "k" : a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
  return (n < 0 ? "-" : signed ? "+" : "") + "$" + s;
}
export function dur(ms: number): string {
  if (ms < MIN) return Math.max(1, Math.round(ms / 1000)) + "s";
  if (ms < HOUR) return Math.round(ms / MIN) + "m";
  if (ms < 48 * HOUR) return (ms / HOUR).toFixed(1).replace(/\.0$/, "") + "h";
  return (ms / (24 * HOUR)).toFixed(1).replace(/\.0$/, "") + "d";
}

/** Rebuild round trips (flat -> position -> flat, or a flip) from raw fills. */
export function buildTrades(fills: Fill[], self: string): Trade[] {
  const me = self.toLowerCase();
  const byCoin = new Map<string, Fill[]>();
  for (const f of fills) { if (!isPerpFill(f)) continue; (byCoin.get(f.coin) ?? byCoin.set(f.coin, []).get(f.coin)!).push(f); }
  const out: Trade[] = [];
  for (const [coin, fs] of byCoin) {
    fs.sort((a, b) => a.time - b.time || num(a.tid) - num(b.tid));
    let cur: Trade | null = null;
    const start = (side: number, t: number, partial: boolean): Trade => ({
      coin, side: side > 0 ? "long" : "short", openTime: t, closeTime: t, pnl: 0, fees: 0, net: 0,
      notional: 0, fills: 0, liquidated: false, partial, open: true, lev: null,
    });
    const finish = (t: number) => { if (!cur) return; cur.closeTime = t; cur.open = false; cur.net = cur.pnl - cur.fees; out.push(cur); cur = null; };
    for (const f of fs) {
      const px = num(f.px), sz = num(f.sz), s0 = num(f.startPosition);
      const s1 = s0 + (f.side === "B" ? sz : -sz);
      if (!cur) cur = start(Math.abs(s0) > EPS ? s0 : s1, f.time, Math.abs(s0) > EPS);
      const t: Trade = cur;
      t.pnl += num(f.closedPnl); t.fees += num(f.fee); t.fills++;
      t.notional = Math.max(t.notional, Math.max(Math.abs(s0), Math.abs(s1)) * px);
      if (f.liquidation && f.liquidation.liquidatedUser?.toLowerCase() === me) t.liquidated = true;
      const flat = Math.abs(s1) <= EPS * Math.max(1, Math.abs(s0));
      if (flat) finish(f.time);
      else if (Math.abs(s0) > EPS && Math.sign(s0) !== Math.sign(s1)) {
        finish(f.time);
        cur = start(s1, f.time, false);
        (cur as Trade).notional = Math.abs(s1) * px;
      }
    }
    if (cur) { const t: Trade = cur; t.closeTime = fs[fs.length - 1].time; t.net = t.pnl - t.fees; out.push(t); }
  }
  return out.sort((a, b) => a.closeTime - b.closeTime);
}

function valueAt(points: [number, number][], t: number): number | null {
  if (!points.length) return null;
  let lo = 0, hi = points.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (points[m][0] <= t) lo = m; else hi = m - 1; }
  const v = points[lo][1];
  return v > 0 ? v : null;
}

export type Inputs = {
  address: string; fills: Fill[]; funding: FundingRow[]; fundingPartial?: boolean; capped?: boolean;
  valueHistory?: ValuePoint[]; accountValue?: number | null; notionalNow?: number | null; now?: number;
};

export function buildReport(inp: Inputs): Report {
  const perp = inp.fills.filter(isPerpFill);
  const trades = buildTrades(perp, inp.address);
  const vh: [number, number][] = (inp.valueHistory ?? []).map(([t, v]) => [t, num(v)] as [number, number]).sort((a, b) => a[0] - b[0]);
  for (const t of trades) { const v = valueAt(vh, t.openTime); t.lev = v && v > 50 ? t.notional / v : null; }

  // A trade counts once it has realised something: closed round trips, plus
  // positions still open that were partly closed inside the window.
  const done = trades.filter(t => !t.open || Math.abs(t.pnl) > EPS);
  const closed = done.filter(t => !t.open);
  const wins = done.filter(t => t.net > 0), losses = done.filter(t => t.net < 0);
  const grossWin = sum(wins.map(t => t.net)), grossLoss = -sum(losses.map(t => t.net));
  const fees = sum(perp.map(f => num(f.fee)));
  const realized = sum(perp.map(f => num(f.closedPnl)));
  const from = perp.length ? Math.min(...perp.map(f => f.time)) : 0;
  const to = perp.length ? Math.max(...perp.map(f => f.time)) : 0;
  const fundingRows = inp.funding.filter(r => r.time >= from);
  const funding = sum(fundingRows.map(r => num(r.delta.usdc)));
  const volume = sum(perp.map(f => num(f.px) * num(f.sz)));
  const takerVol = sum(perp.filter(f => f.crossed).map(f => num(f.px) * num(f.sz)));
  const timed = closed.filter(t => !t.partial);
  const holdWin = timed.filter(t => t.net > 0).map(t => t.closeTime - t.openTime);
  const holdLoss = timed.filter(t => t.net < 0).map(t => t.closeTime - t.openTime);
  // Estimates above 50x come from stale account-value samples, not from real leverage.
  const levs = done.map(t => t.lev).filter((x): x is number => x != null && x <= 50);
  const avgWin = wins.length ? grossWin / wins.length : 0, avgLoss = losses.length ? grossLoss / losses.length : 0;

  // ---- habits: each one is a rule over the trade list, with a dollar cost
  const habits: Habit[] = [];
  const medNotional = median(done.map(t => t.notional));
  const byOpen = [...done].filter(t => !t.partial).sort((a, b) => a.openTime - b.openTime);

  { // revenge: a new trade, same size or bigger, within 15 minutes of closing a loss
    const hits: Trade[] = [];
    const losers = closed.filter(t => t.net < 0);
    let j = 0;
    for (const t of byOpen) {
      while (j < losers.length && losers[j].closeTime < t.openTime - 15 * MIN) j++;
      for (let k = j; k < losers.length && losers[k].closeTime <= t.openTime; k++) {
        if (losers[k] !== t && t.notional >= losers[k].notional * 0.95) { hits.push(t); break; }
      }
    }
    const cost = -sum(hits.map(t => t.net));
    const w = hits.filter(t => t.net > 0).length;
    if (hits.length >= 2 && cost > 0) habits.push({
      id: "revenge", title: "Revenge trades", cost, count: hits.length,
      fact: `${hits.length} trades opened within 15 minutes of a loss, at the same size or bigger. ${w} of them won.`,
      fix: "After a losing close, no new position for 30 minutes.",
    });
  }
  { // losers run: losers held far longer than winners
    const mw = median(holdWin), ml = median(holdLoss);
    const medLoss = median(losses.map(t => -t.net));
    const long = timed.filter(t => t.net < 0 && mw > 0 && t.closeTime - t.openTime > 2 * mw);
    const cost = sum(long.map(t => Math.max(0, -t.net - medLoss)));
    if (holdWin.length >= 3 && long.length >= 2 && ml > 1.5 * mw && cost > 0) habits.push({
      id: "losers_run", title: "Losers left to run", cost, count: long.length,
      fact: `Median winner closed after ${dur(mw)}, median loser after ${dur(ml)}. ${long.length} losers were held more than twice as long as a typical winner.`,
      fix: `Set the stop when you open. A loser older than ${dur(2 * mw)} gets closed.`,
    });
  }
  { // oversize: trades at 3x the usual size
    const big = done.filter(t => medNotional > 0 && t.notional > 3 * medNotional);
    const cost = -sum(big.map(t => t.net));
    if (done.length >= 8 && big.length >= 2 && cost > 0) habits.push({
      id: "oversize", title: "Oversized bets", cost, count: big.length,
      fact: `${big.length} trades were more than 3x the usual size of ${usd(medNotional)}. Together they lost money.`,
      fix: `Cap a position at ${usd(2 * medNotional)}, twice the usual size.`,
    });
  }
  { // fees
    const share = volume > 0 ? takerVol / volume : 0;
    if (fees > 0 && (fees > 0.2 * grossWin || (realized > 0 && fees > 0.3 * realized))) habits.push({
      id: "fees", title: "Fees from overtrading", cost: fees, count: perp.length,
      fact: `${perp.length.toLocaleString("en-US")} fills on ${usd(volume)} of volume, ${Math.round(share * 100)}% of it taken at market.`,
      fix: "Rest limit orders for entries. Halve the number of trades before changing anything else.",
    });
  }
  if (funding < 0 && -funding > 0.05 * Math.max(grossWin, 1) && -funding > 1) habits.push({
    id: "funding", title: "Funding paid to hold", cost: -funding, count: fundingRows.length,
    fact: `Net funding paid across ${fundingRows.length.toLocaleString("en-US")} hourly payments${inp.fundingPartial ? " (first part of the window)" : ""}.`,
    fix: "Check the funding rate before holding overnight. Cut the side that pays.",
  });
  { // liquidations
    const liq = done.filter(t => t.liquidated);
    const cost = -sum(liq.map(t => t.net));
    if (liq.length && cost > 0) habits.push({
      id: "liquidation", title: "Liquidations", cost, count: liq.length,
      fact: `${liq.length} position${liq.length > 1 ? "s" : ""} closed by the liquidation engine, not by a stop.`,
      fix: "A stop above the liquidation price on every position. Lower the leverage until that stop fits.",
    });
  }
  { // tilt: trades opened the same UTC day after 3 losing closes in a row
    const hits: Trade[] = [];
    const seq = [...closed].sort((a, b) => a.closeTime - b.closeTime);
    for (const t of byOpen) {
      const day = Math.floor(t.openTime / (24 * HOUR));
      const before = seq.filter(x => x.closeTime <= t.openTime && Math.floor(x.closeTime / (24 * HOUR)) === day && x !== t);
      const last3 = before.slice(-3);
      if (last3.length === 3 && last3.every(x => x.net < 0)) hits.push(t);
    }
    const cost = -sum(hits.map(t => t.net));
    if (hits.length >= 2 && cost > 0) habits.push({
      id: "tilt", title: "Trading on tilt", cost, count: hits.length,
      fact: `${hits.length} trades opened the same day after three losses in a row.`,
      fix: "Three losses in a row ends the day.",
    });
  }
  const coinMap = new Map<string, { net: number; trades: number }>();
  for (const t of done) { const c = coinMap.get(t.coin) ?? { net: 0, trades: 0 }; c.net += t.net; c.trades++; coinMap.set(t.coin, c); }
  const coins = [...coinMap].map(([coin, v]) => ({ coin, ...v })).sort((a, b) => a.net - b.net);
  if (coins.length >= 3 && coins[0].net < 0 && coins[0].trades >= 3 && -coins[0].net > 0.3 * grossLoss) habits.push({
    id: "one_coin", title: `Bleeding on ${coins[0].coin}`, cost: -coins[0].net, count: coins[0].trades,
    fact: `${coins[0].trades} trades on ${coins[0].coin}, the worst market of ${coins.length} traded.`,
    fix: `Stop trading ${coins[0].coin} for a month and compare.`,
  });
  // a habit has to matter: at least 0.5% of all the money won and lost
  const floor = 0.005 * (grossWin + grossLoss);
  const top = habits.filter(h => h.cost >= floor).sort((a, b) => b.cost - a.cost).slice(0, 3);

  // ---- grade: published formula, see README
  let score: number | null = null, skill: number | null = null, grade: string | null = null, parts: Record<string, number> | null = null;
  const pf = grossLoss > 0 ? grossWin / grossLoss : wins.length ? 99 : null;
  const winRate = done.length ? wins.length / done.length : null;
  const payoff = avgLoss > 0 ? avgWin / avgLoss : null;
  if (done.length >= 5 && pf != null && winRate != null) {
    const edge = winRate * (payoff ?? 3) - (1 - winRate);
    const liq = done.filter(t => t.liquidated).length;
    const habitCost = sum(top.map(h => h.cost));
    const raw = {
      profit: 35 * clamp((Math.log2(Math.max(pf, 0.01)) + 1) / 2.5),
      edge: 20 * clamp((edge + 0.3) / 0.9),
      discipline: 30 * (1 - clamp(habitCost / Math.max(grossWin + grossLoss, 1) / 0.5)),
      risk: 15 * clamp(1 - 0.34 * liq),
    };
    parts = { profit: Math.round(raw.profit), edge: Math.round(raw.edge), discipline: Math.round(raw.discipline), risk: Math.round(raw.risk) };
    score = parts.profit + parts.edge + parts.discipline + parts.risk;
    // Same four parts, unrounded: the ranking sorts on this. Nothing in it is a
    // dollar amount, so a $2,000 account and a $20M account are scored alike.
    skill = Math.round((raw.profit + raw.edge + raw.discipline + raw.risk) * 10) / 10;
    const cuts: [number, string][] = [[90, "A+"], [85, "A"], [80, "A-"], [75, "B+"], [70, "B"], [65, "B-"], [60, "C+"], [55, "C"], [50, "C-"], [40, "D"], [0, "F"]];
    grade = cuts.find(([c]) => score! >= c)![1];
  }

  // realised equity curve, sampled to 120 points
  const steps = [...perp].sort((a, b) => a.time - b.time);
  let acc = 0; const raw: [number, number][] = [];
  for (const f of steps) { acc += num(f.closedPnl) - num(f.fee); raw.push([f.time, acc]); }
  const stride = Math.max(1, Math.ceil(raw.length / 120));
  const curve = raw.filter((_, i) => i % stride === 0 || i === raw.length - 1).map(([t, v]) => [t, Math.round(v * 100) / 100] as [number, number]);

  const rank = [...done].sort((a, b) => b.net - a.net);
  const advice = top[0]
    ? `${top[0].fix} That one habit cost ${usd(top[0].cost)} in this window.`
    : done.length >= 5 ? "No costly habit detected in this window. Keep the size and the rules as they are." : "Not enough closed trades in this window to coach on.";

  return {
    address: inp.address.toLowerCase(), generatedAt: inp.now ?? Date.now(),
    window: { from, to, fills: perp.length, capped: !!inp.capped },
    grade, score, skill, scoreParts: parts,
    totals: {
      net: realized - fees + funding, realized, fees, funding, volume,
      trades: done.length, wins: wins.length, losses: losses.length, winRate,
      avgWin, avgLoss, payoff, profitFactor: pf === 99 ? null : pf,
      holdWinMs: holdWin.length ? median(holdWin) : null, holdLossMs: holdLoss.length ? median(holdLoss) : null,
      takerShare: volume > 0 ? takerVol / volume : 0, liquidations: done.filter(t => t.liquidated).length,
      levAvg: levs.length ? median(levs) : null, levMax: levs.length ? Math.max(...levs) : null,
      levNow: inp.accountValue && inp.accountValue > 1 && inp.notionalNow != null ? inp.notionalNow / inp.accountValue : null,
      accountValue: inp.accountValue ?? null, fundingPartial: !!inp.fundingPartial, typicalSize: medNotional,
    },
    habits: top,
    best: rank.filter(t => t.net > 0).slice(0, 3),
    worst: rank.filter(t => t.net < 0).slice(-3).reverse(),
    coins: coins.slice(0, 12), curve, advice,
    ai: { status: "off", model: null },
  };
}
