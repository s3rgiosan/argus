import { test } from "node:test";
import assert from "node:assert/strict";
import { PAUSE_FIRST_MS, PAUSE_MAX_MS, clockText, nextPause, normalizePause, pauseNote, rateLimited, runSearches, createGhGate } from "../mods/argus-pull-requests/gh-pause.js";

const SECONDARY = "gh: HTTP 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again.";
const PRIMARY = "gh: HTTP 403: API rate limit exceeded for user ID 1.";

test("rateLimited knows GitHub's rate limit replies", () => {
  assert.equal(rateLimited(SECONDARY), true);
  assert.equal(rateLimited(PRIMARY), true);
  assert.equal(rateLimited("gh: HTTP 429: Too Many Requests"), true);
  assert.equal(rateLimited("gh: GraphQL: API rate limit already exceeded for user ID 1."), true);
  assert.equal(rateLimited("gh: HTTP 403: Resource not accessible by integration"), false);
  assert.equal(rateLimited("gh: error connecting to api.github.com"), false);
});

test("normalizePause keeps only a pause with a time and a wait", () => {
  assert.deepEqual(normalizePause({ until: 10, waitMs: 5 }), { until: 10, waitMs: 5 });
  assert.equal(normalizePause(null), null);
  assert.equal(normalizePause({ until: "10", waitMs: 5 }), null);
  assert.equal(normalizePause({ until: 10, waitMs: 0 }), null);
  assert.equal(normalizePause({ until: 1_000 + PAUSE_MAX_MS + 1, waitMs: 5 }, 1_000), null);
  assert.deepEqual(normalizePause({ until: 1_000 + PAUSE_MAX_MS, waitMs: 5 }, 1_000), { until: 1_000 + PAUSE_MAX_MS, waitMs: 5 });
});

test("a first rate limit pauses for PAUSE_FIRST_MS", () => {
  assert.deepEqual(nextPause(null, 1_000), { until: 1_000 + PAUSE_FIRST_MS, waitMs: PAUSE_FIRST_MS });
});

test("a pause that is still running is kept, so two panels do not double it", () => {
  const running = { until: 5_000, waitMs: PAUSE_FIRST_MS };
  assert.deepEqual(nextPause(running, 4_000), running);
});

test("a rate limit soon after a pause doubles the wait, up to PAUSE_MAX_MS", () => {
  const ended = { until: 1_000, waitMs: PAUSE_FIRST_MS };
  assert.deepEqual(nextPause(ended, 2_000), { until: 2_000 + 2 * PAUSE_FIRST_MS, waitMs: 2 * PAUSE_FIRST_MS });
  const long = { until: 1_000, waitMs: PAUSE_MAX_MS };
  assert.equal(nextPause(long, 2_000).waitMs, PAUSE_MAX_MS);
});

test("a rate limit long after the last pause starts again at PAUSE_FIRST_MS", () => {
  const old = { until: 1_000, waitMs: 4 * PAUSE_FIRST_MS };
  assert.equal(nextPause(old, 1_000 + 4 * PAUSE_FIRST_MS).waitMs, PAUSE_FIRST_MS);
});

test("clockText and pauseNote give the local time as HH:MM", () => {
  const at = new Date(2026, 0, 2, 9, 5).getTime();
  assert.equal(clockText(at), "09:05");
  assert.equal(pauseNote(at), "gh: GitHub asked Argus to slow down. GitHub reads start again at 09:05.");
});

/** A search that answers from `replies` and records the order of the calls. */
function searcher(replies) {
  const calls = [];
  let running = 0;
  let most = 0;
  const search = async (kind, notes) => {
    calls.push(kind);
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running -= 1;
    const reply = replies[kind];
    if (typeof reply === "string") {
      notes.push(reply);
      return null;
    }
    return reply;
  };
  return { search, calls, most: () => most };
}

/** A gate on a pause held in a local variable, with a clock the test sets. */
function gateOn(pause = null, at = 1_000) {
  const state = { pause, at, writes: 0 };
  const gate = createGhGate({
    readPause: () => state.pause,
    writePause: (next) => {
      state.pause = next;
      state.writes += 1;
    },
    now: () => state.at,
  });
  return { gate, state };
}

test("runSearches runs the searches one after the other", async () => {
  const s = searcher({ a: [1], b: [2], c: "gh: Example error" });
  const { gate } = gateOn();
  const notes = [];
  const results = await runSearches(["a", "b", "c"], s.search, gate, notes);
  assert.deepEqual(s.calls, ["a", "b", "c"]);
  assert.equal(s.most(), 1);
  assert.deepEqual(results, [[1], [2], null]);
  assert.deepEqual(notes, ["gh: Example error"]);
  assert.equal(gate.note(), null);
});

test("a rate limit stops the other searches, starts a pause and leaves no raw note", async () => {
  const s = searcher({ a: [1], b: SECONDARY, c: [3] });
  const { gate, state } = gateOn();
  const notes = [];
  const results = await runSearches(["a", "b", "c"], s.search, gate, notes);
  assert.deepEqual(s.calls, ["a", "b"]);
  assert.deepEqual(results, [[1], null, null]);
  assert.deepEqual(state.pause, { until: 1_000 + PAUSE_FIRST_MS, waitMs: PAUSE_FIRST_MS });
  assert.deepEqual(notes, []);
  assert.equal(gate.note(), pauseNote(1_000 + PAUSE_FIRST_MS));
});

test("no call starts while a pause runs, and the gate gives its note", async () => {
  const s = searcher({ a: [1] });
  const { gate, state } = gateOn({ until: 5_000, waitMs: PAUSE_FIRST_MS }, 4_000);
  const notes = [];
  assert.deepEqual(await runSearches(["a"], s.search, gate, notes), [null]);
  assert.equal(await gate.call(async () => [9], notes), null);
  assert.deepEqual(s.calls, []);
  assert.deepEqual(notes, []);
  assert.equal(gate.note(), pauseNote(5_000));
  assert.equal(state.writes, 0);
});

test("the calls run again once the pause is over", async () => {
  const s = searcher({ a: [1] });
  const { gate } = gateOn({ until: 5_000, waitMs: PAUSE_FIRST_MS }, 5_000);
  const notes = [];
  assert.deepEqual(await runSearches(["a"], s.search, gate, notes), [[1]]);
  assert.equal(gate.note(), null);
});

test("a rate limit on any gated call starts the pause, and calls together write it once", async () => {
  const { gate, state } = gateOn();
  const notes = [];
  const limited = async (own) => {
    own.push(SECONDARY);
    return null;
  };
  await Promise.all([gate.call(limited, notes), gate.call(limited, notes)]);
  assert.equal(state.writes, 1);
  assert.deepEqual(notes, []);
  assert.equal(await gate.call(async () => [1], notes), null);
});

test("a pause that another board starts during the run stops the searches left", async () => {
  const s = searcher({ a: [1], b: [2] });
  const { gate, state } = gateOn(null, 2_000);
  const search = async (kind, notes) => {
    const found = await s.search(kind, notes);
    if (kind === "a") state.pause = { until: 9_000, waitMs: PAUSE_FIRST_MS };
    return found;
  };
  const results = await runSearches(["a", "b"], search, gate, []);
  assert.deepEqual(s.calls, ["a"]);
  assert.deepEqual(results, [[1], null]);
  assert.equal(gate.note(), pauseNote(9_000));
});

test("a new pause starts from the pause in shared state at the time of the limit", async () => {
  const s = searcher({ a: [1], b: SECONDARY });
  const { gate, state } = gateOn(null, 2_000);
  const search = async (kind, notes) => {
    const found = await s.search(kind, notes);
    // Another board's pause ended a moment ago, so this limit doubles it.
    if (kind === "a") state.pause = { until: 1_500, waitMs: PAUSE_FIRST_MS };
    return found;
  };
  await runSearches(["a", "b"], search, gate, []);
  assert.equal(state.pause.waitMs, 2 * PAUSE_FIRST_MS);
});
