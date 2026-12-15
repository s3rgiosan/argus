import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./herdr-stubs.js";
import { FILES_MARKDOWN_FILES } from "../scripts/files-markdown.mjs";

const { argusOpenMarkdown } = await import("../lib/markdown-open.js");

/** A made-up Herdr with shared state, panes and focus; it records writes and commands. */
function fakeHerdr({ store = {}, panes = [], focus = { space: "s1", tab: "t1", pane: "p1", terminal: "1", cwd: "/home/test" } } = {}) {
  const herdr = {
    store: { ...store },
    writes: [],
    commands: [],
    shared: (key) => herdr.store[key],
    setShared: (key, value) => {
      herdr.writes.push([key, value]);
      herdr.store[key] = value;
      return null;
    },
    panes: () => panes,
    focused: () => focus,
    run: (name, args) => {
      herdr.commands.push([name, args]);
      return null;
    },
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

test("argusOpenMarkdown: opens a preview beside the focused pane and gives the focus back", () => {
  const herdr = fakeHerdr({ panes: [{ pane: "p1", terminal: "1", tab: "t1" }] });
  assert.equal(argusOpenMarkdown("/home/test/plan.md", null), true);
  assert.deepEqual(herdr.writes, [["argus-markdown.files", { t1: "/home/test/plan.md" }]]);
  assert.deepEqual(herdr.commands, [
    ["pane.split", { pane: "p1", direction: "right", mod: "argus-markdown", props: { tab: "t1" } }],
    ["pane.focus", { pane: "p1" }],
  ]);
});

test("argusOpenMarkdown: with no focused pane, the focus goes back to the focused terminal", () => {
  const herdr = fakeHerdr({
    panes: [{ pane: "p1", terminal: "1", tab: "t1" }],
    focus: { space: "s1", tab: "t1", pane: null, terminal: "7", cwd: "/home/test" },
  });
  assert.equal(argusOpenMarkdown("/home/test/plan.md", null), true);
  assert.deepEqual(herdr.commands, [
    ["pane.split", { pane: "p1", direction: "right", mod: "argus-markdown", props: { tab: "t1" } }],
    ["pane.focus", { terminal: "7" }],
  ]);
});

test("argusOpenMarkdown: an open preview takes the file and the focus stays where it is", () => {
  const herdr = fakeHerdr({ panes: [{ pane: "p1", terminal: "1", tab: "t1" }, { pane: "p9", terminal: null, mod: "argus-markdown", tab: "t1" }] });
  assert.equal(argusOpenMarkdown("/home/test/plan.md", null), true);
  assert.deepEqual(herdr.writes, [["argus-markdown.files", { t1: "/home/test/plan.md" }]]);
  assert.deepEqual(herdr.commands, []);
});

test("argusOpenMarkdown: false, with no write, when the mod is off or the file is not the preview's", () => {
  for (const [path, on, store] of [
    ["/home/test/plan.md", null, { "argus.mods.disabled": ["argus-markdown"] }],
    ["/home/test/main.js", null, {}],
    ["/home/test/plan.md", "box", {}],
  ]) {
    const herdr = fakeHerdr({ store, panes: [{ pane: "p1", terminal: "1", tab: "t1" }] });
    assert.equal(argusOpenMarkdown(path, on), false, path);
    assert.deepEqual(herdr.writes, []);
    assert.deepEqual(herdr.commands, []);
  }
});

test("FILES_MARKDOWN_FILES: every lib file that markdown-open.js imports, directly or not", () => {
  const found = new Set();
  const visit = (name) => {
    if (found.has(name)) return;
    found.add(name);
    const source = readFileSync(new URL(`../lib/${name}`, import.meta.url), "utf8");
    for (const [, next] of source.matchAll(/from "\.\/([^"]+)"/g)) visit(next);
  };
  visit("markdown-open.js");
  assert.deepEqual(Object.keys(FILES_MARKDOWN_FILES).sort(), [...found].sort());
  for (const [name, from] of Object.entries(FILES_MARKDOWN_FILES)) assert.equal(from, `lib/${name}`);
});
