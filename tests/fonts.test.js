import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const mods = fileURLToPath(new URL("../mods/", import.meta.url));

/** The font files in the `fonts/` folder of each mod that has one. */
function modFonts() {
  return readdirSync(mods, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(mods, entry.name, "fonts")))
    .map((entry) => ({ mod: entry.name, files: readdirSync(join(mods, entry.name, "fonts")) }));
}

test("every mod fonts folder carries the license of its fonts", () => {
  for (const { mod, files } of modFonts()) {
    const fonts = files.filter((file) => /\.(ttf|otf)$/i.test(file));
    if (fonts.length === 0) continue;
    assert.ok(
      files.some((file) => /^LICENSE-.+\.txt$/.test(file)),
      `mods/${mod}/fonts has fonts and no LICENSE-*.txt`,
    );
  }
});

test("argus-toolbar ships the Geist faces that Herdr does not embed", () => {
  const fonts = join(mods, "argus-toolbar", "fonts");
  for (const face of ["Medium", "SemiBold", "Bold", "Italic", "BoldItalic"]) {
    assert.ok(existsSync(join(fonts, `Geist-${face}.ttf`)), `Geist-${face}.ttf is missing`);
  }
  assert.ok(existsSync(join(fonts, "LICENSE-Geist.txt")), "LICENSE-Geist.txt is missing");
  assert.ok(!existsSync(join(fonts, "Geist-Regular.ttf")), "Herdr embeds Geist-Regular.ttf already");
});
