import test from "node:test";
import assert from "node:assert/strict";
import { buildTrades, buildReport, type Fill } from "../worker/stats.ts";
import { figuresOnSheet } from "../worker/ai.ts";

const ME = "0x00000000000000000000000000000000000000aa";
let tid = 0;
const f = (coin: string, side: "B" | "A", sz: number, px: number, start: number, t: number, pnl = 0, extra: Partial<Fill> = {}): Fill =>
  ({ coin, side, sz: String(sz), px: String(px), startPosition: String(start), time: t, closedPnl: String(pnl), fee: "1", dir: "", crossed: true, tid: ++tid, ...extra });
const MIN = 60_000;

test("round trip: open, add, close", () => {
  const t = buildTrades([f("BTC", "B", 1, 100, 0, 0), f("BTC", "B", 1, 110, 1, MIN), f("BTC", "A", 2, 120, 2, 2 * MIN, 30)], ME);
  assert.equal(t.length, 1);
  assert.deepEqual([t[0].side, t[0].pnl, t[0].fees, t[0].net, t[0].notional, t[0].open], ["long", 30, 3, 27, 240, false]);
});

test("a flip closes one trade and opens the other side", () => {
  const t = buildTrades([f("ETH", "B", 1, 100, 0, 0), f("ETH", "A", 3, 90, 1, MIN, -10), f("ETH", "B", 2, 80, -2, 2 * MIN, 20)], ME);
  assert.deepEqual(t.map(x => [x.side, x.pnl]), [["long", -10], ["short", 20]]);
});

test("spot fills are ignored, someone else's liquidation is not ours", () => {
  const t = buildTrades([
    f("@107", "B", 5, 20, 0, 0, 0, { dir: "Buy" }),
    f("SOL", "B", 1, 100, 0, 0, 0, { liquidation: { liquidatedUser: "0xbb" } }),
    f("SOL", "A", 1, 90, 1, MIN, -10, { liquidation: { liquidatedUser: ME } }),
  ], ME);
  assert.equal(t.length, 1);
  assert.equal(t[0].liquidated, true);
});

test("revenge trades are found and priced", () => {
  const fills: Fill[] = []; let t = 0;
  const trip = (pnl: number, gap: number, size = 1) => { t += gap; fills.push(f("BTC", "B", size, 100, 0, t)); t += 5 * MIN; fills.push(f("BTC", "A", size, 100, size, t, pnl)); };
  for (let i = 0; i < 4; i++) trip(50, 600 * MIN);     // calm winners
  for (let i = 0; i < 3; i++) { trip(-40, 600 * MIN); trip(-60, 2 * MIN, 2); } // loss, then a bigger trade 2 minutes later
  const r = buildReport({ address: ME, fills, funding: [] });
  const h = r.habits.find(x => x.id === "revenge");
  assert.ok(h, "revenge habit detected");
  assert.equal(h!.count, 3);
  assert.equal(Math.round(h!.cost), 3 * 62); // 60 lost + 2 in fees, three times
  assert.equal(r.totals.trades, 10);
  assert.ok(r.grade);
});

test("net result is realised minus fees plus funding", () => {
  const r = buildReport({ address: ME, fills: [f("BTC", "B", 1, 100, 0, 0), f("BTC", "A", 1, 150, 1, MIN, 50)], funding: [{ time: 30_000, delta: { coin: "BTC", usdc: "-5" } }] });
  assert.equal(r.totals.net, 50 - 2 - 5);
  assert.equal(r.grade, null); // fewer than 5 trades: no grade
});

test("the model cannot bring its own figures", () => {
  const sheet = JSON.stringify({ net: "-$8.16M", win_rate: "41%", cost: "$7,990", lev: "18.4x" });
  assert.equal(figuresOnSheet("Down $8.16M with a 41% win rate after 3 liquidations.", sheet), true);
  assert.equal(figuresOnSheet("You gave back $7990 at 18.4x.", sheet), true);
  assert.equal(figuresOnSheet("You lost $9.2M.", sheet), false);
  assert.equal(figuresOnSheet("A 55% win rate is fine.", sheet), false);
});
