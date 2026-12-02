// Shared by the home page and the report page. No framework, no build step.
const B = window.TILT_BRAND;
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const short = a => a.slice(0, 6) + "…" + a.slice(-4);
const ADDR = /^0x[0-9a-fA-F]{40}$/;

function usd(n, signed) {
  const a = Math.abs(n);
  const s = a >= 1e9 ? (a / 1e9).toFixed(2) + "B" : a >= 1e6 ? (a / 1e6).toFixed(2) + "M" : a >= 1e4 ? (a / 1e3).toFixed(1) + "k" : a >= 100 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
  return (n < 0 ? "-" : signed ? "+" : "") + "$" + s;
}
function dur(ms) {
  if (ms < 6e4) return Math.max(1, Math.round(ms / 1000)) + "s";
  if (ms < 36e5) return Math.round(ms / 6e4) + "m";
  if (ms < 48 * 36e5) return (ms / 36e5).toFixed(1).replace(/\.0$/, "") + "h";
  return (ms / 864e5).toFixed(1).replace(/\.0$/, "") + "d";
}
const day = t => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
function ago(t) {
  const s = (Date.now() - t) / 1000;
  return s < 90 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago";
}
const low = s => s.charAt(0).toLowerCase() + s.slice(1);
const sign = n => (n < 0 ? "neg" : n > 0 ? "pos" : "");

const MARK = (size, fg) => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-label="TILT"><rect x="5" y="25" width="38" height="9" rx="4.5" fill="${fg}" transform="rotate(-14 24 29.5)"/><circle cx="33" cy="12.5" r="6.5" fill="#ff4a1c"/></svg>`;
const X_ICON = `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M18.9 2H22l-7.1 8.1L23.3 22h-6.6l-5.1-6.7L5.6 22H2.5l7.6-8.7L1.9 2h6.7l4.7 6.2L18.9 2zm-1.2 18h1.8L7 3.9H5.1L17.7 20z"/></svg>`;
const GH_ICON = `<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5a10.5 10.5 0 0 0-3.3 20.5c.5.1.7-.2.7-.5v-1.900c-2.900.6-3.500-1.300-3.500-1.300-.5-1.200-1.200-1.500-1.200-1.500-1-.6.1-.6.1-.6 1 .1 1.600 1.100 1.600 1.100.9 1.600 2.500 1.100 3.100.9.1-.7.4-1.100.7-1.400-2.300-.3-4.800-1.200-4.800-5.200 0-1.100.4-2.100 1.100-2.800-.1-.3-.5-1.300.1-2.800 0 0 .9-.3 2.900 1.100a10 10 0 0 1 5.200 0c2-1.400 2.900-1.100 2.900-1.100.6 1.500.2 2.500.1 2.800.7.700 1.100 1.700 1.100 2.800 0 4-2.500 4.900-4.800 5.200.4.3.7 1 .7 2v2.900c0 .3.2.6.7.5A10.500 10.500 0 0 0 12 1.500z"/></svg>`;

function chrome() {
  const nav = $("#nav");
  if (nav) nav.innerHTML = `<div class="wrap">
    <a class="mark" href="/" aria-label="Home">${MARK(34, "#121212")}</a>
    <nav><a href="/ranking">Ranking</a><a href="/#habits">Habits</a><a href="/#card">Card</a><a href="/#method">Method</a></nav>
    <div class="right"><a class="icon" href="${B.x}" target="_blank" rel="noopener" aria-label="X">${X_ICON}</a><a class="icon" href="${B.github}" target="_blank" rel="noopener" aria-label="GitHub">${GH_ICON}</a><a class="btn" href="/#top">Grade a wallet</a></div></div>`;
  const f = $("#footer");
  if (f) f.innerHTML = `<div class="wrap"><div class="fcols">
    <div><p>TILT reads a Hyperliquid wallet and hands back a report card. Read-only: no wallet connection, no signature, no key.</p></div>
    <div><h4>Product</h4><a href="/#top">Grade a wallet</a><a href="/ranking">Ranking</a><a href="/#latest">Latest report cards</a><a href="/#method">How the grade is computed</a></div>
    <div><h4>Proof</h4><a href="${B.github}" target="_blank" rel="noopener">Source on GitHub</a><a href="https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint" target="_blank" rel="noopener">Hyperliquid info API</a><a href="${B.x}" target="_blank" rel="noopener">${B.xHandle} on X</a></div>
    <div><h4>Coin</h4><span>${B.ca ? "CA: " + esc(B.ca) : "CA: coming soon"}</span><span>Elysium, chain id 99901</span><span>Launched on Montra</span></div>
  </div><div class="legal">Perps carry risk, including the loss of everything you put in. A report card describes past trades. It is not financial advice.</div></div>`;
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: .12 });
  document.querySelectorAll(".rise").forEach(el => io.observe(el));
}

function wirePaste(form) {
  const input = $("input", form), err = form.parentElement.nextElementSibling;
  form.addEventListener("submit", e => {
    e.preventDefault();
    const v = input.value.trim();
    if (!ADDR.test(v)) { if (err) err.textContent = "That is not a wallet address. It starts with 0x and has 42 characters."; return; }
    location.href = "/w/" + v.toLowerCase();
  });
  input.addEventListener("input", () => { if (err) err.textContent = ""; });
}

function curveSvg(points) {
  if (!points || points.length < 2) return "";
  const W = 800, H = 150, ys = points.map(p => p[1]);
  const lo = Math.min(0, ...ys), hi = Math.max(0, ...ys), span = hi - lo || 1;
  const x = i => (i / (points.length - 1)) * W, y = v => 8 + (1 - (v - lo) / span) * (H - 16);
  const d = points.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[1]).toFixed(1)).join("");
  const end = ys[ys.length - 1], col = end < 0 ? "#ff4a1c" : "#121212";
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="cg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".14"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
  <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#dcdcdc" stroke-dasharray="3 5"/><path d="${d}L${W} ${H}L0 ${H}Z" fill="url(#cg)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

function verdictOf(r) {
  if (r.ai.status === "on" && r.ai.verdict) return r.ai.verdict;
  const t = r.totals, h = r.habits[0];
  if (!r.window.fills) return "No perp fills on Hyperliquid for this address.";
  if (t.trades < 5) return `Only ${t.trades} closed trade${t.trades === 1 ? "" : "s"} in the window. Too few to grade.`;
  const base = `${t.wins} wins, ${t.losses} losses, ${usd(t.net, true)} net.`;
  return h ? `${base} The costliest habit: ${low(h.title)}, ${usd(h.cost)}.` : `${base} No costly habit found.`;
}

function renderReport(el, r, opt = {}) {
  const t = r.totals, name = r.name || short(r.address), g = r.grade;
  const aiOn = r.ai.status === "on";
  if (!r.window.fills) {
    el.innerHTML = `<div class="wait"><b>No perp fills found</b>${esc(short(r.address))} has not traded perps on Hyperliquid, or not from this address.</div>`;
    return;
  }
  const parts = r.scoreParts ? `<div class="parts"><div>Score <b>${r.score} / 100</b></div><div>Profit factor <b>${r.scoreParts.profit} / 35</b></div><div>Edge per trade <b>${r.scoreParts.edge} / 20</b></div><div>Discipline <b>${r.scoreParts.discipline} / 30</b></div><div>Risk <b>${r.scoreParts.risk} / 15</b></div></div>` : "";
  const habits = r.habits.length
    ? r.habits.map((h, i) => `<div class="habit"><i>${i + 1}</i><b>${esc(h.title)}</b><span class="num">-${usd(h.cost)}</span><p>${esc(h.fact)}</p>${aiOn && r.ai.habits?.[h.id] ? `<p class="say">${esc(r.ai.habits[h.id])}</p>` : ""}</div>`).join("")
    : `<div class="row"><span>${t.trades >= 5 ? "No habit cost this wallet real money in the window." : "Not enough closed trades to look for habits."}</span></div>`;
  const tr = x => `<div class="row"><span><b>${esc(x.coin.replace(/^xyz:/, ""))}</b> ${x.side}${x.partial ? "" : ", held " + dur(x.closeTime - x.openTime)}${x.liquidated ? ", liquidated" : ""}</span><b class="${sign(x.net)}">${usd(x.net, true)}</b></div>`;
  const hw = t.holdWinMs, hl = t.holdLossMs, mx = Math.max(hw || 0, hl || 0) || 1;
  const hold = hw != null && hl != null ? `<div class="bars"><div class="w"><small>Winners closed after <b>${dur(hw)}</b></small><u style="width:${Math.max(2, hw / mx * 100)}%"></u></div><div class="l"><small>Losers closed after <b>${dur(hl)}</b></small><u style="width:${Math.max(2, hl / mx * 100)}%"></u></div></div>` : `<div class="row"><span>Not enough fully timed trades in the window.</span></div>`;
  const aiNote = aiOn
    ? `Commentary written by ${esc(r.ai.model)} from the computed sheet. Every figure it quotes was checked against that sheet.`
    : `The written commentary is not switched on yet. Everything on this card is computed in code from the wallet's fills.`;
  const url = location.origin + "/w/" + r.address;
  const tweet = g ? `Hyperliquid report card for ${name}: ${g}.${r.habits[0] ? ` Worst habit: ${low(r.habits[0].title)}, ${usd(r.habits[0].cost)}.` : ""} What does yours say?` : `Hyperliquid report card for ${name}.`;
  const full = !opt.compact;
  el.innerHTML = `<div class="rep">
    <div><div class="gradebox ${g ? (g.length > 1 ? "two" : "") : "none"}">${g ? esc(g) : "–"}</div>
      <div class="who"><b>${esc(name)}</b><span>${r.name ? esc(short(r.address)) + " · " : ""}${r.window.fills.toLocaleString("en-US")} fills, ${day(r.window.from)} to ${day(r.window.to)}</span></div>
      ${full ? parts : ""}</div>
    <div>
      <p class="verdict">${esc(verdictOf(r))}</p>
      <div class="stats">
        <div><small>Net result</small><span class="num ${sign(t.net)}">${usd(t.net, true)}</span></div>
        <div><small>Win rate</small><span class="num">${t.winRate == null ? "n/a" : Math.round(t.winRate * 100) + "%"}</span></div>
        <div><small>Profit factor</small><span class="num">${t.profitFactor == null ? "n/a" : t.profitFactor.toFixed(2)}</span></div>
        <div><small>Fees and funding</small><span class="num ${sign(t.funding - t.fees)}">${usd(t.funding - t.fees, true)}</span></div>
      </div>
      <p class="blockh">Worst habits and what they cost</p>${habits}
      ${full ? `<div class="two"><div><p class="blockh">Best trades</p>${r.best.length ? r.best.map(tr).join("") : `<div class="row"><span>No winning trade in the window.</span></div>`}</div>
        <div><p class="blockh">Time in a trade</p>${hold}</div></div>
      <p class="blockh">Realised result over the window, after fees</p>${curveSvg(r.curve)}
      <div class="row"><span>Volume ${usd(t.volume)}, ${Math.round(t.takerShare * 100)}% taken at market</span><span>${t.levAvg != null ? "Typical leverage " + t.levAvg.toFixed(1) + "x (estimate)" : ""}${t.liquidations ? " · " + t.liquidations + " liquidation" + (t.liquidations > 1 ? "s" : "") : ""}</span></div>
      <div class="rule"><small>The rule from tomorrow</small><p>${esc(aiOn && r.ai.advice ? r.ai.advice : r.advice)}</p></div>
      <p class="note">${aiNote} ${r.window.capped ? "This wallet trades a lot: the card covers its most recent stretch, not its whole life." : ""}</p>
      <div class="share"><a class="btn" target="_blank" rel="noopener" href="https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(url)}">Post on X</a><a class="btn soft" href="/og/${r.address}.png" download="tilt-${r.address.slice(2, 8)}.png">Download the card</a><button class="btn soft" id="copy">Copy link</button></div>`
      : `<div class="share"><a class="btn" href="/w/${r.address}">Open the full report</a></div>`}
    </div></div>`;
  const c = $("#copy", el);
  if (c) c.onclick = () => navigator.clipboard.writeText(url).then(() => { c.textContent = "Copied"; setTimeout(() => (c.textContent = "Copy link"), 1500); });
}

function waiting(el, who) {
  const steps = ["Reading fills from Hyperliquid", "Rebuilding every round trip", "Pricing the habits in dollars", "Writing the card"];
  let i = 0;
  el.innerHTML = `<div class="wait"><span class="dots"><i></i><i></i><i></i></span><b></b>${esc(who)}</div>`;
  const b = $("b", el); b.textContent = steps[0];
  const id = setInterval(() => { i = Math.min(i + 1, steps.length - 1); b.textContent = steps[i]; }, 2200);
  return () => clearInterval(id);
}

async function loadReport(el, address, opt) {
  const stop = waiting(el, short(address));
  try {
    const res = await fetch("/api/report/" + address);
    const r = await res.json();
    stop();
    if (!res.ok) throw new Error(r.error || "error");
    renderReport(el, r, opt);
    return r;
  } catch (e) {
    stop();
    el.innerHTML = `<div class="wait"><b>Could not read this wallet</b>${esc(e.message === "error" ? "Try again in a moment." : e.message)}</div>`;
  }
}

window.TILT = { $, esc, short, usd, ago, chrome, wirePaste, loadReport, renderReport };
