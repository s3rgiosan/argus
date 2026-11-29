// The state history of each agent, without Herdr imports, so Node can test
// it. A history keeps the points where an agent changed state during the
// last 2 hours. The Overview cards draw it as a strip of spans.

/** The history keeps this much time. */
export const WINDOW_MS = 7_200_000;

/** The kinds a point can have: the tracker's five and "gone" (the agent left). */
const KINDS = new Set(["waiting", "failed", "finished", "working", "idle", "gone"]);

const own = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * The history from shared state, with bad points left out. A point is
 * `[time, kind]`. The points of an address are sorted by time. An address
 * with no good point is left out.
 *
 * @param {unknown} value
 * @returns {Record<string, [number, string][]>}
 */
export function normalizeHistory(value) {
  const history = {};
  if (!own(value)) return history;
  for (const [address, points] of Object.entries(value)) {
    if (!Array.isArray(points)) continue;
    const good = points.filter(
      (point) => Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && KINDS.has(point[1]),
    );
    if (good.length > 0) history[address] = good.map(([at, kind]) => [at, kind]).sort((a, b) => a[0] - b[0]);
  }
  return history;
}

/**
 * The history after one look at the tracker. A live address gets a point
 * when its kind changed. The point is never earlier than the last point. An
 * agent that comes back after a "gone" point gets its point at `now`, so the
 * time it was gone stays "gone".
 * An address that is not live gets one "gone" point.
 * Points older than the window go, except the newest one of them, which
 * tells the kind at the window start. An address whose last point is an old
 * "gone" is dropped. The same object returns when nothing changed.
 *
 * @param {Record<string, [number, string][]>} history
 * @param {Record<string, { s: string, at: number }>} track
 * @param {Set<string>} live
 * @param {number} now
 * @returns {{ history: Record<string, [number, string][]>, changed: boolean }}
 */
export function recordHistory(history, track, live, now) {
  const cutoff = now - WINDOW_MS;
  const next = {};
  let changed = false;
  const addresses = new Set([...Object.keys(history), ...live]);
  for (const address of addresses) {
    const before = history[address] ?? [];
    let points = before;
    const last = points[points.length - 1];
    const entry = track[address];
    if (live.has(address) && entry && last?.[1] !== entry.s) {
      const at = last?.[1] === "gone" ? now : Math.max(entry.at, last?.[0] ?? -Infinity);
      points = [...points, [at, entry.s]];
    } else if (!live.has(address) && last && last[1] !== "gone") {
      points = [...points, [now, "gone"]];
    }
    let old = -1;
    for (let i = 0; i < points.length; i += 1) {
      if (points[i][0] < cutoff) old = i;
    }
    if (old > 0) points = points.slice(old);
    const end = points[points.length - 1];
    if (!end || (end[1] === "gone" && end[0] < cutoff)) {
      if (before.length > 0) changed = true;
      continue;
    }
    if (points !== before) changed = true;
    next[address] = points;
  }
  return changed ? { history: next, changed } : { history, changed };
}

/**
 * The intervals of one address inside the window, oldest first. Each is
 * clipped to the window and a point after `now` counts as `now`. Time before
 * the first point has the kind "none". Empty intervals are left out.
 */
function intervals(points, now, windowMs) {
  const start = now - windowMs;
  const clamp = (time) => Math.min(Math.max(time, start), now);
  const out = [];
  let from = start;
  let kind = "none";
  for (const [time, next] of points) {
    const at = clamp(time);
    if (at > from) out.push({ kind, from, to: at });
    from = at;
    kind = next;
  }
  if (now > from) out.push({ kind, from, to: now });
  return out;
}

/**
 * The strip of an agent: spans from the window start to now, oldest first.
 * A span of kind "none" is the time before the first point or the time the
 * agent was gone, so every span keeps its share of the window.
 *
 * @param {[number, string][]} points
 * @param {number} now
 * @param {number} [windowMs]
 * @returns {{ kind: string, ms: number }[]}
 */
export function stripSpans(points, now, windowMs = WINDOW_MS) {
  return intervals(points, now, windowMs).map((span) => ({ kind: span.kind === "gone" ? "none" : span.kind, ms: span.to - span.from }));
}

/**
 * The clock time inside the window in which at least one address was
 * waiting. Overlapping waits count once.
 *
 * @param {Record<string, [number, string][]>} history
 * @param {number} now
 * @param {number} [windowMs]
 * @returns {number}
 */
export function waitedMs(history, now, windowMs = WINDOW_MS) {
  const waits = [];
  for (const points of Object.values(history)) {
    for (const span of intervals(points, now, windowMs)) {
      if (span.kind === "waiting") waits.push(span);
    }
  }
  waits.sort((a, b) => a.from - b.from);
  let total = 0;
  let end = -Infinity;
  for (const { from, to } of waits) {
    if (to <= end) continue;
    total += to - Math.max(from, end);
    end = to;
  }
  return total;
}
