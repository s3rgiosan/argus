import { test } from "node:test";
import assert from "node:assert/strict";
import { filesTarget, focusBack, zoomedPane } from "../lib/markdown-target.js";

const PANES = [
  { pane: "p1", terminal: "1", tab: "t1" },
  { pane: "p2", terminal: "2", tab: "t1" },
  { pane: "p5", terminal: "5", tab: "t2" },
];
const focus = (more = {}) => ({ space: "s1", tab: "t1", pane: "p2", terminal: "2", cwd: "/home/test", ...more });

test("filesTarget: a local Markdown file opens beside the focused pane", () => {
  assert.deepEqual(filesTarget("/home/test/plan.md", null, focus(), PANES), { path: "/home/test/plan.md", tab: "t1", pane: "p2" });
  assert.deepEqual(filesTarget("/home/test/NOTES.Markdown", undefined, focus(), PANES), { path: "/home/test/NOTES.Markdown", tab: "t1", pane: "p2" });
});

test("filesTarget: a local HTML file opens in the preview too", () => {
  assert.equal(filesTarget("/home/test/draft.html", null, focus(), PANES)?.path, "/home/test/draft.html");
});

test("filesTarget: a Windows path with a drive letter is local too", () => {
  assert.deepEqual(filesTarget("C:\\Users\\test/plan.md", null, focus(), PANES), { path: "C:\\Users\\test/plan.md", tab: "t1", pane: "p2" });
  assert.deepEqual(filesTarget("D:/notes/plan.md", null, focus(), PANES), { path: "D:/notes/plan.md", tab: "t1", pane: "p2" });
});

test("filesTarget: with no focused pane it uses the first pane of the focused tab", () => {
  assert.deepEqual(filesTarget("/home/test/plan.md", null, focus({ tab: "t2", pane: null }), PANES), { path: "/home/test/plan.md", tab: "t2", pane: "p5" });
});

test("filesTarget: a focused pane of another tab is not used", () => {
  assert.deepEqual(filesTarget("/home/test/plan.md", null, focus({ tab: "t2", pane: "p1" }), PANES), { path: "/home/test/plan.md", tab: "t2", pane: "p5" });
});

test("filesTarget: null for other files, remote folders, no focus, or a tab without panes", () => {
  assert.equal(filesTarget("/home/test/main.js", null, focus(), PANES), null);
  assert.equal(filesTarget("/home/test/data.json", null, focus(), PANES), null);
  assert.equal(filesTarget("/home/test/notes.txt", null, focus(), PANES), null);
  assert.equal(filesTarget("/home/test/plan.md", "box", focus(), PANES), null);
  assert.equal(filesTarget("/home/test/plan.md", null, null, PANES), null);
  assert.equal(filesTarget("/home/test/plan.md", null, focus({ tab: "t9", pane: null }), PANES), null);
  assert.equal(filesTarget("plan.md", null, focus(), PANES), null);
});

test("focusBack: the focused pane, else the focused terminal, else nothing", () => {
  assert.deepEqual(focusBack(focus()), { pane: "p2" });
  assert.deepEqual(focusBack(focus({ pane: null, terminal: "7" })), { terminal: "7" });
  assert.equal(focusBack(focus({ pane: null, terminal: null })), null);
  assert.equal(focusBack(null), null);
});

test("zoomedPane: the zoomed pane of the tab, but not a zoomed preview or a pane of another tab", () => {
  assert.equal(zoomedPane("t1", PANES), null);
  assert.equal(zoomedPane("t1", [...PANES, { pane: "p3", tab: "t1", zoomed: true }]), "p3");
  assert.equal(zoomedPane("t1", [...PANES, { pane: "p9", tab: "t1", mod: "argus-preview", zoomed: true }]), null);
  assert.equal(zoomedPane("t2", [...PANES, { pane: "p3", tab: "t1", zoomed: true }]), null);
});
