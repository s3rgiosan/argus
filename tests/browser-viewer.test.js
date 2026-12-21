import { test } from "node:test";
import assert from "node:assert/strict";
import { drawImage, fitPage } from "../mods/argus-browser/kitty.js";
import { pagePoint, parseInput } from "../mods/argus-browser/input.js";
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
