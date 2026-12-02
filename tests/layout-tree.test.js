import { test } from "node:test";
import assert from "node:assert/strict";
import { modShown } from "../lib/layout-tree.js";

const tree = (overrides = {}) => ({
  id: "root",
  type: "row",
  children: [
    { id: "main", type: "block", content: { tab: "active" } },
    {
      id: "side",
      type: "column",
      hidden: overrides.sideHidden ?? false,
      children: [
        {
          id: "side-stack",
          type: "stack",
          ...(overrides.active === undefined ? { active: "example-board" } : overrides.active === null ? {} : { active: overrides.active }),
          children: [
            { id: "example-other", type: "block", content: { mod: "example-other" } },
            { id: "example-board", type: "block", hidden: overrides.blockHidden ?? false, content: { mod: "example-board" } },
          ],
        },
      ],
    },
  ],
});

test("modShown: true when the mod's block and every parent show", () => {
  assert.equal(modShown(tree(), "example-board"), true);
});

test("modShown: false when a parent column is hidden", () => {
  assert.equal(modShown(tree({ sideHidden: true }), "example-board"), false);
});

test("modShown: false when the block itself is hidden", () => {
  assert.equal(modShown(tree({ blockHidden: true }), "example-board"), false);
});

test("modShown: false when the stack shows another child", () => {
  assert.equal(modShown(tree({ active: "example-other" }), "example-board"), false);
  assert.equal(modShown(tree({ active: "example-other" }), "example-other"), true);
});

test("modShown: a stack with no active child shows its first child", () => {
  assert.equal(modShown(tree({ active: null }), "example-other"), true);
  assert.equal(modShown(tree({ active: null }), "example-board"), false);
});

test("modShown: false when the mod is not in the layout or the tree is not a layout", () => {
  assert.equal(modShown(tree(), "example-missing"), false);
  assert.equal(modShown(null, "example-board"), false);
  assert.equal(modShown("layout", "example-board"), false);
});
