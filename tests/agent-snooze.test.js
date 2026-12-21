import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOLDS_KEY, TRACK_KEY, snoozedAgents } from "../lib/agent-holds.js";
import * as model from "../mods/argus-agents/model.js";
import * as copy from "../mods/argus-agents/agent-holds.js";
import { AgentSnoozeError, SNOOZE_FILES, addSheetSnoozeHook } from "../scripts/agent-list.mjs";

const NOW = 1_000_000;
const agent = (address, status) => ({ address, status, pinned: false });

test("the snooze keys are the argus-agents keys", () => {
  assert.equal(TRACK_KEY, "argus-agents.track");
  assert.equal(HOLDS_KEY, "argus-agents.holds");
});

test("argus-agents uses the lib hold readers", () => {
  // The copy is kept equal to lib by scripts/sync-lib.mjs --check.
  assert.equal(model.normalizeTrack, copy.normalizeTrack);
  assert.equal(model.normalizeHolds, copy.normalizeHolds);
  assert.equal(model.holdActive, copy.holdActive);
});

test("snoozedAgents shows a snoozed waiting or finished agent as idle", () => {
  const track = { a: { s: "waiting", at: 1, gen: 2, turn: null }, b: { s: "finished", at: 1, gen: 0, turn: null } };
  const holds = { a: { until: NOW + 1, gen: 2 }, b: { until: null, gen: 0 } };
  const list = [agent("a", "blocked"), agent("b", "done"), agent("c", "blocked")];
  const out = snoozedAgents(list, track, holds, NOW);
  assert.deepEqual(
    out.map((a) => a.status),
    ["idle", "idle", "blocked"],
  );
  assert.equal(out[2], list[2]);
});

test("snoozedAgents ends a snooze at its time, on a new generation, and when the live state changed", () => {
  const track = { a: { s: "waiting", at: 1, gen: 2, turn: null } };
  const list = [agent("a", "blocked")];
  assert.equal(snoozedAgents(list, track, { a: { until: NOW, gen: 2 } }, NOW)[0].status, "blocked");
  assert.equal(snoozedAgents(list, track, { a: { until: null, gen: 1 } }, NOW)[0].status, "blocked");
  // The overview did not see the change yet: the agent works again.
  assert.equal(snoozedAgents([agent("a", "working")], track, { a: { until: null, gen: 2 } }, NOW)[0].status, "working");
  const finished = { a: { s: "finished", at: 1, gen: 2, turn: null } };
  assert.equal(snoozedAgents(list, finished, { a: { until: null, gen: 2 } }, NOW)[0].status, "blocked");
});

test("snoozedAgents keeps a failed agent snoozed while it does not work", () => {
  const track = { a: { s: "failed", at: 1, gen: 0, turn: null } };
  assert.equal(snoozedAgents([agent("a", "blocked")], track, { a: { until: null, gen: 0 } }, NOW)[0].status, "idle");
  assert.equal(snoozedAgents([agent("a", "working")], track, { a: { until: null, gen: 0 } }, NOW)[0].status, "working");
});

test("snoozedAgents with no holds or bad values gives the list back", () => {
  const list = [agent("a", "blocked")];
  assert.equal(snoozedAgents(list, undefined, undefined, NOW), list);
  assert.equal(snoozedAgents(list, "x", [], NOW), list);
  assert.equal(snoozedAgents(list, {}, { a: { until: null, gen: 0 } }, NOW)[0].status, "blocked");
});

// The sidebar hook.

const SHEET = readFileSync(new URL("./fixtures/sheet-agents.txt", import.meta.url), "utf8");

test("SNOOZE_FILES: the lib files the snooze hook imports", () => {
  assert.deepEqual(SNOOZE_FILES, {
    "agent-snooze-view.js": "lib/agent-snooze-view.js",
    "agent-holds.js": "lib/agent-holds.js",
    "mod-switch.js": "lib/mod-switch.js",
    "argus-file.js": "lib/argus-file.js",
    "paths.js": "lib/paths.js",
    "values.js": "lib/values.js",
  });
});

test("addSheetSnoozeHook: imports the hook and passes the agents through it", () => {
  const out = addSheetSnoozeHook(SHEET);
  assert.match(out, /^import \{ argusSnoozed \} from "\.\/agent-snooze-view\.js";$/m);
  assert.match(out, /const list = argusSnoozed\(agents\(\)\)\.map\(agent => \{/);
  assert.doesNotMatch(out, /const list = agents\(\)\.map/);
});

test("addSheetSnoozeHook: refuses a list whose anchors changed", () => {
  assert.throws(() => addSheetSnoozeHook(SHEET.replace("const list = agents().map(agent => {", "const list = agents().filter(Boolean).map(agent => {")), AgentSnoozeError);
  assert.throws(() => addSheetSnoozeHook(SHEET.replace(/^import \{[^}]*\} from "herdr";$/m, "")), AgentSnoozeError);
});
