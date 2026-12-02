import { DurableObject } from "cloudflare:workers";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
// @ts-ignore wasm module import, resolved by wrangler
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import { loadWallet } from "./hl.ts";
import { buildReport, usd, type Report } from "./stats.ts";
import { comment, getProvider, type AiEnv } from "./ai.ts";
import SEED from "./seed.json";
import { cardSvg, short } from "./card.ts";

type Env = AiEnv & { ASSETS: Fetcher; COACH: DurableObjectNamespace<Coach>; SITE_DOMAIN?: string };

const TTL = 10 * 60_000;
const RANK_MIN_TRADES = 20;        // closed trades needed to enter the ranking
const RANK_REFRESH = 24 * 3_600_000; // seeded wallets are graded again once a day
const RANK_PACE = 45_000;            // one wallet at a time, to stay far under the API limits
const ADDR = /^0x[0-9a-f]{40}$/;
// Display names these wallets carry on the Hyperliquid leaderboard.
const CARD_V = 2; // bump to redraw cached cards
const KNOWN: Record<string, string> = {
  "0x5078c2fbea2b2ad61bc840bc023e35fce56bedb6": "James Wynn",
  "0x020ca66c30bec2c4fe3861a94e4db4a498a35872": "MachiBigBrother",
  "0x880ac484a1743862989a441d6d867238c7aa311c": "SilkBtc",
  "0x525232cb6ed5030d2b052b36bfc0baec96986ee3": "z3ro2",
  "0x8607a7d180de23645db594d90621d837749408d5": "wanyekest",
  "0x7fdafde5cfb5465924316eced2d3715494c517d1": "BobbyBigSize",
  "0xa312114b5795dff9b8db50474dd57701aa78ad1e": "NAKED SHORTS ONLY",
  "0xf517639a8872e756ac98d3c65507d2ebc25cc032": "NMTD",
};
for (const w of SEED as { a: string; n?: string }[]) if (w.n && !KNOWN[w.a]) KNOWN[w.a] = w.n;
const summary = (r: Report) => ({ address: r.address, name: KNOWN[r.address] ?? null, grade: r.grade, score: r.score, skill: r.skill ?? r.score, net: r.totals.net, trades: r.totals.trades, winRate: r.totals.winRate, size: r.totals.typicalSize ?? null, habit: r.habits[0]?.title ?? null, cost: r.habits[0]?.cost ?? null, ts: r.generatedAt });
type Summary = ReturnType<typeof summary>;
const json = (d: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", "cache-control": cache } });

let wasmReady: Promise<void> | null = null;
let fonts: Uint8Array[] | null = null;

// The Durable Object does the heavy lifting (parsing 10,000 fills, drawing the
// card) and keeps reports in its own SQLite storage.
export class Coach extends DurableObject<Env> {
  private running = new Map<string, Promise<Report>>();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS reports (address TEXT PRIMARY KEY, ts INTEGER, fills INTEGER, json TEXT)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS cards (address TEXT PRIMARY KEY, ts INTEGER, png BLOB)");
    const cols = ctx.storage.sql.exec("PRAGMA table_info(reports)").toArray().map(c => c.name);
    if (!cols.includes("skill")) {
      ctx.storage.sql.exec("ALTER TABLE reports ADD COLUMN skill REAL");
      ctx.storage.sql.exec("ALTER TABLE reports ADD COLUMN trades INTEGER");
      ctx.storage.sql.exec("ALTER TABLE reports ADD COLUMN summary TEXT");
      for (const row of ctx.storage.sql.exec("SELECT address, json FROM reports").toArray()) this.index(JSON.parse(row.json as string));
    }
  }

  private index(r: Report) {
    this.ctx.storage.sql.exec("UPDATE reports SET skill = ?, trades = ?, summary = ? WHERE address = ?", r.skill ?? r.score, r.totals.trades, JSON.stringify(summary(r)), r.address);
  }

  /** Grades the seeded wallets one by one in the background, then sleeps until one goes stale. */
  async alarm() {
    const fresh = new Set(this.ctx.storage.sql.exec("SELECT address FROM reports WHERE ts > ?", Date.now() - RANK_REFRESH).toArray().map(r => r.address as string));
    const next = (SEED as { a: string }[]).find(w => !fresh.has(w.a));
    if (!next) return;
    try { await this.report(next.a, true); }
    catch (e) { // unreadable right now: park it for a day so the queue keeps moving
      console.log("rank skip", next.a, String(e));
      this.ctx.storage.sql.exec("INSERT OR IGNORE INTO reports (address, ts, fills, json) VALUES (?, ?, 0, '{}')", next.a, Date.now());
      this.ctx.storage.sql.exec("UPDATE reports SET ts = ? WHERE address = ? AND fills = 0", Date.now(), next.a);
    }
    await this.ctx.storage.setAlarm(Date.now() + RANK_PACE);
  }

  async ranking(): Promise<{ minTrades: number; graded: number; rows: Summary[] }> {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 1000);
    const rows = this.ctx.storage.sql.exec("SELECT summary FROM reports WHERE skill IS NOT NULL AND trades >= ? ORDER BY skill DESC, trades DESC LIMIT 100", RANK_MIN_TRADES).toArray().map(r => JSON.parse(r.summary as string) as Summary);
    const graded = this.ctx.storage.sql.exec("SELECT COUNT(*) AS n FROM reports WHERE fills > 0").one().n as number;
    return { minTrades: RANK_MIN_TRADES, graded, rows };
  }

  private cached(address: string): { ts: number; report: Report } | null {
    const row = this.ctx.storage.sql.exec("SELECT ts, json FROM reports WHERE address = ? AND json != '{}'", address).toArray()[0];
    return row ? { ts: row.ts as number, report: JSON.parse(row.json as string) } : null;
  }

  async report(address: string, background = false): Promise<Report> {
    const hit = this.cached(address);
    if (hit && Date.now() - hit.ts < TTL) return hit.report;
    let p = this.running.get(address);
    if (!p) {
      p = (async () => {
        const report = buildReport(await loadWallet(address));
        // background grading feeds the ranking only: no commentary, so it costs nothing
        report.ai = background ? { status: "off", model: null } : await comment(report, this.env);
        this.ctx.storage.sql.exec("INSERT OR REPLACE INTO reports (address, ts, fills, json) VALUES (?, ?, ?, ?)", address, report.generatedAt, report.window.fills, JSON.stringify(report));
        this.index(report);
        this.ctx.storage.sql.exec("DELETE FROM cards WHERE address = ?", address);
        return report;
      })().finally(() => this.running.delete(address));
      this.running.set(address, p);
    }
    return p;
  }

  async meta(address: string) {
    const r = this.cached(address)?.report;
    return r ? { grade: r.grade, net: r.totals.net, habit: r.habits[0]?.title ?? null, cost: r.habits[0]?.cost ?? null, ts: r.generatedAt } : null;
  }

  async feed(): Promise<Summary[]> {
    return this.ctx.storage.sql.exec("SELECT summary FROM reports WHERE fills > 0 AND summary IS NOT NULL ORDER BY ts DESC LIMIT 24").toArray().map(row => JSON.parse(row.summary as string) as Summary);
  }

  async card(address: string, origin: string): Promise<ArrayBuffer> {
    const report = await this.report(address);
    const row = this.ctx.storage.sql.exec("SELECT ts, png FROM cards WHERE address = ?", address).toArray()[0];
    if (row && row.ts === report.generatedAt + CARD_V) return row.png as ArrayBuffer;
    wasmReady ??= initWasm(resvgWasm);
    await wasmReady;
    fonts ??= await Promise.all(["space-grotesk-700", "space-grotesk-500", "inter-400", "inter-600"].map(async f =>
      new Uint8Array(await (await this.env.ASSETS.fetch(new Request(`${origin}/fonts/${f}.ttf`))).arrayBuffer())));
    const svg = cardSvg(report, KNOWN[address] ?? null, this.env.SITE_DOMAIN || new URL(origin).host);
    const png = new Resvg(svg, { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Inter" } }).render().asPng();
    const buf = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO cards (address, ts, png) VALUES (?, ?, ?)", address, report.generatedAt + CARD_V, buf);
    return buf;
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const coach = env.COACH.get(env.COACH.idFromName("main"));
    const path = url.pathname;
    try {
      if (path === "/api/status") {
        const p = getProvider(env);
        return json({ ai: !!p, model: p?.label ?? null });
      }
      if (path === "/api/ranking") return json(await coach.ranking(), 200, "public, max-age=20");
      if (path === "/api/feed") return json(await coach.feed(), 200, "public, max-age=15");
      let m = path.match(/^\/api\/report\/(0x[0-9a-fA-F]{40})$/);
      if (m) {
        const report = await coach.report(m[1].toLowerCase());
        return json({ ...report, name: KNOWN[report.address] ?? null });
      }
      m = path.match(/^\/og\/(0x[0-9a-fA-F]{40})\.png$/);
      if (m) return new Response(await coach.card(m[1].toLowerCase(), url.origin), { headers: { "content-type": "image/png", "cache-control": "public, max-age=600" } });
      m = path.match(/^\/w\/(0x[0-9a-fA-F]{40})$/);
      if (m) {
        const address = m[1].toLowerCase();
        const page = await env.ASSETS.fetch(new Request(`${url.origin}/w`));
        const meta = await coach.meta(address).catch(() => null);
        const who = KNOWN[address] ?? short(address);
        const title = meta?.grade ? `${who}: grade ${meta.grade} on TILT` : `${who} on TILT`;
        const desc = meta?.habit ? `Net ${usd(meta.net, true)}. Worst habit: ${meta.habit.charAt(0).toLowerCase() + meta.habit.slice(1)}, cost ${usd(meta.cost!)}. Paste any Hyperliquid wallet and get its report card.`
          : "The report card of a Hyperliquid wallet: grade, three worst habits priced in dollars, best trades.";
        const img = `${url.origin}/og/${address}.png`;
        const tags = `<title>${title}</title><meta name="description" content="${desc}"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${img}"><meta property="og:url" content="${url.origin}/w/${address}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${img}">`;
        return new HTMLRewriter().on("title", { element(e) { e.replace(tags, { html: true }); } }).transform(new Response(page.body, { headers: { "content-type": "text/html; charset=utf-8" } }));
      }
      if (path.startsWith("/api/") || path.startsWith("/og/") || path.startsWith("/w/")) return json({ error: "not found" }, 404);
    } catch (e) {
      console.log("error", path, String(e));
      return json({ error: /hyperliquid/.test(String(e)) ? "Hyperliquid did not answer. Try again in a moment." : "Something broke on our side." }, 502);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
