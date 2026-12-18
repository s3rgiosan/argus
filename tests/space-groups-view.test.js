import { test } from "node:test";
import assert from "node:assert/strict";
import "./herdr-stubs.js";

const { argusInit, argusSort, argusDropOnRow } = await import("../lib/space-groups-view.js");
const { KEY, ORDER_KEY } = await import("../lib/space-groups.js");

/** A made-up Herdr with one group "A" that holds the repos `r1`, `r2` and `r3`, and the spaces in `order`. */
function fakeHerdr(order, saved) {
  const herdr = {
    order,
    store: {
      [KEY]: { groups: [{ id: "A", name: "Example group" }], members: { r1: "A", r2: "A", r3: "A" } },
      [ORDER_KEY]: saved,
    },
    writes: 0,
    checking: () => false,
    shared: (key) => herdr.store[key],
    setShared: (key, value) => {
      herdr.writes++;
      herdr.store[key] = value;
    },
    spaces: () => herdr.order.map((id) => ({ id, machine: null })),
    machines: () => [{ name: null, layout: "ready" }],
    appHome: () => "/home/test/.config/herdr-app",
    readTextFile: async () => null,
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

/** A sidebar view after `argusInit`, with the timers it started. */
function sidebar() {
  const timers = [];
  const view = { pressed: null, over: null };
  argusInit(view, { spawn: () => {}, timer: { every: (_ms, fn) => timers.push(fn), after: () => {} } }, "argus-sheet-side");
  return { view, tick: () => timers.forEach((fn) => fn({})) };
}

/** One sort, as the sidebar runs it on a render, with git info known for every space. */
function sort(view, herdr) {
  const sp = herdr.spaces();
  const out = sp.map((w) => ({ w: { ...w, name: w.id }, g: { repo: `r${w.id.slice(1)}` } }));
  return argusSort(view, out, sp, (w) => ({ repo: `r${w.id.slice(1)}` })).map((row) => row.w.id);
}

test("argusSort: a new sidebar puts the saved order back inside a group", () => {
  const herdr = fakeHerdr(["s1", "s2", "s3"], ["r3", "r1", "r2"]);
  const { view } = sidebar();
  assert.deepEqual(sort(view, herdr), ["s3", "s1", "s2"]);
});

test("argusSort: once Herdr's order settles, the sidebar follows Herdr's order", () => {
  const herdr = fakeHerdr(["s1", "s2", "s3"], ["r3", "r1", "r2"]);
  const { view } = sidebar();
  sort(view, herdr);
  herdr.order = ["s3", "s1", "s2"];
  assert.deepEqual(sort(view, herdr), ["s3", "s1", "s2"]);
  herdr.order = ["s1", "s3", "s2"];
  assert.deepEqual(sort(view, herdr), ["s1", "s3", "s2"]);
});

test("argusSort: a drop on a row stops the restore, so the drag stays", () => {
  const herdr = fakeHerdr(["s1", "s2", "s3"], ["r3", "r1", "r2"]);
  const { view } = sidebar();
  sort(view, herdr);
  argusDropOnRow(view, "s2", { id: "s1" });
  herdr.order = ["s2", "s1", "s3"];
  assert.deepEqual(sort(view, herdr), ["s2", "s1", "s3"]);
});

test("the save timer writes Herdr's order only after the restore, once per change", () => {
  const herdr = fakeHerdr(["s1", "s2", "s3"], ["r3", "r1", "r2"]);
  const { view, tick } = sidebar();
  sort(view, herdr);
  tick();
  assert.equal(herdr.writes, 0);
  herdr.order = ["s3", "s1", "s2"];
  sort(view, herdr);
  herdr.order = ["s1", "s3", "s2"];
  sort(view, herdr);
  tick();
  assert.deepEqual(herdr.store[ORDER_KEY], ["r1", "r3", "r2"]);
  tick();
  assert.equal(herdr.writes, 1);
});

test("the save timer starts from Herdr's order when nothing is saved", () => {
  const herdr = fakeHerdr(["s2", "s1"], undefined);
  const { view, tick } = sidebar();
  sort(view, herdr);
  tick();
  assert.deepEqual(herdr.store[ORDER_KEY], ["r2", "r1"]);
});
