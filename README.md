# TILT

Paste any Hyperliquid wallet, get its report card: a grade, the three worst habits priced in dollars, the best trades, one rule to follow. Every report has a shareable link and a generated image.

Read-only. No wallet connection, no signature, no key.

## How it works

1. `worker/hl.ts` reads the wallet from the public Hyperliquid info API: `userFills`, `userFillsByTime`, `userFunding`, `portfolio`, `clearinghouseState`. Sparse wallets get their whole history, busy ones their most recent stretch (up to about 14,000 fills).
2. `worker/stats.ts` rebuilds every round trip from the fills and computes the numbers. It is pure code with no network and no model, and it is covered by `test/stats.test.ts`.
3. `worker/ai.ts` hands the computed sheet to a small language model that writes a few sentences of commentary. Any figure in its answer that is not on the sheet gets the whole answer discarded (`figuresOnSheet`).
4. `worker/card.ts` draws the share card as SVG, rendered to PNG with resvg.

## Habits

Each habit is a rule over the trade list. Costs can overlap: the same losing trade can be both oversized and a liquidation.

| Habit | Rule | Cost |
|---|---|---|
| Revenge trades | New position within 15 minutes of a losing close, same size or bigger | Net result of those trades |
| Losers left to run | Losers held more than 2x the median winner | Loss beyond the median loss |
| Oversized bets | Position above 3x the median size | Net result of those trades |
| Trading on tilt | Trades opened the same day after three losses in a row | Net result of those trades |
| Liquidations | Position closed by the liquidation engine | Net result of those trades |
| Fees from overtrading | Fees above 20% of gross wins | Fees paid |
| Funding paid to hold | Net funding paid above 5% of gross wins | Funding paid |
| Bleeding on one market | Worst market holds over 30% of all losses | Net loss on that market |

A habit is listed only if it cost at least 0.5% of all the money won and lost in the window.

## Grade

Score out of 100, at least 5 closed trades required.

- Profit factor, 35 points: `clamp((log2(PF) + 1) / 2.5)`
- Edge per trade, 20 points: `clamp((winRate × payoff − lossRate + 0.3) / 0.9)`
- Discipline, 30 points: `1 − clamp(cost of the listed habits / (gross wins + gross losses) / 0.5)`
- Risk, 15 points: `1 − 0.34 × liquidations`, floored at 0

90 A+, 85 A, 80 A-, 75 B+, 70 B, 65 B-, 60 C+, 55 C, 50 C-, 40 D, below F.

Leverage is an estimate: peak position size over the account value sampled by the `portfolio` endpoint.

## Ranking

`/ranking` sorts graded wallets by the same score, unrounded. Every part of it is a ratio, so account size does not enter: a $2,000 account and a $20M account are scored alike. A wallet needs 20 closed trades in the window read. Besides the wallets visitors paste, the worker grades a fixed list on its own, one wallet every 45 seconds, refreshed daily: `worker/seed.json`, 15 active wallets per account-size bucket taken from the Hyperliquid leaderboard by `scripts/seed.ts`.

## Commentary model

The job is five short sentences over a sheet of about 1,500 tokens, so the default is a small, fast model at low effort (Claude Haiku 5.5, a fraction of a cent per report). Without a key the report ships every computed number and says the commentary is off.

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

The model sits behind a provider interface in `worker/ai.ts`. `AI_PROVIDER=bedrock` runs Ergo, the open-weight model, through Amazon Bedrock; `AI_PROVIDER=openai_compat` points at any OpenAI-compatible host. See `.dev.vars.example`.

## Run

```bash
npm install
npm test
npm run dev
node scripts/report.ts 0x<address>
```

Deploys as a Cloudflare Worker with one Durable Object (SQLite) that caches reports for 10 minutes and keeps the feed.

The coin launches on Montra, on Elysium (chain id 99901). The product has no contract.
