import type { ClipTrimEdit, RateKey } from "./types";

// Piecewise linear speed vs source time. Integrate dt / speed and invert
// analytically so seeking, reverse and loops do not depend on frame rate.
export function normalizeKeys(keys: RateKey[] | undefined, duration: number) {
  const seen = new Map<number, number>();
  for (const k of keys || [])
    if (Number.isFinite(k.at) && Number.isFinite(k.rate)) {
      const at = Math.max(0, Math.min(duration, k.at));
      seen.set(+at.toFixed(5), Math.max(0.05, Math.min(8, k.rate)));
    }
  return Array.from(seen, ([at, rate]) => ({ at, rate })).sort((a, b) => a.at - b.at);
}
export function rateAt(t: number, e: ClipTrimEdit) {
  const keys = e.keys;
  if (!keys?.length) return e.speed;
  let prev = keys[0];
  if (t <= prev.at) return prev.rate;
  for (let j = 1; j < keys.length; j++) {
    const k = keys[j];
    if (t <= k.at) return prev.rate + ((k.rate - prev.rate) * (t - prev.at)) / (k.at - prev.at);
    prev = k;
  }
  return prev.rate;
}
type Segment = { a: number; b: number; r: number; m: number; start: number; end: number };
const clock = new WeakMap<ClipTrimEdit, { spans: Segment[]; seconds: number }>();
const integral = (d: number, r: number, m: number) =>
  Math.abs(m) < 1e-9 ? d / r : Math.log1p((d * m) / r) / m;
function table(e: ClipTrimEdit) {
  const old = clock.get(e);
  if (old) return old;
  const spans: Segment[] = [];
  let a = e.inTime,
    start = 0;
  for (const b of [...(e.keys || []).map((k) => k.at).filter((t) => t > a && t < e.outTime), e.outTime]) {
    if (b <= a) continue;
    const r = rateAt(a, e),
      m = (rateAt(b, e) - r) / (b - a),
      end = start + integral(b - a, r, m);
    spans.push({ a, b, r, m, start, end });
    a = b;
    start = end;
  }
  const map = { spans, seconds: start };
  clock.set(e, map);
  return map;
}
export const durationOf = (e: ClipTrimEdit) =>
  e.keys?.length ? table(e).seconds : (e.outTime - e.inTime) / e.speed;
export function elapsedAt(t: number, e: ClipTrimEdit) {
  const x = Math.min(e.outTime, Math.max(e.inTime, t));
  let elapsed = (x - e.inTime) / e.speed;
  if (e.keys?.length) {
    const { spans } = table(e),
      s = spans.find((k) => k.b >= x)!;
    elapsed = s.start + integral(x - s.a, s.r, s.m);
  }
  return e.reverse ? durationOf(e) - elapsed : elapsed;
}
export function timeAt(seconds: number, e: ClipTrimEdit) {
  const len = durationOf(e);
  const p = e.loop && seconds >= len ? seconds % len : Math.max(0, Math.min(seconds, len));
  const t = e.reverse ? len - p : p;
  if (!e.keys?.length) return e.inTime + t * e.speed;
  const { spans } = table(e),
    s = spans.find((k) => k.end >= t) ?? spans[spans.length - 1],
    delta = t - s.start;
  return Math.max(
    e.inTime,
    Math.min(e.outTime, s.a + s.r * (Math.abs(s.m) < 1e-9 ? delta : Math.expm1(s.m * delta) / s.m)),
  );
}
export const advanceTime = (time: number, dt: number, e: ClipTrimEdit) => timeAt(elapsedAt(time, e) + dt, e);
