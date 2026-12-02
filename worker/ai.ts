// Commentary layer. The model never computes anything: it receives the sheet
// produced by stats.ts and writes a few sentences about it. Any figure in its
// answer that is not on the sheet gets the whole answer thrown away.
import { type Report, usd, dur } from "./stats.ts";

export type AiEnv = {
  AI_PROVIDER?: string;                 // "bedrock" (default) | "openai_compat"
  AWS_BEARER_TOKEN_BEDROCK?: string;    // <- Bedrock API key goes here (wrangler secret)
  AWS_REGION?: string;
  AI_BASE_URL?: string; AI_API_KEY?: string;  // openai_compat only
  AI_MODEL?: string;
};

export interface Provider { name: string; model: string; complete(system: string, user: string): Promise<string>; }

/** OpenAI-compatible chat completions. Bedrock exposes Ergo this way. */
function chatProvider(name: string, base: string, key: string, model: string, extra: Record<string, unknown>): Provider {
  return {
    name, model,
    async complete(system, user) {
      const r = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }], ...extra }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!r.ok) throw new Error(`${name} ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = await r.json() as { choices?: { message?: { content?: string } }[] };
      return j.choices?.[0]?.message?.content ?? "";
    },
  };
}

export function getProvider(env: AiEnv): Provider | null {
  const kind = env.AI_PROVIDER || "bedrock";
  if (kind === "bedrock") {
    if (!env.AWS_BEARER_TOKEN_BEDROCK) return null;
    const region = env.AWS_REGION || "us-east-1";
    // Ergo always reasons; the reasoning shares the completion budget, so keep it >= 8192.
    return chatProvider("bedrock", `https://bedrock-runtime.${region}.amazonaws.com/openai/v1`, env.AWS_BEARER_TOKEN_BEDROCK,
      env.AI_MODEL || "global.amazon.ergo-1.0", { max_completion_tokens: 8192, reasoning_effort: "low" });
  }
  if (kind === "openai_compat") {
    if (!env.AI_API_KEY || !env.AI_BASE_URL) return null;
    return chatProvider("openai_compat", env.AI_BASE_URL.replace(/\/$/, ""), env.AI_API_KEY, env.AI_MODEL || "Amazon-FMR/Ergo", { max_tokens: 8192 });
  }
  return null;
}

export const modelLabel = (env: AiEnv) => (env.AI_MODEL || "global.amazon.ergo-1.0").includes("ergo") || /Ergo/.test(env.AI_MODEL || "") ? "Ergo" : (env.AI_MODEL as string);

/** The sheet the model is allowed to talk about. Strings are pre-formatted. */
export function factSheet(r: Report): Record<string, unknown> {
  const t = r.totals;
  const pct = (x: number | null) => x == null ? "n/a" : Math.round(x * 100) + "%";
  const trade = (x: Report["best"][number]) => ({ market: x.coin, side: x.side, result: usd(x.net, true), size: usd(x.notional), held: x.partial ? "n/a" : dur(x.closeTime - x.openTime), liquidated: x.liquidated });
  return {
    grade: r.grade ?? "no grade (fewer than 5 closed trades)",
    window: `${new Date(r.window.from).toISOString().slice(0, 10)} to ${new Date(r.window.to).toISOString().slice(0, 10)}, ${r.window.fills} fills`,
    net_result: usd(t.net, true), fees_paid: usd(t.fees), funding: usd(t.funding, true), volume: usd(t.volume),
    trades: t.trades, wins: t.wins, losses: t.losses, win_rate: pct(t.winRate),
    average_win: usd(t.avgWin), average_loss: usd(t.avgLoss),
    profit_factor: t.profitFactor == null ? "n/a" : t.profitFactor.toFixed(2),
    median_hold_winners: t.holdWinMs == null ? "n/a" : dur(t.holdWinMs), median_hold_losers: t.holdLossMs == null ? "n/a" : dur(t.holdLossMs),
    taker_share: pct(t.takerShare), liquidations: t.liquidations,
    typical_leverage: t.levAvg == null ? "n/a" : t.levAvg.toFixed(1) + "x",
    habits: r.habits.map(h => ({ id: h.id, name: h.title, cost: usd(h.cost), count: h.count, fact: h.fact, rule: h.fix })),
    best_trades: r.best.map(trade), worst_trades: r.worst.map(trade),
  };
}

const SYSTEM = `You are TILT, a trading coach for Hyperliquid perps. You are handed a sheet of numbers computed from a wallet's fills. You write the commentary. You are direct, specific and fair: you call out a bad habit even when the wallet is in profit, and you give credit where the numbers earn it.
Rules:
- Use only figures that appear on the sheet, written exactly as they appear. Never compute, estimate or round a new figure.
- No hedging, no disclaimers, no emojis, no hashtags, no financial advice about what to buy.
- Plain English a trader would say out loud.
Answer with one JSON object and nothing else:
{"verdict": "one sentence, max 22 words, the single truest thing about how this wallet trades",
 "habits": {"<habit id>": "max 30 words on why this habit happens and what it shows, one entry per habit on the sheet"},
 "best": "max 30 words on what the best trades have in common",
 "advice": "max 40 words, one concrete rule to follow from tomorrow, tied to the costliest habit"}`;

/** True when every figure in the text is on the sheet. */
export function figuresOnSheet(text: string, sheet: string): boolean {
  const norm = (s: string) => s.replace(/,/g, "");
  const hay = norm(sheet);
  for (const m of norm(text).matchAll(/\d+(?:\.\d+)?\s?(?:[kMB]\b|%|x\b)?/g)) {
    const tok = m[0].replace(/\s/g, "");
    if (/^\d+$/.test(tok) && Number(tok) <= 31) continue; // small counts, "30 minutes"
    if (!hay.includes(tok)) return false;
  }
  return true;
}

export async function comment(report: Report, env: AiEnv): Promise<Report["ai"]> {
  const p = getProvider(env);
  if (!p) return { status: "off", model: null };
  const model = modelLabel(env);
  if (report.totals.trades < 5) return { status: "off", model };
  const sheet = JSON.stringify(factSheet(report));
  try {
    const raw = await p.complete(SYSTEM, sheet);
    const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
    const j = JSON.parse(raw.slice(a, b + 1)) as { verdict?: string; habits?: Record<string, string>; best?: string; advice?: string };
    const all = [j.verdict, j.best, j.advice, ...Object.values(j.habits ?? {})].filter(Boolean).join(" \n ");
    if (!j.verdict || !figuresOnSheet(all, sheet)) return { status: "rejected", model };
    const clip = (s?: string) => s ? String(s).slice(0, 400) : undefined;
    const habits: Record<string, string> = {};
    for (const h of report.habits) if (j.habits?.[h.id]) habits[h.id] = clip(j.habits[h.id])!;
    return { status: "on", model, verdict: clip(j.verdict), habits, best: clip(j.best), advice: clip(j.advice) };
  } catch (e) {
    console.log("ai error", String(e));
    return { status: "error", model };
  }
}
