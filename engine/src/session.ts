// Chainlink us_equities_24/5 window: Sunday 20:00 ET to Friday 20:00 ET.
// US market holidays are not modelled here; the staleness check catches a frozen feed.

const etParts = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { dow, minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
};

/** True when the 24/5 session window is open at time d. */
export function isSessionOpen(d: Date = new Date()): boolean {
  const { dow, minutes } = etParts(d);
  const eight = 20 * 60;
  if (dow === 6) return false; // Saturday
  if (dow === 0) return minutes >= eight; // Sunday from 20:00
  if (dow === 5) return minutes < eight; // Friday until 20:00
  return true; // Mon to Thu
}

export interface RoundInfo { updatedAt: bigint; answer: bigint }

/**
 * A feed counts as in session when the window is open now, its last round was written inside the window,
 * and that round is younger than heartbeat (plus a grace margin).
 */
export function isInSession(round: RoundInfo, heartbeatS: number, now: Date = new Date(), graceS = 300) {
  const updated = new Date(Number(round.updatedAt) * 1000);
  const ageS = (now.getTime() - updated.getTime()) / 1000;
  const windowOpen = isSessionOpen(now);
  const roundInWindow = isSessionOpen(updated);
  const fresh = ageS <= heartbeatS + graceS;
  return { inSession: windowOpen && roundInWindow && fresh, windowOpen, roundInWindow, fresh, ageS: Math.round(ageS) };
}

/** US regular trading hours, 09:30 to 16:00 ET, Monday to Friday. Holidays not modelled. */
export function isUsMarketOpen(d: Date = new Date()): boolean {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const min = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
  return dow >= 1 && dow <= 5 && min >= 570 && min < 960;
}
