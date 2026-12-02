// node scripts/seed.ts [leaderboard.json]   rebuilds worker/seed.json: the wallets the ranking grades on its own.
// 15 active wallets per account-size bucket from the Hyperliquid leaderboard, so small
// accounts and whales are scored by the same rules.
import { readFileSync, writeFileSync } from "node:fs";

type Row = { ethAddress: string; accountValue: string; displayName: string | null; windowPerformances: [string, { pnl: string; vlm: string }][] };
// pass a saved copy of the leaderboard JSON as first argument to skip the download
const { leaderboardRows } = (process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : await (await fetch("https://stats-data.hyperliquid.xyz/Mainnet/leaderboard")).json()) as { leaderboardRows: Row[] };
const month = (r: Row) => r.windowPerformances.find(([w]) => w === "month")![1];
const buckets: [number, number][] = [[1_000, 10_000], [10_000, 100_000], [100_000, 1_000_000], [1_000_000, Infinity]];
const out: { a: string; n?: string }[] = [];
for (const [lo, hi] of buckets) {
  const rows = leaderboardRows
    .filter(r => { const v = Number(r.accountValue), m = month(r); return v >= lo && v < hi && Number(m.vlm) > 20 * v && Number(m.vlm) < 2000 * v; }) // active, but not a market-making bot
    .sort((a, b) => Number(month(b).vlm) / Number(b.accountValue) - Number(month(a).vlm) / Number(a.accountValue));
  const step = Math.max(1, Math.floor(rows.length / 15));
  for (let i = 0; i < rows.length && out.length < (buckets.indexOf(buckets.find(b => b[0] === lo)!) + 1) * 15; i += step) {
    const r = rows[i], n = r.displayName && /^[\x20-\x7e]{2,24}$/.test(r.displayName) && !/[<>&@]|\.com|x\.com/i.test(r.displayName) ? r.displayName : undefined;
    out.push(n ? { a: r.ethAddress.toLowerCase(), n } : { a: r.ethAddress.toLowerCase() });
  }
}
writeFileSync(new URL("../worker/seed.json", import.meta.url), JSON.stringify(out, null, 0).replace(/\},/g, "},\n") + "\n");
console.log(out.length, "wallets");
