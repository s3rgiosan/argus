import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ALWAYS_ON, SWITCHABLE_MODS } from "../lib/argus-file.js";
import { hideDisabled } from "../mods/argus-toolbar/toolbar-logic.js";
import { DISABLED_KEY, POLL_MS, SETTLE_MS, blockResize, createModSwitch, disabledList, isModOff, offToast, touchesFile, waitAfter, withModSwitch } from "../lib/mod-switch.js";

const DIR = "/home/test/.config/herdr-app";

test("every mod in the repo is switchable or always on, and every switchable mod follows the switch", () => {
  const mods = readdirSync(new URL("../mods/", import.meta.url), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.deepEqual([...mods].sort(), [...SWITCHABLE_MODS, ...ALWAYS_ON].sort());
  for (const name of SWITCHABLE_MODS) {
    const main = readFileSync(new URL(`../mods/${name}/main.js`, import.meta.url), "utf8");
    assert.match(main, /createModSwitch\(/, name);
  }
});
const FILE = `${DIR}/argus.json`;

test("disabledList keeps Argus mod names in switch order", () => {
  assert.deepEqual(disabledList(["argus-tsk", "argus-agents", "argus-toolbar", 5, "other"]), ["argus-agents", "argus-tsk"]);
  assert.deepEqual(disabledList(null), []);
  assert.deepEqual(disabledList("argus-tsk"), []);
});

test("isModOff reads a shared-state value", () => {
  assert.equal(isModOff(["argus-space-groups"], "argus-space-groups"), true);
  assert.equal(isModOff(["argus-space-groups"], "argus-space-style"), false);
  assert.equal(isModOff(undefined, "argus-space-style"), false);
});

test("touchesFile and waitAfter: the file, the folder or an empty batch", () => {
  assert.equal(touchesFile([FILE], DIR, "argus.json"), true);
  assert.equal(touchesFile([`${DIR}/`], DIR, "argus.json"), true);
  assert.equal(touchesFile([], DIR, "argus.json"), true);
  assert.equal(touchesFile([`${DIR}/keys.json`], DIR, "argus.json"), false);
  assert.equal(waitAfter([FILE], DIR, "argus.json"), SETTLE_MS);
  assert.equal(waitAfter([], DIR, "argus.json"), POLL_MS);
  assert.equal(waitAfter([`${DIR}/keys.json`], DIR, "argus.json"), 0);
});

test("withModSwitch turns a mod off and on, and keeps the other settings", () => {
  const off = withModSwitch('{"toolbar":{"display":"icons"}}', "argus-tsk", false);
  assert.deepEqual(JSON.parse(off.text), { toolbar: { display: "icons" }, mods: { disabled: ["argus-tsk"] } });
  assert.ok(off.text.endsWith("}\n"));
  const two = withModSwitch(off.text, "argus-agents", false);
  assert.deepEqual(JSON.parse(two.text).mods.disabled, ["argus-agents", "argus-tsk"]);
  const back = withModSwitch(two.text, "argus-agents", true);
  assert.deepEqual(JSON.parse(back.text).mods.disabled, ["argus-tsk"]);
  assert.deepEqual(JSON.parse(withModSwitch(back.text, "argus-tsk", true).text), { toolbar: { display: "icons" } });
});

test("withModSwitch starts a missing file and drops names that are not Argus mods", () => {
  assert.deepEqual(JSON.parse(withModSwitch(null, "argus-jobs", false).text), { mods: { disabled: ["argus-jobs"] } });
  const read = withModSwitch('{"mods":{"disabled":["argus-example","argus-toolbar","argus-tsk"]}}', "argus-jobs", false);
  assert.deepEqual(JSON.parse(read.text).mods.disabled, ["argus-jobs", "argus-tsk"]);
});

test("withModSwitch refuses text it cannot change", () => {
  assert.match(String(withModSwitch("{", "argus-tsk", false).error), /^argus\.json is not valid JSON/);
  assert.equal(withModSwitch("[]", "argus-tsk", false).error, "the file is not an object");
  assert.equal(withModSwitch('{"mods":[]}', "argus-tsk", false).error, "mods is not an object");
});

test("offToast names the mod and where to turn it on", () => {
  assert.deepEqual(offToast("Dev servers"), { title: "Dev servers is turned off", body: "Turn it on in Argus settings, under Mods.", level: "info" });
});

test("blockResize gives a size only when the block exists and differs", () => {
  const tree = { id: "root", children: [{ id: "argus-stay-awake", size: { px: 38 } }] };
  assert.equal(blockResize(tree, "argus-stay-awake", 0), 0);
  assert.equal(blockResize(tree, "argus-stay-awake", 38), null);
  assert.equal(blockResize(tree, "missing", 0), null);
  assert.equal(blockResize(null, "argus-stay-awake", 0), null);
});

/** A fake Herdr: the file text, shared state, and watches the test settles by hand. */
function fakeHost(text, sharedValue) {
  const host = {
    text,
    store: { [DISABLED_KEY]: sharedValue },
    writes: 0,
    watches: [],
    appHome: () => DIR,
    readTextFile: async () => host.text,
    watchFolder: () => {
      let settle;
      const watch = /** @type {any} */ (new Promise((resolve) => (settle = resolve)));
      watch.settle = settle;
      watch.cancel = () => settle([]);
      host.watches.push(watch);
      return watch;
    },
    shared: (key) => host.store[key],
    setShared: (key, value) => {
      host.store[key] = value;
      host.writes += 1;
    },
    checking: () => false,
  };
  return host;
}

function fakeCx() {
  const cx = {
    tasks: [],
    notified: 0,
    spawn: (body) => cx.tasks.push(body(cx)),
    sleep: () => Promise.resolve(),
    notify: () => (cx.notified += 1),
  };
  return cx;
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("createModSwitch starts from the shared state", () => {
  assert.equal(createModSwitch("argus-tsk", fakeHost(null, ["argus-tsk"])).off, true);
  assert.equal(createModSwitch("argus-tsk", fakeHost(null, undefined)).off, false);
});

test("createModSwitch follows the file: it calls off and on once per change", async () => {
  const host = fakeHost('{"mods":{"disabled":["argus-tsk"]}}', undefined);
  const cx = fakeCx();
  const sw = createModSwitch("argus-tsk", host);
  const calls = [];
  sw.follow(cx, { off: (_cx, off) => calls.push(["off", off]), list: (_cx, list) => calls.push(["list", list]) });
  await settle();
  assert.equal(sw.off, true);
  assert.deepEqual(host.store[DISABLED_KEY], ["argus-tsk"]);
  assert.deepEqual(calls, [["list", ["argus-tsk"]], ["off", true]]);

  // Another mod turns off: the list changes, this mod stays off.
  host.text = '{"mods":{"disabled":["argus-agents","argus-tsk"]}}';
  host.watches.at(-1).settle([FILE]);
  await settle();
  assert.deepEqual(sw.disabled, ["argus-agents", "argus-tsk"]);
  assert.deepEqual(calls.slice(2), [["list", ["argus-agents", "argus-tsk"]]]);

  // The same text again calls nothing.
  host.watches.at(-1).settle([FILE]);
  await settle();
  assert.equal(calls.length, 3);

  host.text = "{}";
  host.watches.at(-1).settle([FILE]);
  await settle();
  assert.equal(sw.off, false);
  assert.deepEqual(calls.slice(3), [["list", []], ["off", false]]);

  sw.stop();
  await settle();
  const count = host.watches.length;
  await settle();
  assert.equal(host.watches.length, count);
});

test("createModSwitch writes shared state only when it differs", async () => {
  const host = fakeHost('{"mods":{"disabled":["argus-tsk"]}}', ["argus-agents"]);
  const sw = createModSwitch("argus-agents", host);
  assert.equal(sw.off, true);
  const other = createModSwitch("argus-tsk", host);
  sw.follow(fakeCx());
  await settle();
  assert.equal(host.writes, 1);
  other.follow(fakeCx());
  await settle();
  assert.equal(host.writes, 1);
  assert.equal(sw.off, false);
  assert.equal(other.off, true);
  sw.stop();
  other.stop();
});

test("createModSwitch calls list on the first read when the list did not change, so the toolbar closes an open panel", async () => {
  const host = fakeHost('{"mods":{"disabled":["argus-tsk"]}}', ["argus-tsk"]);
  const sw = createModSwitch("argus-toolbar", host);
  const calls = [];
  sw.follow(fakeCx(), { list: (_cx, list) => calls.push(list), off: () => calls.push("off") });
  await settle();
  assert.deepEqual(calls, [["argus-tsk"]]);
  assert.equal(host.writes, 0);
  // A later read of a new text with the same list calls nothing.
  host.text = '{"mods":{"disabled":["argus-tsk"]},"toolbar":{}}';
  host.watches.at(-1).settle([FILE]);
  await settle();
  assert.equal(calls.length, 1);
  sw.stop();
});

test("the toolbar's first read hides a panel that shows a turned-off mod", async () => {
  const tree = { id: "root", children: [{ id: "argus-panel", hidden: false, children: [{ id: "argus-panels", active: "argus-tsk", children: [] }] }] };
  const ids = { panel: "argus-panel", stack: "argus-panels" };
  const host = fakeHost('{"mods":{"disabled":["argus-tsk"]}}', ["argus-tsk"]);
  const sw = createModSwitch("argus-toolbar", host);
  const commands = [];
  sw.follow(fakeCx(), { list: (_cx, list) => commands.push(...hideDisabled(tree, ids, list)) });
  await settle();
  assert.deepEqual(commands, [["layout.hide", { id: "argus-panel" }]]);
  sw.stop();
});

test("createModSwitch keeps the last list for text that gives no list", async () => {
  const host = fakeHost('{"mods":{"disabled":["argus-tsk","argus-agents"]}}', undefined);
  const sw = createModSwitch("argus-tsk", host);
  sw.follow(fakeCx());
  await settle();
  assert.deepEqual(sw.disabled, ["argus-tsk", "argus-agents"]);
  for (const broken of ['{"mods":{"disabled":["argus-tsk"', "[]", '{"mods":[]}', '{"mods":{"disabled":"argus-tsk"}}', '{"mods":{"off":[]}}']) {
    host.text = broken;
    host.watches.at(-1).settle([FILE]);
    await settle();
    assert.deepEqual(sw.disabled, ["argus-tsk", "argus-agents"], broken);
    assert.equal(sw.off, true, broken);
  }
  // A bad name inside the list still applies the valid names.
  host.text = '{"mods":{"disabled":["argus-example","argus-tsk"]}}';
  host.watches.at(-1).settle([FILE]);
  await settle();
  assert.deepEqual(sw.disabled, ["argus-tsk"]);
  sw.stop();
});

test("createModSwitch: a file that is blank for a moment keeps the list; one that stays missing turns every mod on", async () => {
  const host = fakeHost('{"mods":{"disabled":["argus-tsk"]}}', undefined);
  let reads = 0;
  const read = host.readTextFile;
  host.readTextFile = async (path) => {
    reads += 1;
    const now = await read(path);
    // A save that leaves the file blank for one read only.
    if (host.blankOnce) {
      host.blankOnce = false;
      return "";
    }
    return now;
  };
  const sw = createModSwitch("argus-tsk", host);
  sw.follow(fakeCx());
  await settle();
  assert.equal(sw.off, true);

  host.blankOnce = true;
  host.text = '{"mods":{"disabled":["argus-tsk"]},"toolbar":{}}';
  const before = reads;
  host.watches.at(-1).settle([FILE]);
  await settle();
  assert.equal(reads, before + 2);
  assert.equal(sw.off, true);

  host.text = null;
  host.watches.at(-1).settle([FILE]);
  await settle();
  await settle();
  assert.equal(sw.off, false);
  assert.deepEqual(sw.disabled, []);
  sw.stop();
});

test("createModSwitch: a blank read, the same text, then one more blank read keep the list", async () => {
  const host = fakeHost('{"mods":{"disabled":["argus-tsk"]}}', undefined);
  const read = host.readTextFile;
  host.readTextFile = async (path) => {
    const now = await read(path);
    if (host.blankOnce) {
      host.blankOnce = false;
      return "";
    }
    return now;
  };
  const sw = createModSwitch("argus-tsk", host);
  const calls = [];
  sw.follow(fakeCx(), { off: (_cx, off) => calls.push(off) });
  await settle();
  assert.deepEqual(calls, [true]);

  // The full file, a blank file, the same full file, then a blank file again.
  for (let i = 0; i < 2; i++) {
    host.blankOnce = true;
    host.watches.at(-1).settle([FILE]);
    await settle();
    await settle();
    assert.equal(sw.off, true, `round ${i + 1}`);
  }
  assert.deepEqual(calls, [true]);
  sw.stop();
});

test("createModSwitch: a missing file at the start turns every mod on after the second read", async () => {
  const host = fakeHost(null, ["argus-tsk"]);
  const sw = createModSwitch("argus-tsk", host);
  assert.equal(sw.off, true);
  sw.follow(fakeCx());
  await settle();
  await settle();
  assert.equal(sw.off, false);
  sw.stop();
});

test("createModSwitch keeps the last state when the file cannot be read", async () => {
  const host = fakeHost(null, ["argus-tsk"]);
  host.readTextFile = async () => {
    throw new Error("Text file exceeds 1 MiB");
  };
  const sw = createModSwitch("argus-tsk", host);
  sw.follow(fakeCx());
  await settle();
  assert.equal(sw.off, true);
  sw.stop();
});

test("createModSwitch does nothing under herdr-app check", () => {
  const host = fakeHost(null, undefined);
  host.checking = () => true;
  const cx = fakeCx();
  createModSwitch("argus-tsk", host).follow(cx);
  assert.equal(cx.tasks.length, 0);
});
