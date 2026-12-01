// "n/a" when a value does not exist yet (for example a 7-day return before 7 days of history)
export const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(d)}%`);
export const signedPct = (x: number | null | undefined, d = 1) =>
  x == null || !Number.isFinite(x) ? "n/a" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;
export const usd = (x: number | null | undefined, d = 2) =>
  x == null || !Number.isFinite(x) ? "n/a" : `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const usdK = (x: number) => (x >= 1000 ? `$${(x / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}k` : usd(x, 0));
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
export const pairName = (stock: string, rival: string, stockPct: number) => (stockPct >= 50 ? `${stock}/${rival}` : `${rival}/${stock}`);
export const REGIME_WORD: Record<number, string> = { 3: "FULL STOCK", 1: "STOCK LEADS", [-1]: "DEFENSIVE TACK", [-3]: "FULL RIVAL" };
export const SCORE_PCT: Record<number, number> = { 3: 100, 1: 67, [-1]: 33, [-3]: 0 };

export function relTime(unixS: number, now = Date.now() / 1000): string {
  const s = Math.max(0, now - unixS);
  if (s < 90) return `${Math.round(s)}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Local time string of the next weekday 23:30 UTC signal check. */
export function localTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", weekday: "short" });
}

// Stable UTC strings: the server and the browser's first render both use these, so hydration matches.
const UTC_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const UTC_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n: number) => String(n).padStart(2, "0");
/** "Tue 23:30 UTC" */
export function utcTime(iso: string) {
  const d = new Date(iso);
  return `${UTC_DAY[d.getUTCDay()]} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
}
/** "1 Dec 2026, 23:30 UTC" */
export function utcDateTime(unixS: number) {
  const d = new Date(unixS * 1000);
  return `${d.getUTCDate()} ${UTC_MON[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
}
/** "1 DEC 2026" (UTC date) */
export function utcDateUpper(iso: string) {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${UTC_MON[d.getUTCMonth()].toUpperCase()} ${d.getUTCFullYear()}`;
}
