import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORIES, SWATCHES, gridRows, leadingEmoji, findEmoji, normalHex, colorPlan, emojiPlan, emojiOf, hexText,
  THEME_COLORS, markFill, markText,
} from "../mods/argus-space-style/space-style.js";

test("every category has a label, an icon and emoji that Herdr reads as a leading emoji", () => {
  assert.ok(CATEGORIES.length >= 6);
  const seen = new Set();
  for (const c of CATEGORIES) {
    assert.ok(c.id && c.label && c.icon, c.id);
    assert.ok(c.items.length >= 20, `${c.id} has ${c.items.length}`);
    for (const { emoji, words } of c.items) {
      assert.equal(leadingEmoji(`${emoji} name`), emoji, `${c.id}: ${emoji}`);
      assert.ok(words.length > 0, emoji);
      assert.ok(!seen.has(emoji), `twice: ${emoji}`);
      seen.add(emoji);
    }
  }
});

test("swatches are 16 lower-case hex colors that normalHex keeps", () => {
  assert.equal(SWATCHES.length, 16);
  assert.ok(SWATCHES.every((s) => normalHex(s) === s));
});

test("leadingEmoji keeps joiners, skin tones and flags, and ignores plain text", () => {
  assert.equal(leadingEmoji("🧑‍💻 work"), "🧑‍💻");
  assert.equal(leadingEmoji("👍🏽 ok"), "👍🏽");
  assert.equal(leadingEmoji("🇵🇹 home"), "🇵🇹");
  assert.equal(leadingEmoji("❤️ love"), "❤️");
  assert.equal(leadingEmoji("argus"), null);
  assert.equal(leadingEmoji(""), null);
});

test("findEmoji matches words from their start, any case, in list order", () => {
  const hits = findEmoji("ROCK");
  assert.ok(hits.some((i) => i.emoji === "🚀"));
  assert.ok(hits.every((i) => i.words.split(" ").some((w) => w.startsWith("rock"))));
  assert.deepEqual(findEmoji(""), []);
  assert.deepEqual(findEmoji("zzzzqq"), []);
});

test("normalHex reads 6-digit hex with or without #", () => {
  assert.equal(normalHex("#AABBCC"), "#aabbcc");
  assert.equal(normalHex(" 12ab3f "), "#12ab3f");
  assert.equal(normalHex("#abc"), null);
  assert.equal(normalHex("red"), null);
});

test("colorPlan sets a color, or removes it so the sidebar picks one again", () => {
  const colors = { s1: "ansi1", s2: "ansi2" };
  assert.deepEqual(colorPlan(colors, "s1", "#112233"), { s1: "#112233", s2: "ansi2" });
  assert.deepEqual(colorPlan(colors, "s1", null), { s2: "ansi2" });
  assert.deepEqual(colors, { s1: "ansi1", s2: "ansi2" });
  assert.deepEqual(colorPlan(null, "s3", "ansi4"), { s3: "ansi4" });
});

test("emojiPlan sets, replaces and removes a space's emoji without touching others", () => {
  assert.deepEqual(emojiPlan({}, "s1", "🚀"), { s1: "🚀" });
  assert.deepEqual(emojiPlan({ s1: "🏠", s2: "📚" }, "s1", "🚀"), { s1: "🚀", s2: "📚" });
  assert.deepEqual(emojiPlan({ s1: "🏠", s2: "📚" }, "s1", null), { s2: "📚" });
});

test("emojiPlan keeps the emoji of spaces it cannot see, and drops values that are not one emoji", () => {
  // A space on a machine that is offline or still loading is missing from spaces(); its emoji stays.
  assert.deepEqual(emojiPlan({ away: "🏠", s2: "abc", s1: 4 }, "s1", "🚀"), { away: "🏠", s1: "🚀" });
  assert.deepEqual(emojiPlan("nope", "s1", "🚀"), { s1: "🚀" });
});

test("emojiPlan refuses an emoji that is not one whole emoji", () => {
  assert.equal(emojiPlan({}, "s1", "ab"), null);
  assert.equal(emojiPlan({}, "s1", "🚀x"), null);
});

test("emojiOf reads a space's stored emoji, or null", () => {
  assert.equal(emojiOf({ s1: "🚀" }, "s1"), "🚀");
  assert.equal(emojiOf({ s1: "abc" }, "s1"), null);
  assert.equal(emojiOf(null, "s1"), null);
});

test("gridRows cuts a list into rows, the last one shorter", () => {
  assert.deepEqual(gridRows([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(gridRows([], 9), []);
});

test("findEmoji offers one pasted emoji, also one outside the list", () => {
  assert.deepEqual(findEmoji(" 🦩 "), [{ emoji: "🦩", words: "pasted" }]);
  assert.deepEqual(findEmoji("🚀🚀"), []);
});

test("hexText is the field text for a stored color: hex in lower case, else empty", () => {
  assert.equal(hexText("#AABBCC"), "#aabbcc");
  assert.equal(hexText("ansi1"), "");
  assert.equal(hexText(undefined), "");
});

test("THEME_COLORS are Herdr's six theme colors, in the order of its Color menu", () => {
  assert.deepEqual(THEME_COLORS.map((c) => c.color), ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"]);
  for (const c of THEME_COLORS) assert.match(c.label, /^[A-Z][a-z]+$/);
});

test("markFill draws a space's color as Herdr's sidebar does", () => {
  const t = { ansi6: "#00ffff", ansi4: "#0000ff" };
  // Letter marks: a theme color, or no color, shows Herdr's strong color for its hue.
  assert.equal(markFill(t, "ansi4", true), "#3f74d9");
  assert.equal(markFill(t, null, true), "#1b8a7e");
  // Other marks: the theme's own color, and no color is Herdr's default, ansi6.
  assert.equal(markFill(t, "ansi4", false), "#0000ff");
  assert.equal(markFill(t, null, false), "#00ffff");
  // A hex color shows as it is in both modes; an unknown name falls back to ansi6.
  assert.equal(markFill(t, "#94A3B8", true), "#94A3B8");
  assert.equal(markFill(t, "#94a3b8", false), "#94a3b8");
  assert.equal(markFill(t, "ansi9", false), "#00ffff");
});

test("markText is white, or near-black on a light custom color, as in Herdr's letterMark", () => {
  assert.equal(markText("#94a3b8"), "#1b1b1b");
  assert.equal(markText("#64748b"), "#ffffff");
  assert.equal(markText("#3b82f6"), "#1b1b1b");
  assert.equal(markText("#1b8a7e"), "#ffffff");
  // A theme color that is not hex, or one of Herdr's strong colors, keeps white text.
  assert.equal(markText("rgba(1,2,3,1)"), "#ffffff");
  assert.equal(markText("#c8653a"), "#ffffff");
});
