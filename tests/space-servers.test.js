import { test } from "node:test";
import assert from "node:assert/strict";
import { SERVERS_KEY, dotsShown, healthColor, healthTip, readSummary, sameSummary, serversSummary, spaceHealth, worstHealth } from "../lib/space-servers.js";

test("SERVERS_KEY starts with the mod that writes it", () => {
  assert.equal(SERVERS_KEY, "argus-dev-servers.spaces");
});

test("worstHealth: error, then down, then starting, then no web page, then ok", () => {
  assert.equal(worstHealth(["ok", "starting"]), "starting");
  assert.equal(worstHealth(["ok", "nopage"]), "nopage");
  assert.equal(worstHealth(["nopage", "starting"]), "starting");
  assert.equal(worstHealth(["ok", "down", "starting"]), "down");
  assert.equal(worstHealth(["down", "error", "ok"]), "error");
  assert.equal(worstHealth(["ok"]), "ok");
});

test("worstHealth: a stopped server or an unknown word counts for nothing", () => {
  assert.equal(worstHealth(["stopped", "ok"]), "ok");
  assert.equal(worstHealth(["stopped"]), null);
  assert.equal(worstHealth([]), null);
  assert.equal(worstHealth([undefined, "red"]), null);
});

const SPACES = [
  { id: "s1", machine: null, tabs: [{ id: "t1" }, { id: "t2" }] },
  { id: "s2", machine: null, tabs: [{ id: "t3" }] },
  { id: "s3", machine: null, tabs: [{ id: "t4" }] },
];

test("spaceHealth: one entry per space with a live server, the worst state of its servers", () => {
  const watchers = [
    { terminal: "a", tab: "t1" },
    { terminal: "b", tab: "t2" },
    { terminal: "c", tab: "t3" },
    { terminal: "d", tab: "t4" },
  ];
  const live = { a: { health: "ok" }, b: { health: "down" }, c: { health: "starting" }, d: { health: "stopped" } };
  assert.deepEqual(spaceHealth(SPACES, watchers, live), { s1: "down", s2: "starting" });
});

test("spaceHealth: a server not read yet, or in a tab of no known space, gives no dot", () => {
  const watchers = [{ terminal: "a", tab: "t1" }, { terminal: "x", tab: "gone" }];
  assert.deepEqual(spaceHealth(SPACES, watchers, { x: { health: "ok" } }), {});
  assert.deepEqual(spaceHealth(SPACES, [], {}), {});
  assert.deepEqual(spaceHealth(null, watchers, null), {});
});

test("readSummary keeps known space ids with a known state and drops the rest", () => {
  assert.deepEqual(readSummary({ s1: "ok", s2: "error", s3: "stopped", s4: 3, s5: "nopage" }), { s1: "ok", s2: "error", s5: "nopage" });
});

test("healthTip says what each dot means", () => {
  assert.equal(healthTip("ok"), "Dev server answers");
  assert.equal(healthTip("nopage"), "Running, no web page");
  assert.equal(healthTip("stopped"), null);
  assert.deepEqual(readSummary(null), {});
  assert.deepEqual(readSummary(["ok"]), {});
});

test("sameSummary compares the entries, whatever their order", () => {
  assert.equal(sameSummary({ s1: "ok", s2: "down" }, { s2: "down", s1: "ok" }), true);
  assert.equal(sameSummary({ s1: "ok" }, { s1: "down" }), false);
  assert.equal(sameSummary({ s1: "ok" }, { s1: "ok", s2: "ok" }), false);
  assert.equal(sameSummary({}, undefined), true);
  assert.equal(sameSummary({ s1: "ok" }, null), false);
});

test("healthColor takes the dev servers dot colors from the theme", () => {
  const t = { ansi1: "red", ansi2: "green", ansi3: "amber", ansi4: "blue", dim: "grey" };
  assert.equal(healthColor(t, "ok"), "green");
  assert.equal(healthColor(t, "down"), "amber");
  assert.equal(healthColor(t, "starting"), "grey");
  assert.equal(healthColor(t, "error"), "red");
  assert.equal(healthColor(t, "nopage"), "blue");
  assert.equal(healthColor(t, "stopped"), "grey");
});

test("serversSummary is empty while argus-dev-servers is off, so no stale dot stays", () => {
  const watchers = [{ terminal: "a", tab: "t1" }];
  const live = { a: { health: "ok" } };
  assert.deepEqual(serversSummary({ off: false, spaces: SPACES, watchers, live }), { s1: "ok" });
  assert.deepEqual(serversSummary({ off: true, spaces: SPACES, watchers, live }), {});
});

test("dotsShown is false while mods.disabled lists argus-dev-servers", () => {
  assert.equal(dotsShown(undefined), true);
  assert.equal(dotsShown([]), true);
  assert.equal(dotsShown(["argus-space-style"]), true);
  assert.equal(dotsShown(["argus-dev-servers"]), false);
});
