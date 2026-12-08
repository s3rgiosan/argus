import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SNOOZES,
  advance,
  boardItems,
  boardSummary,
  buildSections,
  cleanTitle,
  closeCommand,
  duration,
  holdTarget,
  OLDER_MS,
  holdActive,
  normalizeHolds,
  normalizeTrack,
  pruneHolds,
  reopenHold,
  snoozeHold,
  snoozeUntil,
  stateLabel,
  untilLabel,
  wakeLabel,
} from "../mods/argus-agents/model.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// 2030-01-02 10:00 local time, a Wednesday.
const NOW = new Date(2030, 0, 2, 10, 0, 0, 0).getTime();

const program = { key: "example", name: "Example Agent", icon: null, tint: false, tile: null, color: null, shell: false, agent: true };

const agent = (over = {}) => ({
  address: "t1",
  pane: "p1",
  space: "s1",
  space_name: "example-repo",
  tab: "tab1",
  tab_index: 1,
  tab_name: "1",
  status: "idle",
  app: "example",
  program,
  title: "Example title",
  seq: 1,
  pinned: false,
  focused: false,
  ...over,
});

const item = (over = {}) => ({ address: "t1", status: "idle", raw: null, turn: null, ...over });

test("advance stamps a first-seen agent and keeps an unchanged one", () => {
  const first = advance({}, [item({ status: "blocked" })], NOW);
  assert.equal(first.changed, true);
  assert.deepEqual(first.track.t1, { s: "waiting", at: NOW, gen: 0, turn: null });
  const again = advance(first.track, [item({ status: "blocked" })], NOW + MIN);
  assert.equal(again.changed, false);
  assert.equal(again.track, first.track);
});

test("a done agent is finished on first sight; an idle one is idle", () => {
  assert.equal(advance({}, [item({ status: "done" })], NOW).track.t1.s, "finished");
  assert.equal(advance({}, [item({ status: "idle" })], NOW).track.t1.s, "idle");
});

test("working then idle is finished, and stays finished after done turns idle", () => {
  let track = advance({}, [item({ status: "working" })], NOW).track;
  track = advance(track, [item({ status: "idle" })], NOW + MIN).track;
  assert.deepEqual(track.t1, { s: "finished", at: NOW + MIN, gen: 1, turn: null });
  const done = advance({}, [item({ status: "done" })], NOW).track;
  const looked = advance(done, [item({ status: "idle" })], NOW + MIN);
  assert.equal(looked.changed, false);
  assert.equal(looked.track.t1.s, "finished");
  assert.equal(looked.track.t1.at, NOW);
});

test("a finish while the pane is focused is idle, and stays idle", () => {
  let track = advance({}, [item({ status: "working", focused: true })], NOW).track;
  track = advance(track, [item({ status: "idle", focused: true })], NOW + MIN).track;
  assert.equal(track.t1.s, "idle");
  assert.equal(track.t1.gen, 1);
  // Focus lost later: still idle.
  const away = advance(track, [item({ status: "idle", focused: false })], NOW + 2 * MIN);
  assert.equal(away.changed, false);
  // Herdr says "done" only when you were not looking, so a focused "done" is finished.
  const done = advance({ t1: { s: "working", at: NOW, gen: 0, turn: null } }, [item({ status: "done", focused: true })], NOW + MIN).track;
  assert.equal(done.t1.s, "finished");
});

test("a finish while the pane is not focused is finished, and stays finished after focus", () => {
  let track = advance({}, [item({ status: "working" })], NOW).track;
  track = advance(track, [item({ status: "idle" })], NOW + MIN).track;
  assert.equal(track.t1.s, "finished");
  const focus = advance(track, [item({ status: "idle", focused: true })], NOW + 2 * MIN);
  assert.equal(focus.changed, false);
  assert.equal(focus.track.t1.s, "finished");
  assert.equal(focus.track.t1.at, NOW + MIN);
});

test("working again ends finished; blocked then idle is idle", () => {
  let track = advance({}, [item({ status: "done" })], NOW).track;
  track = advance(track, [item({ status: "working" })], NOW + MIN).track;
  assert.equal(track.t1.s, "working");
  assert.equal(track.t1.gen, 1);
  track = advance(track, [item({ status: "blocked" })], NOW + 2 * MIN).track;
  track = advance(track, [item({ status: "idle" })], NOW + 3 * MIN).track;
  assert.equal(track.t1.s, "idle");
  assert.equal(track.t1.gen, 3);
});

test("a raw error word is failed, whatever the agent status says", () => {
  const { track } = advance({}, [item({ status: "blocked", raw: "error" })], NOW);
  assert.equal(track.t1.s, "failed");
  const after = advance(track, [item({ status: "idle", raw: "idle" })], NOW + MIN).track;
  assert.equal(after.t1.s, "idle");
});

test("a turn that went up counts as a new finish, even with no working seen", () => {
  let track = advance({}, [item({ status: "idle", turn: 3 })], NOW).track;
  assert.equal(track.t1.s, "idle");
  track = advance(track, [item({ status: "idle", turn: 4 })], NOW + MIN).track;
  assert.deepEqual(track.t1, { s: "finished", at: NOW + MIN, gen: 1, turn: 4 });
  // A second missed working phase is new news: gen and time move.
  track = advance(track, [item({ status: "idle", turn: 5 })], NOW + 2 * MIN).track;
  assert.deepEqual(track.t1, { s: "finished", at: NOW + 2 * MIN, gen: 2, turn: 5 });
  // While working, a turn change alone is stored without a new gen.
  track = advance(track, [item({ status: "working", turn: 5 })], NOW + 3 * MIN).track;
  const working = advance(track, [item({ status: "working", turn: 6 })], NOW + 4 * MIN).track;
  assert.equal(working.t1.gen, track.t1.gen);
  assert.equal(working.t1.turn, 6);
});

test("advance drops agents gone for more than 7 days and keeps newer ones", () => {
  const track = { old: { s: "idle", at: NOW - 8 * DAY, gen: 0, turn: null }, recent: { s: "finished", at: NOW - DAY, gen: 2, turn: null } };
  const next = advance(track, [], NOW);
  assert.equal(next.changed, true);
  assert.deepEqual(Object.keys(next.track), ["recent"]);
});

test("an agent unchanged for 8 days but seen now keeps its entry when missing for one tick", () => {
  let track = { t1: { s: "finished", at: NOW - 8 * DAY, gen: 3, turn: null } };
  track = advance(track, [item({ status: "idle" })], NOW).track;
  assert.equal(track.t1.s, "finished");
  const gone = advance(track, [], NOW + 1000);
  assert.equal(gone.track.t1.s, "finished");
  assert.equal(gone.track.t1.gen, 3);
});

test("advance drops an entry 7 days after the agent was last seen, not after its last change", () => {
  let track = advance({}, [item({ status: "done" })], NOW).track;
  for (let t = 1; t <= 10; t++) track = advance(track, [item({ status: "idle" })], NOW + t * DAY).track;
  assert.equal(advance(track, [], NOW + 16 * DAY).track.t1 !== undefined, true);
  assert.equal(advance(track, [], NOW + 10 * DAY + 7 * DAY + HOUR + 1).track.t1, undefined);
});

test("advance moves the last-seen time at most once an hour, so a steady agent does not write each tick", () => {
  const track = advance({}, [item({ status: "blocked" })], NOW).track;
  assert.equal(advance(track, [item({ status: "blocked" })], NOW + 30 * MIN).changed, false);
  const later = advance(track, [item({ status: "blocked" })], NOW + HOUR + MIN);
  assert.equal(later.changed, true);
  assert.equal(later.track.t1.seen, NOW + HOUR + MIN);
  assert.equal(advance(later.track, [item({ status: "blocked" })], NOW + HOUR + 2 * MIN).changed, false);
});

test("normalizeTrack keeps a numeric seen field", () => {
  assert.deepEqual(normalizeTrack({ a: { s: "idle", at: 5, gen: 0, turn: null, seen: 9 }, b: { s: "idle", at: 5, gen: 0, turn: null, seen: "x" } }), {
    a: { s: "idle", at: 5, gen: 0, turn: null, seen: 9 },
    b: { s: "idle", at: 5, gen: 0, turn: null },
  });
});

test("a raised turn after finished is a new finish: idle while watched, else finished", () => {
  const finished = { t1: { s: "finished", at: NOW, gen: 1, turn: 3 } };
  const watched = advance(finished, [item({ status: "idle", turn: 4, focused: true })], NOW + MIN).track;
  assert.equal(watched.t1.s, "idle");
  const away = advance(finished, [item({ status: "idle", turn: 4, focused: false })], NOW + MIN);
  assert.equal(away.track.t1.s, "finished");
  assert.equal(away.track.t1.gen, 2);
  assert.equal(advance(finished, [item({ status: "idle", turn: 3, focused: true })], NOW + MIN).track.t1.s, "finished");
});

test("normalizeTrack and normalizeHolds keep only well-formed entries", () => {
  assert.deepEqual(normalizeTrack(null), {});
  assert.deepEqual(normalizeTrack([1]), {});
  assert.deepEqual(normalizeTrack({ a: { s: "finished", at: 5, gen: 1, turn: 2 }, b: { s: "nope", at: 1, gen: 0 }, c: "x", __proto__x: 1 }), {
    a: { s: "finished", at: 5, gen: 1, turn: 2 },
  });
  assert.deepEqual(normalizeHolds({ a: { until: null, gen: 1 }, b: { until: 9, gen: 0 }, c: { until: "x", gen: 0 }, d: { gen: -1, until: null } }), {
    a: { until: null, gen: 1 },
    b: { until: 9, gen: 0 },
  });
});

test("tomorrow morning is 09:00 today before 09:00, else 09:00 the next day", () => {
  assert.equal(snoozeUntil("tomorrow", new Date(2030, 0, 2, 0, 30).getTime()), new Date(2030, 0, 2, 9, 0).getTime());
  assert.equal(snoozeUntil("tomorrow", new Date(2030, 0, 2, 8, 59).getTime()), new Date(2030, 0, 2, 9, 0).getTime());
  assert.equal(snoozeUntil("tomorrow", new Date(2030, 0, 2, 9, 0).getTime()), new Date(2030, 0, 3, 9, 0).getTime());
});

test("snoozeUntil gives the preset times", () => {
  assert.equal(snoozeUntil("hour", NOW), NOW + HOUR);
  assert.equal(snoozeUntil("hours", NOW), NOW + 3 * HOUR);
  assert.equal(snoozeUntil("tomorrow", NOW), new Date(2030, 0, 3, 9, 0, 0, 0).getTime());
  assert.equal(snoozeUntil("change", NOW), null);
  assert.equal(snoozeUntil("other", NOW), undefined);
  assert.deepEqual(
    SNOOZES.map((s) => s.id),
    ["hour", "hours", "tomorrow", "change"],
  );
});

test("a hold is active until the time passes or the agent changes", () => {
  const entry = { s: "finished", at: NOW, gen: 2, turn: null };
  assert.equal(holdActive({ until: null, gen: 2 }, entry, NOW), true);
  assert.equal(holdActive({ until: NOW + MIN, gen: 2 }, entry, NOW), true);
  assert.equal(holdActive({ until: NOW, gen: 2 }, entry, NOW), false);
  assert.equal(holdActive({ until: null, gen: 1 }, entry, NOW), false);
  assert.equal(holdActive(undefined, entry, NOW), false);
  assert.equal(holdActive({ until: null, gen: 2 }, undefined, NOW), false);
});

test("snoozeHold stores the agent's gen; reopenHold removes the hold", () => {
  const track = { t1: { s: "waiting", at: NOW, gen: 4, turn: null } };
  const holds = snoozeHold({}, track, "t1", "hour", NOW);
  assert.deepEqual(holds, { t1: { until: NOW + HOUR, gen: 4 } });
  assert.equal(snoozeHold({}, track, "t9", "hour", NOW), null);
  assert.equal(snoozeHold({}, track, "t1", "other", NOW), null);
  assert.deepEqual(reopenHold(holds, "t1"), {});
  assert.equal(reopenHold(holds, "t9"), null);
});

test("pruneHolds drops ended holds and keeps live ones", () => {
  const track = { a: { s: "finished", at: NOW, gen: 1, turn: null }, b: { s: "waiting", at: NOW, gen: 3, turn: null }, c: { s: "failed", at: NOW, gen: 0, turn: null } };
  const holds = { a: { until: null, gen: 1 }, b: { until: null, gen: 2 }, c: { until: NOW - 1, gen: 0 }, gone: { until: null, gen: 0 } };
  const next = pruneHolds(holds, track, NOW);
  assert.equal(next.changed, true);
  assert.deepEqual(next.holds, { a: { until: null, gen: 1 } });
  const same = pruneHolds(next.holds, track, NOW);
  assert.equal(same.changed, false);
});

test("boardItems names rows by space and tab, or by the agent's title", () => {
  const rows = boardItems(
    [agent(), agent({ address: "t2", pane: "p2", tab_name: "fix login", title: "✦ Working" }), agent({ address: "t3", pane: "p3", title: "⠋ - Example task" })],
    [{ address: "t1", state: "live", status: "idle", turn: 2 }],
    [],
  );
  assert.deepEqual(
    rows.map((r) => [r.address, r.space, r.detail, r.pane, r.peek, r.raw, r.turn]),
    [
      ["t1", "example-repo", "Example title", "p1", false, "idle", 2],
      ["t2", "example-repo", "fix login", "p2", false, null, null],
      ["t3", "example-repo", "Example task", "p3", false, null, null],
    ],
  );
});

test("boardItems adds failed terminals that have no pane, in Herdr's spaces only", () => {
  const rows = boardItems(
    [agent()],
    [
      { address: "t5", state: "live", status: "error", parent: "t1", name: "helper", labels: {} },
      { address: "t6", state: "live", status: "error", labels: { "herdr.space": "s2" }, template: "reviewer" },
      { address: "t7", state: "live", status: "error", labels: {} },
      { address: "t8", state: "finished", status: "error", labels: { "herdr.space": "s2" } },
      { address: "t9", state: "live", status: "idle", parent: "t1" },
    ],
    [{ id: "s2", name: "other-repo" }],
  );
  assert.deepEqual(
    rows.map((r) => [r.address, r.space, r.detail, r.peek, r.status, r.raw, r.nested]),
    [
      ["t1", "example-repo", "Example title", false, "idle", null, null],
      ["t5", "example-repo", "helper", true, "idle", "error", "t1"],
      ["t6", "other-repo", "reviewer", true, "idle", "error", null],
      ["t9", "example-repo", "t9", true, "idle", "idle", "t1"],
    ],
  );
});

test("a paneless failed sub-agent of a listed agent is nested", () => {
  const rows = boardItems(
    [agent()],
    [
      { address: "t5", state: "live", status: "error", parent: "t1", name: "helper" },
      { address: "t6", state: "live", status: "blocked", parent: "t1", name: "asker" },
      { address: "t7", state: "live", status: "working", parent: "t1", name: "worker" },
    ],
    [],
  );
  assert.deepEqual(
    rows.slice(1).map((r) => [r.address, r.status, r.raw, r.nested, r.pane]),
    [
      ["t5", "idle", "error", "t1", null],
      ["t6", "blocked", "blocked", "t1", null],
      ["t7", "working", "working", "t1", null],
    ],
  );
});

test("a paneless failed terminal with only a space label keeps its own row", () => {
  const rows = boardItems([agent()], [{ address: "t6", state: "live", status: "error", labels: { "herdr.space": "s2" }, name: "solo" }], [{ id: "s2", name: "other-repo" }]);
  assert.equal(rows[1].address, "t6");
  assert.equal(rows[1].nested, null);
});

test("a kept sub-agent is nested and has no row of its own", () => {
  const rows = boardItems(
    [agent(), agent({ address: "t2", pane: "p2", title: "Helper work", app: "claude-code" })],
    [{ address: "t2", state: "live", status: "working", parent: "t1" }],
    [],
  );
  assert.equal(rows[0].nested, null);
  assert.equal(rows[0].app, "example");
  assert.equal(rows[1].nested, "t1");
  const track = { t1: { s: "idle", at: NOW, gen: 0, turn: null }, t2: { s: "working", at: NOW, gen: 0, turn: null } };
  const s = buildSections(rows, track, {}, NOW);
  assert.deepEqual(s.idle.map((r) => r.address), ["t1"]);
  assert.deepEqual(s.working, []);
  assert.deepEqual(s.idle[0].kids, [{ address: "t2", name: "Helper work", word: "working" }]);
});

const family = () => {
  const rows = boardItems(
    [agent(), agent({ address: "t2", pane: "p2", title: "Helper work", app: "claude-code" })],
    [
      { address: "t3", state: "live", status: "blocked", parent: "t1", name: "asker" },
      { address: "t2", state: "live", status: "blocked", parent: "t1" },
    ],
    [],
  );
  return rows;
};

test("a sub-agent of a sub-agent is a kid of the top agent and can raise it", () => {
  const rows = boardItems(
    [agent(), agent({ address: "t2", pane: "p2" }), agent({ address: "t3", pane: "p3", status: "blocked" })],
    [
      { address: "t1", state: "live" },
      { address: "t2", state: "live", parent: "t1" },
      { address: "t3", state: "live", parent: "t2" },
      { address: "t4", state: "live", status: "blocked", parent: "t3", name: "deep" },
    ],
    [],
  );
  assert.deepEqual(rows.map((r) => [r.address, r.nested]), [["t1", null], ["t2", "t1"], ["t3", "t1"], ["t4", "t1"]]);
  const track = {
    t1: { s: "working", at: NOW - HOUR, gen: 0, turn: null },
    t2: { s: "working", at: NOW, gen: 0, turn: null },
    t3: { s: "waiting", at: NOW - 2 * MIN, gen: 0, turn: null },
    t4: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
  };
  const s = buildSections(rows, track, {}, NOW);
  assert.deepEqual(s.waiting.map((r) => [r.address, r.urgent?.address, r.kids.map((k) => k.address)]), [["t1", "t3", ["t2", "t3", "t4"]]]);
});

test("a paneless sub-agent of a paneless sub-agent is a kid of the top agent", () => {
  const rows = boardItems(
    [agent()],
    [
      { address: "t2", state: "live", status: "working", parent: "t1" },
      { address: "t3", state: "live", status: "blocked", parent: "t2" },
    ],
    [],
  );
  assert.deepEqual(rows.map((r) => [r.address, r.nested, r.space]), [["t1", null, "example-repo"], ["t2", "t1", "example-repo"], ["t3", "t1", "example-repo"]]);
});

test("agents whose parents form a loop stay on the board as top-level rows", () => {
  const rows = boardItems(
    [agent(), agent({ address: "t2", pane: "p2", status: "blocked" })],
    [
      { address: "t1", state: "live", parent: "t2" },
      { address: "t2", state: "live", parent: "t1" },
    ],
    [],
  );
  assert.deepEqual(rows.map((r) => [r.address, r.nested]), [["t1", null], ["t2", null]]);
});

test("a waiting kid raises a working parent to waiting with the kid's since", () => {
  const rows = family();
  const track = {
    t1: { s: "working", at: NOW - HOUR, gen: 0, turn: null },
    t2: { s: "waiting", at: NOW - 5 * MIN, gen: 0, turn: null },
    t3: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
  };
  const s = buildSections(rows, track, {}, NOW);
  assert.deepEqual(s.working, []);
  assert.equal(s.waiting.length, 1);
  const [row] = s.waiting;
  assert.equal(row.address, "t1");
  assert.equal(row.kind, "waiting");
  assert.equal(row.since, NOW - MIN);
  assert.deepEqual(row.urgent, { address: "t3", pane: null, peek: true });
  assert.equal(row.read, "t3");
  assert.equal(row.claude, false);
});

test("a failed kid raises a parent only when no kid waits", () => {
  const rows = family();
  const track = {
    t1: { s: "idle", at: NOW, gen: 0, turn: null },
    t2: { s: "failed", at: NOW - MIN, gen: 0, turn: null },
    t3: { s: "waiting", at: NOW, gen: 0, turn: null },
  };
  assert.equal(buildSections(rows, track, {}, NOW).waiting[0].urgent.address, "t3");
  track.t3 = { s: "working", at: NOW, gen: 0, turn: null };
  const s = buildSections(rows, track, {}, NOW);
  assert.equal(s.failed[0].urgent.address, "t2");
  assert.equal(s.failed[0].claude, true);
  track.t1 = { s: "waiting", at: NOW, gen: 0, turn: null };
  assert.equal(buildSections(rows, track, {}, NOW).waiting[0].urgent, null);
});

test("a snoozed kid does not raise its parent and puts the row in Snoozed", () => {
  const rows = family();
  const track = {
    t1: { s: "working", at: NOW, gen: 0, turn: null },
    t2: { s: "waiting", at: NOW - MIN, gen: 2, turn: null },
    t3: { s: "working", at: NOW, gen: 0, turn: null },
  };
  const s = buildSections(rows, track, { t2: { until: NOW + HOUR, gen: 2 } }, NOW);
  assert.deepEqual(s.working, []);
  assert.deepEqual(s.waiting, []);
  assert.deepEqual(
    s.snoozed.map((r) => [r.address, r.kind, r.since, r.urgent, r.until]),
    [["t1", "waiting", NOW - MIN, null, NOW + HOUR]],
  );
  assert.equal(holdTarget(s.snoozed[0]), "t2");
});

test("Reopen on a row that a snoozed kid holds raises the parent again", () => {
  const rows = family();
  const track = {
    t1: { s: "finished", at: NOW - 10 * MIN, gen: 0, turn: null },
    t2: { s: "failed", at: NOW - MIN, gen: 1, turn: null },
    t3: { s: "working", at: NOW, gen: 0, turn: null },
  };
  const holds = snoozeHold({}, track, "t2", "change", NOW);
  const held = buildSections(rows, track, holds, NOW);
  assert.deepEqual(held.finished, []);
  assert.deepEqual(held.snoozed.map((r) => [r.address, r.kind, r.until]), [["t1", "failed", null]]);
  const back = buildSections(rows, track, reopenHold(holds, holdTarget(held.snoozed[0])), NOW);
  assert.deepEqual(back.snoozed, []);
  assert.deepEqual(back.failed.map((r) => [r.address, r.urgent?.address]), [["t1", "t2"]]);
});

test("a kid hold that would not raise the parent leaves the row in its own section", () => {
  const rows = family();
  const track = {
    t1: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
    t2: { s: "waiting", at: NOW - MIN, gen: 2, turn: null },
    t3: { s: "working", at: NOW, gen: 0, turn: null },
  };
  const holds = { t2: { until: null, gen: 2 } };
  assert.deepEqual(buildSections(rows, track, holds, NOW).waiting.map((r) => [r.address, r.urgent]), [["t1", null]]);
  track.t1 = { s: "failed", at: NOW - MIN, gen: 0, turn: null };
  track.t2 = { s: "failed", at: NOW - MIN, gen: 2, turn: null };
  const s = buildSections(rows, track, holds, NOW);
  assert.deepEqual(s.snoozed, []);
  assert.deepEqual(s.failed.map((r) => [r.address, r.urgent]), [["t1", null]]);
});

test("a parent hold does not hide a waiting kid", () => {
  const rows = family();
  const track = {
    t1: { s: "finished", at: NOW - 10 * MIN, gen: 1, turn: null },
    t2: { s: "working", at: NOW, gen: 0, turn: null },
    t3: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
  };
  const holds = { t1: { until: null, gen: 1 } };
  const s = buildSections(rows, track, holds, NOW);
  assert.deepEqual(s.snoozed, []);
  assert.deepEqual(s.waiting.map((r) => [r.address, r.urgent?.address, r.until]), [["t1", "t3", undefined]]);
  assert.equal(holdTarget(s.waiting[0]), "t3");
  track.t3 = { s: "working", at: NOW, gen: 1, turn: null };
  const lowered = buildSections(rows, track, holds, NOW);
  assert.deepEqual(lowered.snoozed.map((r) => [r.address, r.kind, r.urgent]), [["t1", "finished", null]]);
  assert.equal(holdTarget(lowered.snoozed[0]), "t1");
});

test("a waiting kid raises a failed parent", () => {
  const rows = family();
  const track = {
    t1: { s: "failed", at: NOW - 10 * MIN, gen: 0, turn: null },
    t2: { s: "working", at: NOW, gen: 0, turn: null },
    t3: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
  };
  const s = buildSections(rows, track, {}, NOW);
  assert.deepEqual(s.failed, []);
  assert.deepEqual(s.waiting.map((r) => [r.address, r.kind, r.since, r.urgent?.address]), [["t1", "waiting", NOW - MIN, "t3"]]);
  track.t3 = { s: "failed", at: NOW - MIN, gen: 0, turn: null };
  const own = buildSections(rows, track, {}, NOW);
  assert.deepEqual(own.failed.map((r) => [r.address, r.since, r.urgent]), [["t1", NOW - 10 * MIN, null]]);
});

test("kids carry status words", () => {
  const rows = boardItems(
    [agent()],
    [1, 2, 3, 4, 5].map((n) => ({ address: `k${n}`, state: "live", status: "idle", parent: "t1", name: `kid${n}` })),
    [],
  );
  const track = { t1: { s: "idle", at: NOW, gen: 0, turn: null } };
  const kinds = ["waiting", "failed", "finished", "working", "idle"];
  kinds.forEach((s, i) => { track[`k${i + 1}`] = { s, at: NOW, gen: 0, turn: null }; });
  const [row] = buildSections(rows, track, {}, NOW).waiting;
  assert.deepEqual(row.kids.map((k) => k.word), ["waiting", "failed", "done", "working", "idle"]);
  assert.deepEqual(row.kids[0], { address: "k1", name: "kid1", word: "waiting" });
});

test("rows carry read and claude", () => {
  const rows = boardItems([agent({ app: "claude-code" }), agent({ address: "t2", pane: "p2" })], [], []);
  const track = { t1: { s: "idle", at: NOW, gen: 0, turn: null }, t2: { s: "idle", at: NOW, gen: 0, turn: null } };
  const s = buildSections(rows, track, {}, NOW);
  const byAddress = Object.fromEntries(s.idle.map((r) => [r.address, r]));
  assert.deepEqual([byAddress.t1.read, byAddress.t1.claude, byAddress.t1.urgent, byAddress.t1.kids], ["t1", true, null, []]);
  assert.deepEqual([byAddress.t2.read, byAddress.t2.claude], ["t2", false]);
});

test("buildSections groups, sorts newest first with pinned on top, and shelves snoozed rows", () => {
  const items = [
    { address: "a", status: "blocked", pinned: false },
    { address: "b", status: "blocked", pinned: true },
    { address: "c", status: "done", pinned: false },
    { address: "d", status: "done", pinned: false },
    { address: "e", status: "working", pinned: false },
    { address: "f", status: "idle", pinned: false },
    { address: "g", status: "idle", pinned: false },
  ];
  const track = {
    a: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
    b: { s: "waiting", at: NOW - HOUR, gen: 0, turn: null },
    c: { s: "finished", at: NOW - 2 * MIN, gen: 1, turn: null },
    d: { s: "finished", at: NOW - 3 * MIN, gen: 1, turn: null },
    e: { s: "working", at: NOW, gen: 0, turn: null },
    f: { s: "idle", at: NOW, gen: 0, turn: null },
    g: { s: "failed", at: NOW, gen: 0, turn: null },
  };
  const holds = { d: { until: null, gen: 1 }, a: { until: NOW - 1, gen: 0 } };
  const s = buildSections(items, track, holds, NOW);
  assert.deepEqual(s.waiting.map((r) => r.address), ["b", "a"]);
  assert.deepEqual(s.failed.map((r) => r.address), ["g"]);
  assert.deepEqual(s.finished.map((r) => r.address), ["c"]);
  assert.deepEqual(s.snoozed.map((r) => [r.address, r.kind, r.until]), [["d", "finished", null]]);
  assert.deepEqual(s.working.map((r) => r.address), ["e"]);
  assert.deepEqual(s.idle.map((r) => r.address), ["f"]);
  assert.deepEqual(s.older, []);
  assert.equal(s.waiting[0].since, NOW - HOUR);
});

test("buildSections moves finished rows older than OLDER_MS to older, and keeps the boundary in finished", () => {
  const items = ["a", "b", "c"].map((address) => ({ address, status: "idle", pinned: false }));
  const track = {
    a: { s: "finished", at: NOW - OLDER_MS, gen: 1, turn: null },
    b: { s: "finished", at: NOW - OLDER_MS - 1, gen: 1, turn: null },
    c: { s: "finished", at: NOW - 5 * HOUR, gen: 1, turn: null },
  };
  const s = buildSections(items, track, {}, NOW);
  assert.deepEqual(s.finished.map((r) => r.address), ["a"]);
  assert.deepEqual(s.older.map((r) => r.address), ["b", "c"]);
});

test("a snoozed older row goes to snoozed, and returns to older on reopen", () => {
  const items = [{ address: "a", status: "idle", pinned: false }];
  const track = { a: { s: "finished", at: NOW - 3 * HOUR, gen: 2, turn: null } };
  const held = buildSections(items, track, { a: { until: null, gen: 2 } }, NOW);
  assert.deepEqual(held.snoozed.map((r) => [r.address, r.kind]), [["a", "finished"]]);
  assert.deepEqual(held.older, []);
  const reopened = buildSections(items, track, {}, NOW);
  assert.deepEqual(reopened.older.map((r) => r.address), ["a"]);
});

test("untilLabel names the wake time", () => {
  assert.equal(untilLabel(null, NOW), "Until it changes");
  assert.equal(untilLabel(NOW + 8 * HOUR + 5 * MIN, NOW), "Until 18:05");
  assert.equal(untilLabel(new Date(2030, 0, 3, 9, 0).getTime(), NOW), "Until Thu 09:00");
});

test("wakeLabel gives the menu's wake time, or null", () => {
  assert.equal(wakeLabel(snoozeUntil("hour", NOW), NOW), "11:00");
  assert.equal(wakeLabel(snoozeUntil("tomorrow", NOW), NOW), "Thu 09:00");
  assert.equal(wakeLabel(snoozeUntil("change", NOW), NOW), null);
});

test("stateLabel names the state and its time", () => {
  assert.equal(stateLabel({ kind: "waiting", since: NOW - 4 * MIN }, NOW), "Waiting 4m");
  assert.equal(stateLabel({ kind: "failed", since: NOW - 2 * MIN }, NOW), "Failed 2m");
  assert.equal(stateLabel({ kind: "finished", since: NOW - 18 * MIN }, NOW), "18m ago");
  assert.equal(stateLabel({ kind: "working", since: NOW - 3 * MIN }, NOW), "3m");
  assert.equal(stateLabel({ kind: "finished", since: NOW - 18 * MIN, until: null }, NOW), "Until it changes");
});

test("holdTarget gives the address a snooze or a reopen acts on", () => {
  const urgent = { address: "kid", pane: null, peek: true };
  assert.equal(holdTarget({ address: "a", urgent: null }), "a");
  assert.equal(holdTarget({ address: "a", urgent }), "kid");
  assert.equal(holdTarget({ address: "a", urgent: null, until: null }), "a");
});

test("closeCommand closes the pane of a row, or ends a paneless terminal", () => {
  assert.deepEqual(closeCommand({ address: "a", pane: "p1", closes: { address: "a", pane: "p1" } }), { command: "pane.close", args: { pane: "p1" } });
  assert.deepEqual(closeCommand({ address: "a", pane: "p1", closes: { address: "kid", pane: null } }), { command: "terminal.kill", args: { terminal: "kid" } });
  assert.deepEqual(closeCommand({ address: "kid", pane: null }), { command: "terminal.kill", args: { terminal: "kid" } });
});

test("Close acts on the sub-agent that raised or snoozes a row, else on the row's own agent", () => {
  const rows = family();
  const track = {
    t1: { s: "working", at: NOW - HOUR, gen: 0, turn: null },
    t2: { s: "waiting", at: NOW - 5 * MIN, gen: 2, turn: null },
    t3: { s: "waiting", at: NOW - MIN, gen: 0, turn: null },
  };
  const raised = buildSections(rows, track, {}, NOW).waiting[0];
  assert.deepEqual(raised.closes, { address: "t3", pane: null });
  assert.deepEqual(closeCommand(raised), { command: "terminal.kill", args: { terminal: "t3" } });

  track.t3 = { s: "working", at: NOW, gen: 0, turn: null };
  const snoozed = buildSections(rows, track, { t2: { until: NOW + HOUR, gen: 2 } }, NOW).snoozed[0];
  assert.deepEqual(snoozed.closes, { address: "t2", pane: "p2" });
  assert.deepEqual(closeCommand(snoozed), { command: "pane.close", args: { pane: "p2" } });

  track.t1 = { s: "finished", at: NOW - MIN, gen: 0, turn: null };
  track.t2 = { s: "working", at: NOW, gen: 2, turn: null };
  const own = buildSections(rows, track, {}, NOW).finished[0];
  assert.deepEqual(own.closes, { address: "t1", pane: "p1" });
  assert.deepEqual(closeCommand(own), { command: "pane.close", args: { pane: "p1" } });
});

test("boardSummary joins the parts that apply", () => {
  assert.equal(boardSummary(2, 38 * MIN), "2 working · waited on you 38m");
  assert.equal(boardSummary(0, 38 * MIN), "waited on you 38m");
  assert.equal(boardSummary(3, 0), "3 working");
  assert.equal(boardSummary(0, 0), "");
});

test("duration uses the largest unit", () => {
  assert.equal(duration(30_000), "<1m");
  assert.equal(duration(5 * MIN), "5m");
  assert.equal(duration(2 * HOUR + 5 * MIN), "2h");
  assert.equal(duration(3 * DAY), "3d");
  assert.equal(duration(-5), "<1m");
});

test("cleanTitle drops a leading status glyph and keeps brackets", () => {
  assert.equal(cleanTitle("✦  Working"), "Working");
  assert.equal(cleanTitle("[ ! ] Example"), "Example");
  assert.equal(cleanTitle("[web] login"), "[web] login");
  assert.equal(cleanTitle(null), "");
});

test("cleanTitle keeps a leading emoji, as Herdr's agents list does", () => {
  assert.equal(cleanTitle("🔴 Example"), "🔴 Example");
  assert.equal(cleanTitle("❤️ Example"), "❤️ Example");
  assert.equal(cleanTitle("#️⃣ Example"), "#️⃣ Example");
});

test("cleanTitle drops the status marks ✋ and ⏳", () => {
  assert.equal(cleanTitle("✋ Example"), "Example");
  assert.equal(cleanTitle("⏳ Example"), "Example");
  assert.equal(cleanTitle("✋️ Example"), "Example");
});
