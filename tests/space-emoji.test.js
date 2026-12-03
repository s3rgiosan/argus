import { test } from "node:test";
import assert from "node:assert/strict";
import { EMOJI_KEY, leadingEmoji, emojiOf, emojiPlan, styledName } from "../lib/space-emoji.js";

test("EMOJI_KEY is the shared key of argus-space-style", () => {
  assert.equal(EMOJI_KEY, "argus-space-style.emojis");
});

test("styledName: puts the stored emoji before the name", () => {
  assert.equal(styledName("api", "🚀"), "🚀 api");
});

test("styledName: the stored emoji takes the place of the name's own leading emoji", () => {
  assert.equal(styledName("🐛 api", "🚀"), "🚀 api");
  assert.equal(styledName("🐛api", "🚀"), "🚀 api");
});

test("styledName: no stored emoji keeps the name", () => {
  assert.equal(styledName("🐛 api", null), "🐛 api");
  assert.equal(styledName("api", null), "api");
});

test("styledName: an empty name gives the emoji alone", () => {
  assert.equal(styledName("", "🚀"), "🚀");
});

test("the helpers read the stored emoji of a space", () => {
  assert.equal(leadingEmoji("🧑‍💻 work"), "🧑‍💻");
  assert.equal(emojiOf({ a: "🚀" }, "a"), "🚀");
  assert.equal(emojiOf({ a: "x" }, "a"), null);
  assert.deepEqual(emojiPlan({ a: "🚀", away: "🐛" }, "b", "🔥"), { a: "🚀", away: "🐛", b: "🔥" });
});
