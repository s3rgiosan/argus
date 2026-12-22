import { test } from "node:test";
import assert from "node:assert/strict";
import { SEEN_KEY, createBrowserWatch, shownTab } from "../mods/argus-toolbar/browser-watch.js";

const DIR = "/home/test/.cache/ms-playwright/b";
const VIEW = "/app/mods/argus-browser/view.mjs";
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A made-up Herdr with agents t1 (pid 10, tab a) and t2 (pid 20, tab b); tab a is shown. */
function setup() {
  const world = { files: {}, owners: {}, ran: [], state: {}, tab: "a", execs: 0, lsofFails: false, programFails: false, program: "/opt/node", checking: false, batch: null };
  world.terminals = [10, 20].map((pid, i) => ({ address: `t${i + 1}`, state: "live", program: { agent: true }, foreground: { pid }, argv: ["agent"] }));
  world.panes = [{ pane: "p1", tab: "a", terminal: "t1", focused: true }, { pane: "p2", tab: "b", terminal: "t2" }];
  const host = {
    appHome: () => "/app",
    home: () => "/home/test",
    window: () => ({ platform: "linux" }),
    checking: () => world.checking,
    shared: (key) => world.state[key],
    setShared: (key, value) => (world.state[key] = value),
    terminals: () => world.terminals,
    panes: () => world.panes,
    focused: () => ({ pane: "p1", terminal: "t1", tab: "a" }),
    spaces: () => [{ active: true, tabs: ["a", "b"].map((id) => ({ id, active: id === world.tab })) }],
    readTextFile: async (path) => (path === VIEW ? (world.noViewer ? null : "x") : (world.files[path.slice(DIR.length + 1)] ?? null)),
    watchFolder: () => {
      let done;
      const promise = new Promise((resolve) => (done = resolve));
      world.batch = () => done([DIR]);
      return Object.assign(promise, { cancel: () => done([]) });
    },
    exec: async (command, args) => {
      world.execs++;
      if (command === "ls") return { code: 0, stdout: Object.keys(world.files).join("\n") };
      if (command === "ps") return { code: 0, stdout: "11 10\n21 20\n31 1\n" };
      if (world.lsofFails) throw new Error("timeout");
      if (args.includes("txt")) {
        if (world.programFails) throw new Error("timeout");
        return { code: 0, stdout: `p1\nn${world.program}\n` };
      }
      return { code: 1, stdout: args.filter((arg) => world.owners[arg]).map((arg) => `p${world.owners[arg]}\nn${arg}\n`).join("") };
    },
    run: (name, args) => {
      world.ran.push([name, args]);
      if (name !== "pane.split") return;
      const id = `v${world.panes.length}`;
      world.terminals = [...world.terminals, { address: id, state: "live", argv: ["sh", ...args.argv], foreground: { argv: args.argv, pid: 90 } }];
      world.panes = [...world.panes, { pane: id, tab: world.tab, terminal: id }];
    },
  };
  const cx = { spawn: (body) => void body(cx), sleep: () => tick(), notify() {} };
  world.add = (id, owner, text) => {
    world.files[`browser@${id}`] = text ?? JSON.stringify({ playwrightLib: "/pw/node_modules/playwright-core", endpoint: `/s/${id}`, browser: { guid: `browser@${id}`, browserName: "chromium" } });
    if (owner) world.owners[`/s/${id}`] = owner;
  };
  world.settle = async () => {
    for (let i = 0; i < 12; i++) await tick();
  };
  world.splits = () => world.ran.filter(([name]) => name === "pane.split").map(([, args]) => args);
  return { world, cx, watch: createBrowserWatch(host) };
}

test("a new browser opens beside its agent, gives the focus back and gets a name", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  watch.set(cx, true);
  await world.settle();
  assert.deepEqual(world.ran, [
    ["pane.split", { pane: "p1", direction: "right", argv: ["/opt/node", VIEW, "--agent", "t1", "--pid", "10", "--browser", "browser@a1"] }],
    ["pane.focus", { pane: "p1" }],
    ["pane.rename", { pane: "v2", name: "Browser" }],
  ]);
  assert.deepEqual(world.state[SEEN_KEY], [{ guid: "browser@a1", agent: "t1" }]);
  watch.stop();
});

test("ended, broken and foreign browsers open nothing", async () => {
  const { world, cx, watch } = setup();
  world.add("dead");
  world.add("foreign", 31);
  world.add("bad", 11, "null");
  watch.set(cx, true);
  await world.settle();
  assert.deepEqual(world.ran, []);
  watch.stop();
});

test("a half-written file and a failed lsof are read again", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11, "{");
  watch.set(cx, true);
  await world.settle();
  world.add("a1", 11);
  world.lsofFails = true;
  world.batch();
  await world.settle();
  assert.equal(world.splits().length, 0);
  // Nothing in the folder changes: the watcher looks again by itself.
  world.lsofFails = false;
  await world.settle();
  assert.equal(world.splits().length, 1);
  watch.stop();
});

test("a failed read of the browser's program is tried again", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  world.programFails = true;
  watch.set(cx, true);
  await world.settle();
  assert.equal(world.splits().length, 0);
  world.programFails = false;
  await world.settle();
  assert.equal(world.splits().length, 1);
  watch.stop();
});

test("a program that is not Node, a library that is not Playwright and a file with another browser's name open nothing", async () => {
  const { world, cx, watch } = setup();
  world.program = "/tmp/example-program";
  world.add("a1", 11);
  world.add("a2", 11, world.files["browser@a1"].replaceAll("a1", "a2").replace("/pw/node_modules/playwright-core", "/tmp/example.js"));
  world.add("a3", 11, world.files["browser@a1"]);
  watch.set(cx, true);
  await world.settle();
  assert.deepEqual(world.ran, []);
  watch.stop();
});

test("a browser that ends while it waits for its tab opens nothing", async () => {
  const { world, cx, watch } = setup();
  world.add("b1", 21);
  watch.set(cx, true);
  await world.settle();
  delete world.owners["/s/b1"];
  world.tab = "b";
  watch.shown(cx);
  await world.settle();
  assert.equal(world.splits().length, 0);
  watch.stop();
});

test("a waiting browser that another toolbar opened gets no second pane", async () => {
  const { world, cx, watch } = setup();
  world.add("b1", 21);
  watch.set(cx, true);
  await world.settle();
  world.state[SEEN_KEY] = [{ guid: "browser@b1", agent: "t2" }];
  world.tab = "b";
  watch.shown(cx);
  await world.settle();
  assert.equal(world.splits().length, 0);
  watch.stop();
});

test("off and on again: an open pane comes back, a pane the person closed does not", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  world.add("b1", 21);
  watch.set(cx, true);
  await world.settle();
  world.tab = "b";
  watch.shown(cx);
  await world.settle();
  assert.equal(world.splits().length, 2);
  // The person closes the pane of t2; the switch closes the one of t1.
  world.panes = world.panes.filter((pane) => pane.pane !== "v3");
  watch.set(cx, false);
  watch.closeViewers();
  world.panes = world.panes.slice(0, 2);
  world.tab = "a";
  watch.set(cx, true);
  await world.settle();
  world.tab = "b";
  watch.shown(cx);
  await world.settle();
  assert.deepEqual(world.splits().map((args) => args.pane), ["p1", "p2", "p1"]);
  watch.stop();
});

test("a closed viewer stays closed, and the next browser opens again", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  watch.set(cx, true);
  await world.settle();
  world.panes = world.panes.slice(0, 2);
  world.batch();
  await world.settle();
  assert.equal(world.splits().length, 1);
  world.add("a2", 11);
  world.batch();
  await world.settle();
  assert.equal(world.splits().length, 2);
  watch.stop();
});

test("an open viewer takes the agent's next browser itself", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  watch.set(cx, true);
  await world.settle();
  world.add("a2", 11);
  world.batch();
  await world.settle();
  assert.equal(world.splits().length, 1);
  assert.deepEqual(world.state[SEEN_KEY].map((entry) => entry.guid), ["browser@a1", "browser@a2"]);
  watch.stop();
});

test("two browsers of one agent open one viewer", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  world.add("a2", 11);
  watch.set(cx, true);
  await world.settle();
  assert.equal(world.splits().length, 1);
  watch.stop();
});

test("an agent in a hidden tab gets its pane when the tab shows, also after going back and forth", async () => {
  const { world, cx, watch } = setup();
  watch.set(cx, true);
  for (const tab of ["b", "a"]) {
    world.tab = tab;
    watch.shown(cx);
  }
  world.add("b1", 21);
  await world.settle();
  world.batch();
  await world.settle();
  assert.equal(world.splits().length, 0);
  world.tab = "b";
  watch.shown(cx);
  await world.settle();
  assert.deepEqual(world.splits().map((args) => args.pane), ["p2"]);
  watch.stop();
});

test("shownTab: a zoomed pane hides the tab's other panes", () => {
  const spaces = [{ active: true, tabs: [{ id: "a", active: true }] }];
  assert.equal(shownTab(spaces, [{ tab: "a" }]), "a");
  assert.equal(shownTab(spaces, [{ tab: "a", zoomed: true }]), null);
  assert.equal(shownTab([], []), null);
});

test("off, a check and a missing viewer mod start nothing; off closes the viewers", async () => {
  const { world, cx, watch } = setup();
  world.add("a1", 11);
  world.checking = true;
  watch.set(cx, true);
  world.checking = false;
  watch.set(cx, false);
  await world.settle();
  assert.equal(world.execs, 0);
  world.noViewer = true;
  watch.set(cx, true);
  await world.settle();
  assert.equal(world.splits().length, 0);
  world.noViewer = false;
  world.batch();
  await world.settle();
  assert.equal(world.splits().length, 1);
  watch.set(cx, false);
  watch.closeViewers();
  assert.deepEqual(world.ran.at(-1), ["pane.close", { pane: "v2" }]);
  world.add("a2", 11);
  await world.settle();
  assert.equal(world.splits().length, 1);
});
