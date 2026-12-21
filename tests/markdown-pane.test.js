import { test } from "node:test";
import assert from "node:assert/strict";
import { loadView } from "./herdr-stubs.js";
import { NOT_FOUND, diagramFile, splitDoc } from "../mods/argus-preview/preview.js";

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
    background: "#000000",
    zoom: 1,
    theme: () => ({ background: herdr.background }),
    settings: () => ({ zoom: herdr.zoom }),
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
    panes: () => [{ pane: "p9", terminal: null, mod: "argus-preview", tab: "t1", name: null }],
    run: (name, args) => herdr.commands.push([name, args]),
    home: () => "/home/test",
    platform: "macos",
    window: () => ({ platform: herdr.platform }),
    notices: [],
    notify: (notice) => herdr.notices.push(notice),
    // Set to make the opener exit with this code.
    openCode: 0,
    execs: [],
    // The input file of each mmdc run, in order.
    drawn: [],
    // No mmdc unless a test sets `draw`: every probe fails.
    exec: async (command, args = []) => {
      herdr.execs.push([command, args]);
      if (args.includes("--version")) {
        if (herdr.mmdc && command === "mmdc") return { code: 0, stdout: "11", stderr: "" };
        throw new Error("not found");
      }
      if (["mkdir", "/bin/sh", "rm", "find", "touch", "head", "mv"].includes(command)) return { code: 0, stdout: "", stderr: "" };
      if (["open", "xdg-open"].includes(command)) return { code: herdr.openCode, stdout: "", stderr: herdr.openCode === 0 ? "" : "No application knows how to open the file" };
      herdr.drawn.push(args[args.indexOf("-i") + 1]);
      await herdr.hold?.();
      if (herdr.failDraw) return { code: 1, stdout: "", stderr: "Parse error" };
      herdr.files[args[args.indexOf("-o") + 1]] = '<svg viewBox="0 0 400 200"></svg>';
      return { code: 0, stdout: "", stderr: "" };
    },
    writeTextFile: async (path, text) => {
      herdr.files[path] = text;
      return null;
    },
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

function fakeCx() {
  const cx = {
    clipboard: [],
    write_to_clipboard: (text) => cx.clipboard.push(text),
    spawn: (body) => body(cx),
    sleep: () => Promise.resolve(),
    notify: () => {},
    // Timers set with `after`; a test fires one by calling its `fn(cx)`.
    timers: [],
    timer: {
      every: () => ({ cancel() {} }),
      after: (ms, fn) => {
        const timer = { ms, fn, cancel() {} };
        cx.timers.push(timer);
        return timer;
      },
    },
    stop_propagation() {},
  };
  return cx;
}

/** The open watches of a folder. */
const watchesOf = (herdr, path) => herdr.watches.filter((watch) => watch.path === path && !watch.cancelled);

async function openPane(herdr) {
  const View = await loadView("argus-preview");
  const view = new View();
  const cx = fakeCx();
  view.init({}, cx);
  view.render(cx);
  await settle();
  return { view, cx };
}

test("pane loads the tab's file and names its pane", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  assert.ok(herdr.reads.includes(PLAN));
  assert.deepEqual(view.state, { kind: "doc", text: "# Plan" });
  assert.deepEqual(herdr.commands, [["pane.rename", { pane: "p9", name: "plan.md" }]]);
  view.close();
});

test("pane shows the file once a watch reports it", async () => {
  const herdr = fakeHerdr({ store: { "argus-preview.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  assert.deepEqual(view.state, { kind: "note", text: NOT_FOUND });
  herdr.files[PLAN] = "# Plan";
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  assert.deepEqual(view.state, { kind: "doc", text: "# Plan" });
  view.close();
});

test("a change in another file does not reload", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  const reads = herdr.reads.filter((path) => path === PLAN).length;
  watchesOf(herdr, "/home/test/docs")[0].settle(["/home/test/docs/other.md"]);
  await settle();
  assert.equal(herdr.reads.filter((path) => path === PLAN).length, reads);
  view.close();
});

test("pane switches file when the shared path changes", async () => {
  const next = "/home/test/next.md";
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan", [next]: "# Next" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  const old = watchesOf(herdr, "/home/test/docs")[0];
  herdr.store["argus-preview.files"] = { t1: next };
  view.render(cx);
  await settle();
  assert.equal(old.cancelled, true);
  assert.ok(herdr.reads.includes(next));
  assert.deepEqual(view.state, { kind: "doc", text: "# Next" });
  view.close();
});

test("a link to another Markdown file shows it in the same pane", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  view.openLink("../next.md#top", cx);
  assert.deepEqual(herdr.store["argus-preview.files"], { t1: "/home/test/next.md" });
  view.close();
});

test("pane does nothing while the mod is off", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } }, disabled: ["argus-preview"] });
  const { view } = await openPane(herdr);
  assert.equal(herdr.reads.includes(PLAN), false);
  assert.deepEqual(watchesOf(herdr, "/home/test/docs"), []);
  view.close();
});

test("a change reported under the resolved folder path reloads", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  herdr.files[PLAN] = "# Plan, step two";
  watchesOf(herdr, "/home/test/docs")[0].settle(["/private/home/test/docs/plan.md"]);
  await settle();
  assert.deepEqual(view.state, { kind: "doc", text: "# Plan, step two" });
  view.close();
});

test("each watch starts before the read it guards", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  const own = herdr.log.filter((entry) => entry.endsWith("/home/test/docs") || entry.endsWith(PLAN));
  assert.deepEqual(own.slice(0, 4), ["watch /home/test/docs", `read ${PLAN}`, "watch /home/test/docs", `read ${PLAN}`]);
  view.close();
});

test("an HTML file renders, and the source button switches to its source and back", async () => {
  const page = "/home/test/docs/draft.html";
  const herdr = fakeHerdr({ files: { [page]: "<p>Example title</p>" }, store: { "argus-preview.files": { t1: page } } });
  const { view, cx } = await openPane(herdr);
  assert.equal(view.kind.view, "html");
  assert.equal(view.copyTooltip(), "Copy HTML");
  assert.equal(view.source, false);
  view.toggleSource(cx);
  assert.equal(view.source, true);
  assert.ok(view.code, "the source view has an editor state");
  view.toggleSource(cx);
  assert.equal(view.source, false);
  view.close();
});

test("a new file shows rendered again, not its source", async () => {
  const page = "/home/test/docs/draft.html";
  const next = "/home/test/docs/next.html";
  const herdr = fakeHerdr({ files: { [page]: "<p>A</p>", [next]: "<p>B</p>" }, store: { "argus-preview.files": { t1: page } } });
  const { view, cx } = await openPane(herdr);
  view.toggleSource(cx);
  herdr.store["argus-preview.files"] = { t1: next };
  view.render(cx);
  await settle();
  assert.equal(view.source, false);
  view.close();
});

test("a data file shows in a code view that a reload keeps", async () => {
  const data = "/home/test/docs/data.json";
  const herdr = fakeHerdr({ files: { [data]: '{ "a": 1 }' }, store: { "argus-preview.files": { t1: data } } });
  const { view } = await openPane(herdr);
  assert.equal(view.kind.view, "code");
  assert.equal(view.copyTooltip(), "Copy JSON");
  const code = view.code;
  assert.ok(code);
  herdr.files[data] = '{ "a": 2 }';
  watchesOf(herdr, "/home/test/docs")[0].settle([data]);
  await settle();
  assert.deepEqual(view.state, { kind: "doc", text: '{ "a": 2 }' });
  assert.equal(view.code, code);
  view.close();
  assert.equal(view.code, null);
});

test("Mermaid fences outside Markdown are not drawn", async () => {
  const notes = "/home/test/docs/notes.txt";
  const herdr = fakeHerdr({ files: { [notes]: "```mermaid\ngraph A\n```\n" }, store: { "argus-preview.files": { t1: notes } } });
  herdr.mmdc = true;
  const { view } = await openPane(herdr);
  assert.equal(herdr.execs.some(([, args]) => args.includes("--version")), false);
  assert.deepEqual(herdr.drawn, []);
  view.close();
});

const DIAGRAMS = "# Plan\n\n```mermaid\ngraph TD\nA-->B\n```\n\nText\n\n```mermaid\ngraph LR\nC-->D\n```\n";
const drawExecs = (herdr) => herdr.execs.filter(([, args]) => args.includes("-o"));

test("the copy button copies the raw Markdown", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  view.copy(cx);
  assert.deepEqual(cx.clipboard, ["# Plan"]);
  assert.equal(view.copied, true);
  view.close();
});

test("the open button opens the file in the system's default app", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  view.openInApp(cx);
  await settle();
  assert.deepEqual(herdr.execs.filter(([command]) => command === "open"), [["open", [PLAN]]]);
  assert.deepEqual(herdr.notices, []);
  view.close();
});

test("the open button uses xdg-open on Linux", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.platform = "linux";
  const { view, cx } = await openPane(herdr);
  view.openInApp(cx);
  await settle();
  assert.deepEqual(herdr.execs.filter(([command]) => command === "xdg-open"), [["xdg-open", [PLAN]]]);
  view.close();
});

test("a failed open shows an error toast", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.openCode = 1;
  const { view, cx } = await openPane(herdr);
  view.openInApp(cx);
  await settle();
  assert.deepEqual(herdr.notices, [{ title: "Could not open plan.md", body: "No application knows how to open the file", level: "error" }]);
  view.close();
});

test("without mmdc the pane draws nothing", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view } = await openPane(herdr);
  assert.deepEqual(drawExecs(herdr), []);
  assert.equal(view.drawn.size, 0);
  assert.equal(view.mmdc, null);
  view.close();
});

test("with mmdc each diagram is drawn once", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  const { view } = await openPane(herdr);
  assert.equal(drawExecs(herdr).length, 2);
  assert.deepEqual([...view.drawn.values()].map((result) => result.kind), ["ready", "ready"]);
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  assert.equal(drawExecs(herdr).length, 2);
  view.close();
});

test("switching files stops drawing the old one", async () => {
  const next = "/home/test/next.md";
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS, [next]: "# Next" }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  let release;
  herdr.hold = () => new Promise((resolve) => (release = resolve));
  const { view, cx } = await openPane(herdr);
  assert.equal(drawExecs(herdr).length, 1);
  herdr.hold = null;
  herdr.store["argus-preview.files"] = { t1: next };
  view.render(cx);
  await settle();
  release();
  await settle();
  assert.equal(view.drawn.size, 0);
  assert.equal(drawExecs(herdr).length, 1);
  view.close();
});

const THREE = (b) => `\`\`\`mermaid\ngraph A\n\`\`\`\n\n\`\`\`mermaid\n${b}\n\`\`\`\n\n\`\`\`mermaid\ngraph C\n\`\`\`\n`;

test("a reload with one of three diagrams changed draws only that one", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: THREE("graph B") }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  const { view } = await openPane(herdr);
  assert.equal(drawExecs(herdr).length, 3);
  herdr.files[PLAN] = THREE("graph B2");
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  assert.equal(drawExecs(herdr).length, 4);
  view.close();
});

test("a reload stops the draw loop of the older text", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: THREE("graph B") }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  let release;
  herdr.hold = () => new Promise((resolve) => (release = resolve));
  const { view } = await openPane(herdr);
  assert.equal(drawExecs(herdr).length, 1);
  herdr.hold = null;
  herdr.files[PLAN] = "# Plan\n\n```mermaid\ngraph Z\n```\n";
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  release();
  await settle();
  // The held "graph A" run ends; "graph B" and "graph C" of the older text are not drawn.
  assert.equal(drawExecs(herdr).length, 2);
  view.close();
});

test("a theme switch draws the diagrams again in the new theme", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  const { view, cx } = await openPane(herdr);
  assert.ok(drawExecs(herdr).every(([, args]) => args[args.indexOf("-t") + 1] === "dark"));
  herdr.background = "#ffffff";
  view.render(cx);
  await settle();
  const light = drawExecs(herdr).filter(([, args]) => args[args.indexOf("-t") + 1] === "default");
  assert.equal(light.length, 2);
  const sources = splitDoc(DIAGRAMS).filter((part) => part.kind === "mermaid").map((part) => part.source);
  assert.deepEqual([...view.drawn.keys()].sort(), sources.map((source) => diagramFile(source, false)).sort());
  view.close();
});

const retryTimers = (cx) => cx.timers.filter((timer) => timer.ms === 60000);

test("without mmdc the pane asks again after a minute and draws once it is installed", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS }, store: { "argus-preview.files": { t1: PLAN } } });
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const { view, cx } = await openPane(herdr);
    assert.deepEqual(drawExecs(herdr), []);
    assert.equal(retryTimers(cx).length, 1);
    herdr.mmdc = true;
    clock += 60001;
    retryTimers(cx)[0].fn(cx);
    await settle();
    assert.equal(drawExecs(herdr).length, 2);
    assert.deepEqual([...view.drawn.values()].map((result) => result.kind), ["ready", "ready"]);
    view.close();
  } finally {
    Date.now = realNow;
  }
});

test("a pending mmdc retry does nothing after the pane stops", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS }, store: { "argus-preview.files": { t1: PLAN } } });
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const { view, cx } = await openPane(herdr);
    assert.equal(retryTimers(cx).length, 1);
    herdr.mmdc = true;
    clock += 60001;
    view.stop();
    retryTimers(cx)[0].fn(cx);
    await settle();
    assert.deepEqual(drawExecs(herdr), []);
    view.close();
  } finally {
    Date.now = realNow;
  }
});

test("a reload with no diagrams stops the older draw loop", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: THREE("graph B") }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  let release;
  herdr.hold = () => new Promise((resolve) => (release = resolve));
  const { view } = await openPane(herdr);
  assert.equal(drawExecs(herdr).length, 1);
  herdr.hold = null;
  herdr.files[PLAN] = "# Plan, no diagrams";
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  release();
  await settle();
  assert.equal(drawExecs(herdr).length, 1);
  view.close();
});

test("a theme switched away and back before the redraw runs still redraws on the next switch", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: DIAGRAMS }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  const { view, cx } = await openPane(herdr);
  herdr.background = "#ffffff";
  view.render(cx);
  herdr.background = "#000000";
  view.render(cx);
  await settle();
  const lightDraws = () => drawExecs(herdr).filter(([, args]) => args[args.indexOf("-t") + 1] === "default").length;
  assert.equal(lightDraws(), 0);
  herdr.background = "#ffffff";
  view.render(cx);
  await settle();
  assert.equal(lightDraws(), 2);
  view.close();
});

test("the diagram width follows the zoom and leaves out the padding and border", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.zoom = 2;
  const { view, cx } = await openPane(herdr);
  view.resized({ width: 832, height: 600 }, cx);
  assert.equal(view.diagramWidth(), 382);
  view.close();
});

test("the diagram width follows a zoom change that sends no size event", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "# Plan" }, store: { "argus-preview.files": { t1: PLAN } } });
  const { view, cx } = await openPane(herdr);
  view.resized({ width: 832, height: 600 }, cx);
  assert.equal(view.diagramWidth(), 798);
  herdr.zoom = 2;
  assert.equal(view.diagramWidth(), 382);
  view.close();
});

test("a failed diagram is drawn again on the next reload", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: THREE("graph B") }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  herdr.failDraw = true;
  const { view } = await openPane(herdr);
  assert.equal(drawExecs(herdr).length, 3);
  assert.deepEqual([...view.drawn.values()].map((result) => result.kind), ["failed", "failed", "failed"]);
  herdr.failDraw = false;
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  assert.equal(drawExecs(herdr).length, 6);
  assert.deepEqual([...view.drawn.values()].map((result) => result.kind), ["ready", "ready", "ready"]);
  view.close();
});

test("a failed diagram stays shown until the new drawing arrives", async () => {
  const herdr = fakeHerdr({ files: { [PLAN]: "```mermaid\ngraph A\n```\n" }, store: { "argus-preview.files": { t1: PLAN } } });
  herdr.mmdc = true;
  herdr.failDraw = true;
  const { view } = await openPane(herdr);
  const name = [...view.drawn.keys()][0];
  herdr.failDraw = false;
  let release;
  herdr.hold = () => new Promise((resolve) => (release = resolve));
  watchesOf(herdr, "/home/test/docs")[0].settle([PLAN]);
  await settle();
  assert.equal(view.drawn.get(name).kind, "failed");
  release();
  await settle();
  assert.equal(view.drawn.get(name).kind, "ready");
  view.close();
});
