import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const dir = fileURLToPath(new URL("../themes", import.meta.url));
const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
const HEX = /^#[0-9a-f]{6}$/;
// Herdr's theme color names (herdr.d.ts `theme()`), without ansi0..15.
const NAMES = new Set(["background", "surface", "canvas", "chrome", "popover", "raised", "hover", "selected", "border", "input", "foreground", "muted", "dim", "accent", "accent_foreground", "solid", "solid_foreground", "selection", "working", "blocked", "done", "idle", "unknown"]);

test("the repo ships the Catppuccin themes", () => {
  assert.deepEqual(files.sort(), ["catppuccin-latte.json", "catppuccin-macchiato.json"]);
});

for (const file of files) {
  test(`${file} is a Herdr theme with plain #rrggbb colors`, () => {
    const theme = JSON.parse(readFileSync(join(dir, file), "utf8"));
    assert.deepEqual(Object.keys(theme).sort(), ["ansi", "background", "colors", "cursor", "foreground", "selection"]);
    for (const key of ["background", "foreground", "selection", "cursor"]) assert.match(theme[key], HEX, key);
    assert.equal(theme.ansi.length, 16);
    for (const color of theme.ansi) assert.match(color, HEX);
    // Mods add an alpha suffix to some colors, so a theme color has none of its own.
    for (const [name, color] of Object.entries(theme.colors)) {
      assert.ok(NAMES.has(name), name);
      assert.match(color, HEX, name);
    }
  });
}
