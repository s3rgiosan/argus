import { test } from "node:test";
import assert from "node:assert/strict";
import { loadView } from "./herdr-stubs.js";
import { NOT_FOUND } from "../mods/argus-markdown/preview.js";

const DIR = "/home/test/.config/herdr-app";
const PLAN = "/home/test/docs/plan.md";
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** A made-up Herdr: files, shared state, panes, and folder watches the test settles by hand. */
function fakeHerdr({ files = {}, store = {}, disabled } = {}) {
  const herdr = {
    files: { ...files },
    store: { "argus.mods.disabled": disabled, ...store },
    reads: [],
    watches: [],
    // The order of the reads and watches of the shown file's folder.
    log: [],
    commands: [],
    appHome: () => DIR,
    checking: () => false,
    props: () => ({ tab: "t1" }),
    theme: () => ({}),
    readTextFile: async (path) => {
      herdr.reads.push(path);
      herdr.log.push(`read ${path}`);
      if (path === `${DIR}/argus.json`) return disabled ? JSON.stringify({ mods: { disabled } }) : null;
      return herdr.files[path] ?? null;
    },
    watchFolder: (path) => {
      let settleWatch;
      const watch = /** @type {any} */ (new Promise((resolve) => (settleWatch = resolve)));
      watch.path = path;
      herdr.log.push(`watch ${path}`);
      watch.cancelled = false;
      watch.settle = settleWatch;
      watch.cancel = () => {
        watch.cancelled = true;
        settleWatch([]);
      };
      herdr.watches.push(watch);
      return watch;
    },
    shared: (key) => herdr.store[key],
    setShared: (key, value) => {
      herdr.store[key] = value;
    },
    panes: () => [{ pane: "p9", terminal: null, mod: "argus-markdown", tab: "t1", name: null }],
    run: (name, args) => herdr.commands.push([name, args]),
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
    stop_propagation() {},
  };
  return cx;
}

/** The open watches of a folder. */
const watchesOf = (herdr, path) => herdr.watches.filter((watch) => watch.path === path && !watch.cancelled);

async function openPane(herdr) {
  const View = await loadView("argus-markdown");
  const view = new View();
  const cx = fakeCx();
  view.init({}, cx);
  view.render(cx);
  await settle();
  return { view, cx };
}

test("pane loads the tab's file and names its pane", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-markdown.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  assert.ok(herdr.reads.includes(PLAN));
  assert.deepEqual(view.state, { kind: "doc", text: "# Plan" });
  assert.deepEqual(herdr.commands, [["pane.rename", { pane: "p9", name: "plan.md" }]]);
  view.close();
});

test("pane shows the file once a watch reports it", async () => {
  const herdr = fakeHerdr({ store: { "argus-markdown.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  assert.deepEqual(view.state, { kind: "note", text: NOT_FOUND });
  herdr.files[PLAN] = "# Plan";
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  assert.deepEqual(view.state, { kind: "doc", text: "# Plan" });
  view.close();
});

test("a change in another file does not reload", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-markdown.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  const reads = herdr.reads.filter((path) => path === PLAN).length;
  watchesOf(herdr, "/home/test/docs")[0].settle(["/home/test/docs/other.md"]);
  await settle();
  assert.equal(herdr.reads.filter((path) => path === PLAN).length, reads);
  view.close();
});

test("pane switches file when the shared path changes", async () => {
  const next = "/home/test/next.md";
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan", [next]: "# Next" }, store: { "argus-markdown.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  const old = watchesOf(herdr, "/home/test/docs")[0];
  herdr.store["argus-markdown.files"] = { t1: next };
  view.render(cx);
  await settle();
  assert.equal(old.cancelled, true);
  assert.ok(herdr.reads.includes(next));
  assert.deepEqual(view.state, { kind: "doc", text: "# Next" });
  view.close();
});

test("a link to another Markdown file shows it in the same pane", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-markdown.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  view.openLink("../next.md#top", cx);
  assert.deepEqual(herdr.store["argus-markdown.files"], { t1: "/home/test/next.md" });
  view.close();
});

test("pane does nothing while the mod is off", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-markdown.files": { t1: PLAN } }, disabled: ["argus-markdown"] });
  const { view } = await openPane(herdr);
  assert.equal(herdr.reads.includes(PLAN), false);
  assert.deepEqual(watchesOf(herdr, "/home/test/docs"), []);
  view.close();
});

test("a change reported under the resolved folder path reloads", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-markdown.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  herdr.files[PLAN] = "# Plan, step two";
  watchesOf(herdr, "/home/test/docs")[0].settle(["/private/home/test/docs/plan.md"]);
  await settle();
  assert.deepEqual(view.state, { kind: "doc", text: "# Plan, step two" });
  view.close();
});

test("each watch starts before the read it guards", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-markdown.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  const own = herdr.log.filter((entry) => entry.endsWith("/home/test/docs") || entry.endsWith(PLAN));
  assert.deepEqual(own.slice(0, 4), ["watch /home/test/docs", `read ${PLAN}`, "watch /home/test/docs", `read ${PLAN}`]);
  view.close();
});
