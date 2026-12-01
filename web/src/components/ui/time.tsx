"use client";
// Time text that renders the same on the server and in the browser's first render (UTC, or relative to the
// server's snapshot time), then switches to the visitor's local format after mount. This keeps hydration exact.
import { useEffect, useState } from "react";
import { localTime, relTime, utcDateTime, utcTime } from "@/lib/format";

export function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/** Ticking "now" in seconds; before mount it is the snapshot time `asOf` (so server and client agree). */
export function useNow(asOfIso: string | undefined, everyMs = 30_000) {
  const mounted = useMounted();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), everyMs); return () => clearInterval(t); }, [everyMs]);
  return mounted || !asOfIso ? now / 1000 : Date.parse(asOfIso) / 1000;
}

/** Weekday and time: "Tue 23:30 UTC" first, then the visitor's local time. */
export function LocalTime({ iso }: { iso: string }) {
  return <>{useMounted() ? localTime(iso) : utcTime(iso)}</>;
}

/** Full date and time: UTC first, then the visitor's locale. */
export function LocalDateTime({ unixS }: { unixS: number }) {
  return <>{useMounted() ? new Date(unixS * 1000).toLocaleString() : utcDateTime(unixS)}</>;
}

/** "22h ago": measured from the snapshot time until mount, then from the visitor's clock. */
export function Ago({ unixS, asOf }: { unixS: number; asOf?: string }) {
  return <>{relTime(unixS, useNow(asOf))}</>;
}
