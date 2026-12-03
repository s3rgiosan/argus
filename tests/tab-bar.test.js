import { test } from "node:test";
import assert from "node:assert/strict";
import { tabBarLook } from "../lib/tab-bar.js";

test("tabBarLook: with a tab row height, a bottom line without a border and Herdr's sheet-tabs buttons", () => {
  assert.deepEqual(tabBarLook({ tabRow: 35 }), { row: 35, line: false, button: { height: 28, padding: 9, gap: 6, radius: 7, text: 12.5 } });
});

test("tabBarLook: without one, centered with a line and the older buttons", () => {
  const old = { row: null, line: true, button: { height: 26, padding: 8, gap: 5, radius: 6, text: 12 } };
  for (const props of [undefined, null, {}, { tabRow: 0 }, { tabRow: "35" }, { tabRow: Infinity }, { panel: "argus-panel" }]) assert.deepEqual(tabBarLook(props), old, JSON.stringify(props));
});
