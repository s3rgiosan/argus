import { test } from "node:test";
import assert from "node:assert/strict";
import { drawImage, fitPage } from "../mods/argus-browser/kitty.js";
import { pagePoint, parseInput } from "../mods/argus-browser/input.js";
import { chooseBrowser } from "../mods/argus-browser/choose.js";
import { createControl } from "../mods/argus-browser/control.js";
import { createFrames } from "../mods/argus-browser/frames.js";
import { cleanText, drawBar, textWidth } from "../mods/argus-browser/bar.js";

const events = (text, flush) => parseInput(text, flush).events;

test("drawImage splits the data and marks the last part", () => {
  const out = drawImage("a".repeat(5000), { col: 2, row: 3, cols: 10, rows: 5 });
  assert.ok(out.startsWith("\x1b[3;2H\x1b_Ga=T,f=100,t=d,i=7,p=1,C=1,c=10,r=5,m=1;"));
  assert.equal(out.match(/\x1b_G/g).length, 2);
  assert.ok(out.includes("\x1b_Gm=0;"));
});

test("fitPage keeps the proportions, centers and stays in the pane", () => {
  const wide = fitPage({ cols: 100, rows: 50, cellW: 10, cellH: 20 }, { width: 1000, height: 500 }, 1);
  assert.deepEqual(wide, { col: 1, row: 2, cols: 100, rows: 25, rect: { x: 0, y: 20, width: 1000, height: 500 } });
  const tall = fitPage({ cols: 100, rows: 11, cellW: 10, cellH: 20 }, { width: 400, height: 400 }, 1);
  assert.equal(tall.cols, 20);
  assert.equal(tall.col, 41);
  const tiny = fitPage({ cols: 1, rows: 1, cellW: 10, cellH: 20 }, { width: 1280, height: 720 }, 1);
  assert.equal(tiny.cols, 1);
  assert.equal(tiny.rows, 1);
});

test("pagePoint maps pixels to the page and refuses a point outside", () => {
  const rect = { x: 100, y: 20, width: 640, height: 360 };
  assert.deepEqual(pagePoint({ x: 421, y: 201 }, rect, { width: 1280, height: 720 }), { x: 640, y: 360 });
  assert.equal(pagePoint({ x: 50, y: 100 }, rect, { width: 1280, height: 720 }), null);
  assert.equal(pagePoint({ x: 741, y: 100 }, rect, { width: 1280, height: 720 }), null);
});

test("parseInput: text, keys and chords", () => {
  assert.deepEqual(events("olá\r\t\x7f\x01"), [
    { type: "text", text: "olá" },
    { type: "key", key: "Enter" },
    { type: "key", key: "Tab" },
    { type: "key", key: "Backspace" },
    { type: "key", key: "ControlOrMeta+a" },
  ]);
  assert.deepEqual(events("\x1b[A\x1bOB\x1b[1;2C\x1b[3~\x1b[Z").map((event) => event.key), ["ArrowUp", "ArrowDown", "Shift+ArrowRight", "Delete", "Shift+Tab"]);
  assert.deepEqual(events("\x1d"), [{ type: "toggle" }]);
});

test("parseInput: mouse, wheel and replies", () => {
  assert.deepEqual(events("\x1b[<0;10;20M\x1b[<0;10;20m\x1b[<35;5;6M\x1b[<65;1;2M"), [
    { type: "down", button: "left", x: 10, y: 20 },
    { type: "up", button: "left", x: 10, y: 20 },
    { type: "move", x: 5, y: 6 },
    { type: "wheel", x: 1, y: 2, dx: 0, dy: 1 },
  ]);
  assert.deepEqual(events("\x1b[6;44;20t\x1b[?1016;1$y\x1b_Gi=7,p=1;OK\x1b\\\x1b_Gi=7;EINVAL: x\x1b\\"), [
    { type: "cell", height: 44, width: 20 },
    { type: "pixels", on: true },
    { type: "ack", ok: true },
    { type: "ack", ok: false },
  ]);
});

test("parseInput keeps an unfinished sequence, and a flushed Esc is the Escape key", () => {
  for (const text of ["\x1b", "\x1b[<0;1", "\x1b_Gi=7", "\x1b[200~abc"]) assert.deepEqual(parseInput(text), { events: [], rest: text });
  assert.deepEqual(events("\x1b", true), [{ type: "key", key: "Escape" }]);
  assert.deepEqual(events("\x1b[200~a\nb\x1b[201~"), [{ type: "text", text: "a\nb", pasted: true }]);
});

test("parseInput: Alt with a key is one chord, and the side buttons do nothing", () => {
  assert.deepEqual(events("\x1bb\x1b\x7f\x1b\x01"), [
    { type: "key", key: "Alt+b" },
    { type: "key", key: "Alt+Backspace" },
    { type: "key", key: "Alt+ControlOrMeta+a" },
  ]);
  assert.deepEqual(events("\x1b\x1b[A").map((event) => event.key), ["Escape", "ArrowUp"]);
  assert.deepEqual(events("\x1b[<128;5;5M"), []);
});

test("parseInput: a sequence split at any place gives the same events", () => {
  const text = "a\x1b[<0;10;20M\x1b_Gi=7;OK\x1b\\\x1b[200~b\x1b[201~";
  for (let at = 1; at < text.length; at++) {
    const first = parseInput(text.slice(0, at));
    assert.deepEqual([...first.events, ...events(first.rest + text.slice(at))], events(text), String(at));
  }
});

test("drawImage refuses data that is not base64", () => {
  assert.equal(drawImage("AAAA\x1b\\\x1b]0;x\x07", { col: 1, row: 1, cols: 1, rows: 1 }), "");
});

/** A made-up Playwright page that records its input. */
function fakePage() {
  const log = [];
  const record = (name) => async (...args) => void log.push([name, ...args]);
  return {
    log,
    keyboard: { type: record("type"), insertText: record("insert"), press: record("press") },
    mouse: { move: record("move"), down: record("down"), up: record("up"), wheel: record("wheel") },
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const at = { x: 1, y: 2 };

test("control: in watch mode nothing reaches the page", async () => {
  const page = fakePage();
  const control = createControl();
  control.follow(page);
  control.keyboard({ type: "text", text: "x" });
  control.keyboard({ type: "key", key: "Enter" });
  for (const type of ["move", "down", "up", "wheel"]) control.mouse({ type, button: "left", dx: 0, dy: 1 }, at);
  await settle();
  assert.deepEqual(page.log, []);
  control.set(true);
  control.keyboard({ type: "text", text: "x" });
  control.keyboard({ type: "text", text: "y", pasted: true });
  control.set(false);
  control.keyboard({ type: "text", text: "z" });
  await settle();
  assert.deepEqual(page.log, [["type", "x"], ["insert", "y"]]);
});

test("control ends when the page changes without a pick, and stays after a pick", async () => {
  const [first, popup, chosen] = [fakePage(), fakePage(), fakePage()];
  const control = createControl();
  control.follow(first);
  control.set(true);
  control.mouse({ type: "down", button: "left" }, at);
  control.follow(popup);
  assert.equal(control.on, false);
  control.keyboard({ type: "text", text: "secret" });
  await settle();
  assert.deepEqual(first.log, [["move", 1, 2], ["down", { button: "left" }], ["up", { button: "left" }]]);
  assert.deepEqual(popup.log, []);
  control.set(true);
  control.follow(popup);
  assert.equal(control.on, true);
  control.follow(chosen, true);
  assert.equal(control.on, true);
  control.follow(null);
  control.set(true);
  assert.equal(control.on, false);
});

test("control: moves collapse to the newest, and still work after the last page closed", async () => {
  const [first, next] = [fakePage(), fakePage()];
  const control = createControl();
  control.follow(first);
  control.set(true);
  control.mouse({ type: "move" }, { x: 1, y: 1 });
  control.mouse({ type: "move" }, { x: 2, y: 2 });
  await settle();
  assert.deepEqual(first.log, [["move", 2, 2]]);
  control.follow(null);
  control.mouse({ type: "move" }, at);
  control.follow(next);
  control.set(true);
  control.mouse({ type: "move" }, at);
  await settle();
  assert.deepEqual(next.log, [["move", 1, 2]]);
});

test("frames: a replaced picture is confirmed, each picture only once", () => {
  const frames = createFrames();
  const done = [];
  const put = (name) => frames.put({ name, done: () => done.push(name) });
  assert.equal(frames.take(), null);
  put("a");
  put("b");
  assert.deepEqual(done, ["a"]);
  const shown = frames.take();
  assert.equal(shown.name, "b");
  assert.equal(frames.take(), null);
  put("c");
  assert.deepEqual(done, ["a"]);
  shown.done();
  frames.take().done();
  frames.again();
  put("d");
  assert.deepEqual(done, ["a", "b", "c"]);
});

test("chooseBrowser takes the asked browser, else the agent's newest, and names the others", () => {
  const found = ["a", "b", "c", "d"].map((id, time) => ({ guid: id, endpoint: `/s/${id}`, time }));
  const sockets = "p11\nn/s/a\nn/s/b\np31\nn/s/c\n";
  const tree = "11 10\n31 1\n";
  assert.equal(chooseBrowser(found, sockets, tree, 10, "a").next.guid, "a");
  const choice = chooseBrowser(found, sockets, tree, 10);
  assert.equal(choice.next.guid, "b");
  assert.deepEqual(choice.others, ["c", "d"]);
  assert.equal(chooseBrowser(found, sockets, tree, 99).next, null);
});

test("cleanText removes control characters and cuts by cells", () => {
  assert.equal(cleanText("a\x1b]0;x\x07b\u202ec\u009b", 20), "a ]0;x b c");
  assert.equal(cleanText("abcdef", 4), "abc…");
  assert.equal(cleanText("日本語", 5), "日本…");
  assert.equal(textWidth("日a"), 3);
});

test("drawBar gives each action its cells and fits the row", () => {
  const state = { cols: 60, control: false, closed: false, url: "https://example.test/a", pages: [{ title: "One", current: true }] };
  const bar = drawBar(state);
  assert.deepEqual(bar.hits.map((hit) => hit.action), ["control", "open"]);
  assert.deepEqual(bar.hits[0], { from: 0, to: 14, action: "control" });
  const two = drawBar({ ...state, pages: [{ title: "One", current: true }, { title: "", current: false }] });
  assert.deepEqual(two.hits.filter((hit) => hit.action === "page").map((hit) => hit.index), [0, 1]);
  for (const cols of [0, 5, 20, 40]) assert.ok(drawBar({ ...state, cols }).hits.every((hit) => hit.to <= cols));
  assert.deepEqual(drawBar({ ...state, closed: true, url: "about:blank" }).hits, []);
});
