// Share card: one SVG per report, rasterised to PNG for X.
import { type Report, usd } from "./stats.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
export const BRAND = "#ff4a1c";

// The mark: a tilted table and the ball about to roll off it.
export const mark = (x: number, y: number, s: number, fg: string) =>
  `<g transform="translate(${x} ${y}) scale(${s / 48})"><rect x="5" y="25" width="38" height="9" rx="4.5" fill="${fg}" transform="rotate(-14 24 29.5)"/><circle cx="33" cy="12.5" r="6.5" fill="${fg}"/></g>`;

export function cardSvg(r: Report, name: string | null, domain: string): string {
  const t = r.totals;
  const grade = r.grade ?? "–";
  const gsize = grade.length > 1 ? 250 : 300;
  const rows = r.habits.slice(0, 3);
  const pct = t.winRate == null ? "n/a" : Math.round(t.winRate * 100) + "%";
  const stat = (x: number, label: string, value: string) =>
    `<text x="${x}" y="212" font-family="Inter" font-size="19" fill="#7a7a7a">${label}</text><text x="${x}" y="250" font-family="Space Grotesk" font-weight="700" font-size="34" fill="#121212">${esc(value)}</text>`;
  const habitRows = rows.length
    ? rows.map((h, i) => {
        const y = 352 + i * 62;
        return `<text x="492" y="${y}" font-family="Inter" font-weight="600" font-size="26" fill="#121212">${i + 1}. ${esc(h.title)}</text><text x="1136" y="${y}" text-anchor="end" font-family="Space Grotesk" font-weight="700" font-size="28" fill="${BRAND}">-${esc(usd(h.cost))}</text><rect x="492" y="${y + 20}" width="644" height="1" fill="#ececec"/>`;
      }).join("")
    : `<text x="492" y="360" font-family="Inter" font-size="26" fill="#444">${t.trades >= 5 ? "No costly habit in this window." : "Not enough closed trades to grade."}</text>`;
  const b = r.best[0];
  const extra = rows.length && rows.length < 3 && b
    ? `<text x="492" y="${352 + rows.length * 62}" font-family="Inter" font-size="24" fill="#444">Best trade: ${esc(b.coin.replace(/^xyz:/, ""))} ${b.side}</text><text x="1136" y="${352 + rows.length * 62}" text-anchor="end" font-family="Space Grotesk" font-weight="700" font-size="28" fill="#121212">${esc(usd(b.net, true))}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#ffffff"/>
<rect width="428" height="630" fill="${BRAND}"/>
${mark(56, 50, 52, "#ffffff")}
<text x="214" y="${grade.length > 1 ? 400 : 420}" text-anchor="middle" font-family="Space Grotesk" font-weight="700" font-size="${gsize}" fill="#ffffff" letter-spacing="-8">${esc(grade)}</text>
<text x="56" y="566" font-family="Inter" font-weight="600" font-size="24" fill="#ffffff">${r.score != null ? `Score ${r.score} / 100` : "Hyperliquid report card"}</text>
<text x="492" y="92" font-family="Space Grotesk" font-weight="700" font-size="40" fill="#121212">${esc(name ?? short(r.address))}</text>
<text x="492" y="128" font-family="Inter" font-size="21" fill="#7a7a7a">${name ? esc(short(r.address)) + "  ·  " : ""}${r.window.fills.toLocaleString("en-US")} Hyperliquid fills read</text>
<rect x="492" y="160" width="644" height="1" fill="#ececec"/>
${stat(492, "Net result", usd(t.net, true))}${stat(742, "Win rate", pct)}${stat(942, "Trades", String(t.trades))}
<text x="492" y="304" font-family="Inter" font-size="19" fill="#7a7a7a">Worst habits and what they cost</text>
${habitRows}${extra}
<text x="492" y="584" font-family="Inter" font-weight="600" font-size="22" fill="#121212">${esc(domain)}</text>
<text x="1136" y="584" text-anchor="end" font-family="Inter" font-size="20" fill="#7a7a7a">Paste any wallet. Get the card.</text>
</svg>`;
}
