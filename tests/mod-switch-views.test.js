import { test } from "node:test";
import assert from "node:assert/strict";
import { loadView } from "./herdr-stubs.js";

const DIR = "/home/test/.config/herdr-app";
const FILE = `${DIR}/argus.json`;
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A made-up Herdr: the argus.json text, shared state, the layout, and watches the test settles by hand. */
function fakeHerdr({ text = null, disabled, tree = { id: "root", children: [] }, overlay } = {}) {
  const herdr = {
    text,
    store: { "argus.mods.disabled": disabled },
    watches: [],
    commands: [],
    toasts: [],
    closed: [],
    appHome: () => DIR,
    home: () => "/home/test",
    checking: () => false,
    readTextFile: async (path) => (path === FILE ? herdr.text : null),
    watchFolder: () => {
      let settleWatch;
      const watch = /** @type {any} */ (new Promise((resolve) => (settleWatch = resolve)));
      watch.settle = settleWatch;
      watch.cancel = () => settleWatch([]);
      herdr.watches.push(watch);
      return watch;
    },
    shared: (key) => herdr.store[key],
    setShared: (key, value) => {
      herdr.store[key] = value;
    },
    layout: () => tree,
    props: () => (overlay ? { overlay } : {}),
    run: (name, args) => herdr.commands.push([name, args]),
    notify: (toast) => herdr.toasts.push(toast),
    closeOverlay: (id) => herdr.closed.push(id),
    theme: () => ({}),
    agents: () => [],
    exec: async () => ({ code: 0, stdout: "", stderr: "" }),
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

function fakeCx() {
  const cx = {
    spawn: (body) => body(cx),
    sleep: () => Promise.resolve(),
    notify: () => {},
    timer: { every: () => ({ cancel() {} }), after: () => ({ cancel() {} }) },
    focus_handle: () => ({ focus() {} }),
    stop_propagation() {},
  };
  return cx;
}

test("argus-stay-awake: ending keep-awake leaves the off switch running", async () => {
  const StayAwake = await loadView("argus-stay-awake");
  const herdr = fakeHerdr({ text: "{}", tree: { id: "root", children: [{ id: "argus-stay-awake", size: { px: 36 } }] } });
  const view = new StayAwake();
  const cx = fakeCx();
  view.init({}, cx);
  await settle();
  view.apply("on", cx);
  view.apply("off", cx);
  // The mod turns off in argus.json: the follower still reads it and empties the block.
  herdr.text = '{"mods":{"disabled":["argus-stay-awake"]}}';
  herdr.watches.at(-1).settle([FILE]);
  await settle();
  assert.equal(view.modSwitch.off, true);
  assert.deepEqual(herdr.commands.at(-1), ["layout.resize", { id: "argus-stay-awake", px: 0 }]);
  view.close();
});
