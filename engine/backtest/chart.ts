// Self-contained HTML equity chart (no external scripts). Data is embedded; drawing happens in the page.
import type { Flip } from "./sim.js";

interface ChartInput {
  title: string;
  subtitle: string;
  dates: string[];
  series: { name: string; values: number[] }[];
  flips: Flip[];
  splitDate?: string; // draws a dashed line where out-of-sample starts
}

export function chartHtml(input: ChartInput): string {
  const data = JSON.stringify({
    ...input,
    series: input.series.map((s) => ({ name: s.name, values: s.values.map((v) => +v.toFixed(4)) })),
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${input.title}</title>
<style>
:root {
  color-scheme: light;
  --surface-1: #ffffff; --surface-2: #f6f6f6; --text-primary: #191919; --text-secondary: #666666;
  --grid: #e6e6e6; --axis: #bdbdbd;
  --series-1: #257de0; --series-2: #f47230; --series-3: #00b894; --series-4: #f2a600; --series-5: #ee7fac; --series-6: #008a17;
}
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) {
    color-scheme: dark;
    --surface-1: #191919; --surface-2: #222222; --text-primary: #efefef; --text-secondary: #9c9c9c;
    --grid: #2e2e2e; --axis: #4a4a4a;
    --series-1: #338ced; --series-2: #e76624; --series-3: #00a888; --series-4: #d28e05; --series-5: #e24d8b; --series-6: #0aac23;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --surface-1: #191919; --surface-2: #222222; --text-primary: #efefef; --text-secondary: #9c9c9c;
  --grid: #2e2e2e; --axis: #4a4a4a;
  --series-1: #338ced; --series-2: #e76624; --series-3: #00a888; --series-4: #d28e05; --series-5: #e24d8b; --series-6: #0aac23;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--surface-1); color: var(--text-primary); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 24px 16px 48px; }
h1 { font-size: 20px; margin: 0 0 4px; }
p.sub { margin: 0 0 16px; color: var(--text-secondary); }
.legend { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 0 0 8px; font-size: 13px; }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 16px; height: 2px; border-radius: 1px; display: inline-block; }
.wrap { position: relative; }
svg { display: block; width: 100%; height: auto; }
svg text { fill: var(--text-secondary); font-size: 11px; }
.tip { position: absolute; pointer-events: none; background: var(--surface-2); color: var(--text-primary); border: 1px solid var(--grid);
  border-radius: 6px; padding: 8px 10px; font-size: 12px; min-width: 200px; display: none; box-shadow: 0 2px 8px rgba(0,0,0,.12); }
.tip .row { display: flex; justify-content: space-between; gap: 12px; }
.tip .k { display: inline-flex; align-items: center; gap: 6px; }
.tip .k i { width: 10px; height: 2px; display: inline-block; }
.tip .flip { color: var(--text-secondary); margin-top: 4px; }
h2 { font-size: 15px; margin: 28px 0 8px; }
.tbl { overflow-x: auto; }
table { border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
th, td { padding: 4px 10px; text-align: right; border-bottom: 1px solid var(--grid); white-space: nowrap; }
th:first-child, td:first-child { text-align: left; }
th { color: var(--text-secondary); font-weight: 600; }
</style>
</head>
<body>
<main>
<h1 id="t"></h1>
<p class="sub" id="s"></p>
<div class="legend" id="legend"></div>
<div class="wrap" id="wrap"><svg id="chart" role="img"></svg><div class="tip" id="tip"></div></div>
<h2>Calendar-year returns</h2>
<div class="tbl"><table id="years"></table></div>
</main>
<script>
const D = ${data};
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)"];
document.getElementById("t").textContent = D.title;
document.getElementById("s").textContent = D.subtitle;
const legend = document.getElementById("legend");
D.series.forEach((s, i) => { legend.insertAdjacentHTML("beforeend", '<span><i style="background:' + COLORS[i] + '"></i>' + s.name + '</span>'); });

const slots = [...new Set(D.flips.map((f) => f.slot))];
const W = 1060, mainH = 380, stripRow = 16, stripGap = 32;
const H = mainH + stripGap + slots.length * stripRow + 24;
const m = { l: 52, r: 150, t: 10, b: 0 };
const svg = document.getElementById("chart");
svg.setAttribute("viewBox", "0 0 " + W + " " + H);
const N = D.dates.length;
const all = D.series.flatMap((s) => s.values);
const lo = Math.log(Math.min(...all) * 0.9), hi = Math.log(Math.max(...all) * 1.1);
const x = (i) => m.l + (i / (N - 1)) * (W - m.l - m.r);
const y = (v) => m.t + (1 - (Math.log(v) - lo) / (hi - lo)) * (mainH - m.t - 20);
const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs, parent = svg) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; };

// grid on log ticks
const ticks = [0.5, 1, 2, 3, 5, 10, 20, 50].filter((v) => Math.log(v) > lo && Math.log(v) < hi);
ticks.forEach((v) => {
  el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: "var(--grid)", "stroke-width": 1 });
  const t = el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end" }); t.textContent = "$" + v;
});
// year ticks
let lastYear = "";
D.dates.forEach((d, i) => {
  const yr = d.slice(0, 4);
  if (yr !== lastYear && d.slice(5, 7) === "01") {
    lastYear = yr;
    el("line", { x1: x(i), x2: x(i), y1: m.t, y2: mainH - 20, stroke: "var(--grid)", "stroke-width": 1 });
    const t = el("text", { x: x(i), y: mainH - 4, "text-anchor": "middle" }); t.textContent = yr;
  }
});
el("line", { x1: m.l, x2: W - m.r, y1: mainH - 20, y2: mainH - 20, stroke: "var(--axis)", "stroke-width": 1 });

// out-of-sample split
if (D.splitDate) {
  const si = D.dates.findIndex((d) => d >= D.splitDate);
  if (si > 0) {
    el("line", { x1: x(si), x2: x(si), y1: m.t, y2: mainH - 20, stroke: "var(--text-secondary)", "stroke-width": 1, "stroke-dasharray": "4 4" });
    const t = el("text", { x: x(si) + 6, y: m.t + 12 }); t.textContent = "out-of-sample";
  }
}
// lines: strategy drawn last so it sits on top
const order = D.series.map((_, i) => i).reverse();
order.forEach((si) => {
  const s = D.series[si];
  let dAttr = "";
  s.values.forEach((v, i) => { dAttr += (i ? "L" : "M") + x(i).toFixed(1) + "," + y(v).toFixed(1); });
  el("path", { d: dAttr, fill: "none", stroke: COLORS[si], "stroke-width": si <= 1 ? 2.5 : 2, "stroke-linejoin": "round", opacity: si === 0 ? 1 : 0.9 });
});

// direct labels at the right end, nudged apart
const ends = D.series.map((s, i) => ({ i, y: y(s.values[N - 1]), v: s.values[N - 1] })).sort((a, b) => a.y - b.y);
for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 14) ends[k].y = ends[k - 1].y + 14;
ends.forEach((e) => {
  const t = el("text", { x: W - m.r + 8, y: e.y + 4 });
  t.style.fill = "var(--text-primary)";
  t.textContent = D.series[e.i].name.replace("Equal-weight hold, its stocks", "EW stocks").replace(/ \(V\d\)/, "") + " $" + e.v.toFixed(2);
});

const dateIdx = new Map(D.dates.map((d, i) => [d, i]));
const flipsByDate = new Map();
D.flips.forEach((f) => { if (!flipsByDate.has(f.date)) flipsByDate.set(f.date, []); flipsByDate.get(f.date).push(f); });

// flip strip: one row per slot
const s0 = mainH + stripGap;
const lab = el("text", { x: m.l, y: s0 - 10 }); lab.textContent = "Flips by slot (tick up: toward stock, tick down: toward crypto or USDC)";
slots.forEach((slot, r) => {
  const cy = s0 + r * stripRow + stripRow / 2;
  el("line", { x1: m.l, x2: W - m.r, y1: cy, y2: cy, stroke: "var(--grid)", "stroke-width": 1 });
  const t = el("text", { x: W - m.r + 8, y: cy + 4 }); t.textContent = slot;
  D.flips.filter((f) => f.slot === slot).forEach((f) => {
    const i = dateIdx.get(f.date); if (i == null) return;
    const up = f.to > f.from;
    el("line", { x1: x(i), x2: x(i), y1: up ? cy : cy, y2: up ? cy - 6 : cy + 6, stroke: up ? "var(--text-primary)" : "var(--text-secondary)", "stroke-width": 1.2 });
  });
});

// hover: crosshair + tooltip
const cross = el("line", { y1: m.t, y2: H - 10, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" });
const hit = el("rect", { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: "transparent" });
const tip = document.getElementById("tip"), wrap = document.getElementById("wrap");
const pct = (a) => (a * 100).toFixed(0) + "%";
function move(ev) {
  const r = svg.getBoundingClientRect();
  const sx = ((ev.clientX - r.left) / r.width) * W;
  const i = Math.max(0, Math.min(N - 1, Math.round(((sx - m.l) / (W - m.l - m.r)) * (N - 1))));
  cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
  let h = '<div style="font-weight:600;margin-bottom:4px">' + D.dates[i] + '</div>';
  D.series.forEach((s, si) => { h += '<div class="row"><span class="k"><i style="background:' + COLORS[si] + '"></i>' + s.name + '</span><span>$' + s.values[i].toFixed(2) + '</span></div>'; });
  // flips within 3 days either side so they are easy to find
  const near = [];
  for (let j = Math.max(0, i - 3); j <= Math.min(N - 1, i + 3); j++) (flipsByDate.get(D.dates[j]) || []).forEach((f) => near.push(f));
  near.slice(0, 6).forEach((f) => { h += '<div class="flip">' + f.date + ' ' + f.slot + ': stock ' + pct(f.from) + ' to ' + pct(f.to) + '</div>'; });
  if (near.length > 6) h += '<div class="flip">+' + (near.length - 6) + ' more</div>';
  tip.innerHTML = h; tip.style.display = "block";
  const wr = wrap.getBoundingClientRect();
  let left = ev.clientX - wr.left + 14;
  if (left + tip.offsetWidth > wr.width) left = ev.clientX - wr.left - tip.offsetWidth - 14;
  tip.style.left = Math.max(0, left) + "px";
  tip.style.top = Math.max(0, ev.clientY - wr.top - 20) + "px";
}
hit.addEventListener("pointermove", move);
hit.addEventListener("pointerleave", () => { tip.style.display = "none"; cross.setAttribute("visibility", "hidden"); });

// calendar-year returns table
const years = [...new Set(D.dates.map((d) => d.slice(0, 4)))];
let th = "<tr><th>Series</th>" + years.map((yy) => "<th>" + yy + (yy === years[0] || yy === years[years.length - 1] ? "*" : "") + "</th>").join("") + "</tr>";
let rows = "";
D.series.forEach((s) => {
  rows += "<tr><td>" + s.name + "</td>";
  years.forEach((yy) => {
    const idx = D.dates.map((d, i) => (d.startsWith(yy) ? i : -1)).filter((i) => i >= 0);
    const a = idx[0] > 0 ? s.values[idx[0] - 1] : s.values[idx[0]];
    const b = s.values[idx[idx.length - 1]];
    rows += "<td>" + ((b / a - 1) * 100).toFixed(1) + "%</td>";
  });
  rows += "</tr>";
});
document.getElementById("years").innerHTML = th + rows + '<tr><td colspan="' + (years.length + 1) + '" style="color:var(--text-secondary);text-align:left">* partial year</td></tr>';
</script>
</body>
</html>`;
}
