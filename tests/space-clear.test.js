import { test } from "node:test";
import assert from "node:assert/strict";
import { CLEAR_KEY, CLEAR_FILL, isClear, clearPlan, lettersIn, markPlan } from "../lib/space-clear.js";

test("CLEAR_KEY and CLEAR_FILL: the mod's shared key and a fully transparent color", () => {
  assert.equal(CLEAR_KEY, "argus-space-style.clear");
  assert.equal(CLEAR_FILL, "#00000000");
});

test("isClear is true only for a space stored as clear", () => {
  assert.equal(isClear({ a: true }, "a"), true);
  assert.equal(isClear({ a: true }, "b"), false);
  assert.equal(isClear({ a: "yes" }, "a"), false);
  assert.equal(isClear(null, "a"), false);
  assert.equal(isClear([true], "0"), false);
});

test("clearPlan sets or removes one space and keeps the others", () => {
  assert.deepEqual(clearPlan({ a: true }, "b", true), { a: true, b: true });
  assert.deepEqual(clearPlan({ a: true, b: true }, "b", false), { a: true });
  assert.deepEqual(clearPlan(null, "a", true), { a: true });
  // Values that are not true are dropped.
  assert.deepEqual(clearPlan({ a: 1, b: true }, "c", false), { b: true });
});

test("lettersIn is true only when the layout's Space marks is letter", () => {
  assert.equal(lettersIn({ space_marks: "letter" }), true);
  assert.equal(lettersIn({ space_marks: "color" }), false);
  assert.equal(lettersIn({}), false);
  assert.equal(lettersIn(null), false);
});

test("markPlan: letter marks take the stored emoji and the clear fill; color marks change nothing", () => {
  const space = { id: "a", name: "🚀 api" };
  assert.deepEqual(markPlan(space, "#123456", { letters: true, clear: false, emoji: "🐙" }), { w: { id: "a", name: "🐙 api" }, fill: "#123456" });
  assert.deepEqual(markPlan(space, "#123456", { letters: true, clear: true, emoji: null }), { w: space, fill: CLEAR_FILL });
  const color = markPlan(space, "#123456", { letters: false, clear: true, emoji: "🐙" });
  assert.equal(color.w, space);
  assert.equal(color.fill, "#123456");
});
