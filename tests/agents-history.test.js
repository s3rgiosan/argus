import { test } from "node:test";
import assert from "node:assert/strict";
import { WINDOW_MS, normalizeHistory, recordHistory, stripSpans, waitedMs } from "../mods/argus-agents/history.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = new Date(2030, 0, 2, 10, 0, 0, 0).getTime();

const entry = (s, at) => ({ s, at, gen: 0, turn: null });

test("recordHistory appends a point on a category change", () => {
  const history = { a: [[NOW - HOUR, "working"]] };
  const out = recordHistory(history, { a: entry("waiting", NOW - 5 * MIN) }, new Set(["a"]), NOW);
  assert.equal(out.changed, true);
  assert.deepEqual(out.history.a, [[NOW - HOUR, "working"], [NOW - 5 * MIN, "waiting"]]);
  assert.deepEqual(history.a, [[NOW - HOUR, "working"]]);
});

test("recordHistory starts the history of a new address", () => {
  const out = recordHistory({}, { a: entry("idle", NOW - MIN) }, new Set(["a"]), NOW);
  assert.deepEqual(out.history, { a: [[NOW - MIN, "idle"]] });
});

test("recordHistory writes nothing when categories are unchanged", () => {
  const history = { a: [[NOW - HOUR, "working"]] };
  const out = recordHistory(history, { a: entry("working", NOW - HOUR) }, new Set(["a"]), NOW);
  assert.equal(out.changed, false);
  assert.equal(out.history, history);
});

test("recordHistory marks a gone agent once", () => {
  const history = { a: [[NOW - HOUR, "working"]] };
  const first = recordHistory(history, {}, new Set(), NOW);
  assert.equal(first.changed, true);
  assert.deepEqual(first.history.a, [[NOW - HOUR, "working"], [NOW, "gone"]]);
  const second = recordHistory(first.history, {}, new Set(), NOW + MIN);
  assert.equal(second.changed, false);
  assert.equal(second.history, first.history);
});

test("recordHistory keeps the newest point before the window", () => {
  const history = {
    a: [[NOW - 5 * HOUR, "idle"], [NOW - 4 * HOUR, "working"], [NOW - HOUR, "waiting"]],
  };
  const out = recordHistory(history, { a: entry("waiting", NOW - HOUR) }, new Set(["a"]), NOW);
  assert.equal(out.changed, true);
  assert.deepEqual(out.history.a, [[NOW - 4 * HOUR, "working"], [NOW - HOUR, "waiting"]]);
});

test("recordHistory drops a gone agent after the window", () => {
  const history = { a: [[NOW - 5 * HOUR, "working"], [NOW - 3 * HOUR, "gone"]], b: [[NOW - HOUR, "idle"]] };
  const out = recordHistory(history, { b: entry("idle", NOW - HOUR) }, new Set(["b"]), NOW);
  assert.equal(out.changed, true);
  assert.deepEqual(Object.keys(out.history), ["b"]);
});

test("stripSpans covers the window", () => {
  const spans = stripSpans([[NOW - 3 * HOUR, "working"], [NOW - 30 * MIN, "waiting"]], NOW);
  assert.deepEqual(spans, [
    { kind: "working", ms: 90 * MIN },
    { kind: "waiting", ms: 30 * MIN },
  ]);
});

test("stripSpans starts with none before the first point and draws gone time as none", () => {
  const spans = stripSpans([[NOW - HOUR, "working"], [NOW - 20 * MIN, "gone"]], NOW);
  assert.deepEqual(spans, [
    { kind: "none", ms: WINDOW_MS - HOUR },
    { kind: "working", ms: 40 * MIN },
    { kind: "none", ms: 20 * MIN },
  ]);
});

test("stripSpans clamps points after now", () => {
  const spans = stripSpans([[NOW - HOUR, "working"], [NOW + HOUR, "waiting"]], NOW);
  assert.ok(spans.every((span) => span.ms > 0));
  assert.equal(spans.reduce((sum, span) => sum + span.ms, 0), WINDOW_MS);
});

test("waitedMs counts overlapping waits once", () => {
  const history = {
    a: [[NOW - 30 * MIN, "waiting"], [NOW - 20 * MIN, "working"]],
    b: [[NOW - 30 * MIN, "waiting"], [NOW - 20 * MIN, "idle"]],
  };
  assert.equal(waitedMs(history, NOW), 10 * MIN);
});

test("normalizeHistory drops bad points", () => {
  const out = normalizeHistory({
    a: [[1, "working"], [2, "bogus"], ["3", "idle"], "x", [4, "gone"], [5]],
    b: "nope",
    c: [],
  });
  assert.deepEqual(out, { a: [[1, "working"], [4, "gone"]] });
  assert.deepEqual(normalizeHistory(null), {});
});

test("recordHistory keeps points in order when a gone agent returns", () => {
  const history = { a: [[NOW - HOUR, "working"], [NOW - 30 * MIN, "gone"]] };
  const out = recordHistory(history, { a: entry("working", NOW - HOUR) }, new Set(["a"]), NOW);
  const times = out.history.a.map(([at]) => at);
  assert.deepEqual(times, [...times].sort((x, y) => x - y));
  assert.deepEqual(out.history.a.at(-1), [NOW, "working"]);
  const total = stripSpans(out.history.a, NOW).reduce((sum, span) => sum + span.ms, 0);
  assert.equal(total, WINDOW_MS);
});

test("normalizeHistory sorts points by time", () => {
  const out = normalizeHistory({ a: [[3, "working"], [1, "idle"], [2, "gone"]] });
  assert.deepEqual(out, { a: [[1, "idle"], [2, "gone"], [3, "working"]] });
});

test("the gap while an agent was gone draws as none, not as the kind it came back in", () => {
  const history = { a: [[NOW - HOUR, "working"], [NOW - 30 * MIN, "gone"]] };
  const out = recordHistory(history, { a: entry("working", NOW - HOUR) }, new Set(["a"]), NOW);
  const later = NOW + 10 * MIN;
  assert.deepEqual(stripSpans(out.history.a, later), [
    { kind: "none", ms: WINDOW_MS - HOUR - 10 * MIN },
    { kind: "working", ms: 30 * MIN },
    { kind: "none", ms: 30 * MIN },
    { kind: "working", ms: 10 * MIN },
  ]);
});
