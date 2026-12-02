// Hyperliquid info API. Read-only, public, no key.
import type { Fill, FundingRow, Inputs, ValuePoint } from "./stats.ts";

const API = "https://api.hyperliquid.xyz/info";
const PAGE = 2000;          // fills per page
const MAX_PAGES = 7;        // up to 14,000 fills per report
const FUNDING_PAGES = 6;    // 500 rows each

async function info<T>(body: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) return r.json() as Promise<T>;
    if (r.status !== 429 || attempt >= 4) throw new Error(`hyperliquid ${r.status}`);
    await new Promise(done => setTimeout(done, 1500 * (attempt + 1))); // rate limited: back off
  }
}

export async function loadWallet(address: string): Promise<Inputs> {
  const user = address.toLowerCase();
  const fills: Fill[] = [];
  // Start from the 2,000 latest fills, measure how fast this wallet trades, then
  // read forward from a point about five times further back. Sparse wallets get
  // their whole history, busy ones their most recent stretch.
  const latest = await info<Fill[]>({ type: "userFills", user, aggregateByTime: true });
  let startTime = 0, capped = false;
  if (latest.length >= PAGE) {
    const times = latest.map(f => f.time);
    const newest = Math.max(...times), span = newest - Math.min(...times);
    startTime = Math.max(0, newest - 5 * Math.max(span, 60_000));
  }
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await info<Fill[]>({ type: "userFillsByTime", user, startTime, aggregateByTime: true });
    fills.push(...page);
    if (page.length < PAGE) break;
    startTime = page[page.length - 1].time + 1;
    if (i === MAX_PAGES - 1) { // wallet sped up: keep the latest stretch only
      const seen = new Set(fills.map(f => f.tid));
      fills.push(...latest.filter(f => f.time >= startTime && !seen.has(f.tid)));
    }
  }
  capped = latest.length >= PAGE;

  const from = fills.length ? Math.min(...fills.map(f => f.time)) : Date.now();
  const fundingP = (async () => {
    const rows: FundingRow[] = []; let t = from, partial = false;
    for (let i = 0; i < FUNDING_PAGES; i++) {
      const page = await info<FundingRow[]>({ type: "userFunding", user, startTime: t });
      rows.push(...page);
      if (page.length < 500) break;
      t = page[page.length - 1].time + 1;
      if (i === FUNDING_PAGES - 1) partial = true;
    }
    return { rows, partial };
  })();
  const [funding, portfolio, state] = await Promise.all([
    fills.length ? fundingP : Promise.resolve({ rows: [], partial: false }),
    info<[string, { accountValueHistory: ValuePoint[] }][]>({ type: "portfolio", user }).catch(() => []),
    info<{ marginSummary?: { accountValue: string; totalNtlPos: string } }>({ type: "clearinghouseState", user }).catch(() => ({} as any)),
  ]);
  const seen = new Set<number>(); const valueHistory: ValuePoint[] = [];
  for (const key of ["perpAllTime", "perpMonth", "perpWeek", "perpDay"]) {
    for (const p of portfolio.find(([k]) => k === key)?.[1].accountValueHistory ?? []) if (!seen.has(p[0])) { seen.add(p[0]); valueHistory.push(p); }
  }
  return {
    address: user, fills, funding: funding.rows, fundingPartial: funding.partial, capped, valueHistory,
    accountValue: state.marginSummary ? Number(state.marginSummary.accountValue) : null,
    notionalNow: state.marginSummary ? Number(state.marginSummary.totalNtlPos) : null,
  };
}
