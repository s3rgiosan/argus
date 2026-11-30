import { test } from "node:test";
import assert from "node:assert/strict";
import { isObject } from "../lib/values.js";
import { isObject as forgeIsObject } from "../lib/forge-cli.js";

test("isObject is true only for a plain object", () => {
  assert.equal(isObject({}), true);
  assert.equal(isObject({ a: 1 }), true);
  assert.equal(isObject([]), false);
  assert.equal(isObject(null), false);
  assert.equal(isObject("x"), false);
  assert.equal(isObject(undefined), false);
});

test("forge-cli gives the same isObject", () => {
  assert.equal(forgeIsObject, isObject);
});
