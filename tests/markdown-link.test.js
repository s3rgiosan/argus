import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./herdr-stubs.js";

const { handleLink } = await import("../mods/argus-markdown/link.js");

/** A made-up Herdr with shared state and panes; it records writes and commands. */
function fakeHerdr({ store = {}, panes = [] } = {}) {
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
    run: (name, args) => {
      herdr.commands.push([name, args]);
      return null;
    },
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

const click = (source = {}) => ({
  link: { kind: "file", raw: "plan.md", path: "/home/test/plan.md" },
  source: { terminal: "1", machine: null, cwd: "/home/test", pane: "p1", tab: "t1", space: "s1", ...source },
});

test("opens a pane to the right when the tab has none", async () => {
  const herdr = fakeHerdr({ panes: [{ pane: "p1", terminal: "1", tab: "t1" }] });
  assert.equal(await handleLink(click()), "handled");
  assert.deepEqual(herdr.writes, [["argus-markdown.files", { t1: "/home/test/plan.md" }]]);
  assert.deepEqual(herdr.commands, [["pane.split", { pane: "p1", direction: "right", mod: "argus-markdown", props: { tab: "t1" } }]]);
});

test("focuses the tab's preview pane and changes its file", async () => {
  const herdr = fakeHerdr({
    store: { "argus-markdown.files": { t1: "/home/test/old.md" } },
    panes: [{ pane: "p1", terminal: "1", tab: "t1" }, { pane: "p9", terminal: null, mod: "argus-markdown", tab: "t1" }],
  });
  assert.equal(await handleLink(click()), "handled");
  assert.deepEqual(herdr.writes, [["argus-markdown.files", { t1: "/home/test/plan.md" }]]);
  assert.deepEqual(herdr.commands, [["pane.focus", { pane: "p9" }]]);
});

test("drops files of tabs without a preview pane", async () => {
  const herdr = fakeHerdr({
    store: { "argus-markdown.files": { t1: "/a.md", t7: "/b.md" } },
    panes: [{ pane: "p9", terminal: null, mod: "argus-markdown", tab: "t1" }, { pane: "p2", terminal: "2", tab: "t2" }],
  });
  assert.equal(await handleLink(click({ pane: "p2", tab: "t2" })), "handled");
  assert.deepEqual(herdr.writes, [["argus-markdown.files", { t1: "/a.md", t2: "/home/test/plan.md" }]]);
});

test("passes when the mod is off", async () => {
  const herdr = fakeHerdr({ store: { "argus.mods.disabled": ["argus-markdown"] } });
  assert.equal(await handleLink(click()), "pass");
  assert.deepEqual(herdr.writes, []);
  assert.deepEqual(herdr.commands, []);
});

test("passes for a remote terminal", async () => {
  const herdr = fakeHerdr();
  assert.equal(await handleLink(click({ machine: "box" })), "pass");
  assert.deepEqual(herdr.writes, []);
  assert.deepEqual(herdr.commands, []);
});

test("the manifest declares the Markdown link rule", () => {
  const manifest = JSON.parse(readFileSync(new URL("../mods/argus-markdown/mod.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.link_handlers, [{ kind: "file", pattern: "(?i)\\.(md|markdown)$" }]);
  assert.match("/home/test/a.md", new RegExp("\\.(md|markdown)$", "i"));
});
