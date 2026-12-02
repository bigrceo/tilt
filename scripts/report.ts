// node scripts/report.ts 0x...   prints the computed report for a wallet
import { loadWallet } from "../worker/hl.ts";
import { buildReport, usd } from "../worker/stats.ts";

const addr = process.argv[2];
if (!/^0x[0-9a-fA-F]{40}$/.test(addr ?? "")) { console.error("usage: node scripts/report.ts 0x<address>"); process.exit(1); }
const r = buildReport(await loadWallet(addr));
if (process.argv[3] === "--json") console.log(JSON.stringify(r, null, 1));
else {
  console.log(addr, "grade", r.grade, "score", r.score, r.scoreParts);
  console.log("window", new Date(r.window.from).toISOString(), "->", new Date(r.window.to).toISOString(), r.window.fills, "fills", r.window.capped ? "(capped)" : "");
  console.log({ ...r.totals, net: usd(r.totals.net), fees: usd(r.totals.fees), funding: usd(r.totals.funding) });
  for (const h of r.habits) console.log(" habit", h.id, usd(h.cost), "|", h.fact);
  for (const t of r.best) console.log(" best", t.coin, t.side, usd(t.net), "lev", t.lev?.toFixed(1));
  console.log(" advice:", r.advice);
}
