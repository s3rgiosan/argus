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

test("swatches are 12 lower-case hex colors that normalHex keeps", () => {
  assert.equal(SWATCHES.length, 12);
  assert.ok(SWATCHES.every((s) => normalHex(s) === s));
});

// CIEDE2000 color difference: under about 20, two 22 px dots are easy to confuse.
const lab = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const f = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const rad = (deg) => (deg * Math.PI) / 180;
const deg = (r) => ((r * 180) / Math.PI + 360) % 360;
function apart(hexA, hexB) {
  const [L1, a1, b1] = lab(hexA);
  const [L2, a2, b2] = lab(hexB);
  const C = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)));
  const C1 = Math.hypot(a1 * (1 + G), b1);
  const C2 = Math.hypot(a2 * (1 + G), b2);
  const h1 = deg(Math.atan2(b1, a1 * (1 + G)));
  const h2 = deg(Math.atan2(b2, a2 * (1 + G)));
  let dh = C1 * C2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin(rad(dh / 2));
  const L = (L1 + L2) / 2;
  const Cp = (C1 + C2) / 2;
  const h = C1 * C2 === 0 ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  const T = 1 - 0.17 * Math.cos(rad(h - 30)) + 0.24 * Math.cos(rad(2 * h)) + 0.32 * Math.cos(rad(3 * h + 6)) - 0.2 * Math.cos(rad(4 * h - 63));
  const SL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2);
  const SC = 1 + 0.045 * Cp;
  const SH = 1 + 0.015 * Cp * T;
  const RT = -2 * Math.sqrt(Cp ** 7 / (Cp ** 7 + 25 ** 7)) * Math.sin(rad(60 * Math.exp(-(((h - 275) / 25) ** 2))));
  const dL = (L2 - L1) / SL;
  const dC = (C2 - C1) / SC;
  const dHs = dH / SH;
  return Math.sqrt(dL ** 2 + dC ** 2 + dHs ** 2 + RT * dC * dHs);
}

test("apart gives 0 for one color and about 100 for black and white", () => {
  assert.equal(apart("#808080", "#808080"), 0);
  assert.ok(apart("#000000", "#ffffff") > 99 && apart("#000000", "#ffffff") < 101);
});

test("swatches stay apart from each other", () => {
  for (const [i, a] of SWATCHES.entries()) {
    for (const b of SWATCHES.slice(i + 1)) assert.ok(apart(a, b) >= 18, `${a} and ${b} look alike`);
  }
});

test("swatches run as a rainbow, from red to pink", () => {
  const hue = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  // The last swatch is pink, past 300 degrees; every other one has a larger hue than the one before.
  const hues = SWATCHES.slice(0, -1).map(hue);
  assert.ok(hues.every((h, i) => i === 0 || h > hues[i - 1]), hues.join(", "));
  assert.ok(hue(SWATCHES.at(-1)) > 300);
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
