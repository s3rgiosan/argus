import { test } from "node:test";
import assert from "node:assert/strict";
import { STYLE_FILES, StyleError, addStyleMarks, addStyleMenu, withMarksLabel } from "../scripts/space-style.mjs";

const parses = (source) => {
  try {
    // Import lines are not valid in a function body; drop them before the check.
    new Function(source.replace(/^import .*$/gm, "").replace(/^export /gm, ""));
    return true;
  } catch {
    return false;
  }
};

// Made-up files with the lines of Herdr's sheet-side that the hooks need.
const SPACES = `import { div } from "gpui-kit";
import { spaces, shared } from "herdr";

const letterMark = (name, fill, size, text) => div().bg(fill)
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(name);

export class SpaceList {
  row({ w, i, g, tree }, t, fill, fromIndex, sp) {
    const on = w.active;
    return div().child(w.name);
  }

  compact({ w }, t, fill) {
    const emoji = w.name;
    return div().child(emoji);
  }
}
`;

const MENUS = `import { div } from "gpui-kit";
import { closeOverlay, props, run } from "herdr";

export class SidebarMenu {
  spaceItems() {
    const { space: id } = this.options;
    return [
      { label: "Rename", icon: "square-pen", action: () => run("space.rename", { id }) },
      { label: "Color", icon: "circle-check", action: () => { this.colors = !this.colors; this.colorAt = -1; } },
      { label: "Close", icon: "x", action: () => run("space.close", { id }) },
    ];
  }
}
`;

test("addStyleMarks: rows and folded rows take the stored mark; worktree rows stay", () => {
  const out = addStyleMarks(SPACES);
  assert.match(out, /^import \{ spaces, shared \} from "herdr";\nimport \{ argusMark, argusMarkText \} from "\.\/space-style-view\.js";$/m);
  assert.ok(out.includes("  row({ w, i, g, tree }, t, fill, fromIndex, sp) {\n    if (!tree) ({ w, fill } = argusMark(w, fill));\n    const on = w.active;"));
  assert.ok(out.includes("  compact({ w }, t, fill) {\n    ({ w, fill } = argusMark(w, fill));\n    const emoji = w.name;"));
  assert.ok(out.includes('  .text_color(argusMarkText(fill, /^#[0-9a-f]{6}$/i.test(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff"))\n'));
  assert.ok(parses(out));
});

test("addStyleMarks: refuses a missing or doubled anchor", () => {
  for (const [anchor, changed] of [
    ["row({ w, i, g, tree }, t, fill, fromIndex, sp) {", "row({ w, i, g }, t, fill) {"],
    ["compact({ w }, t, fill) {", "compact(r, t, fill) {"],
    ['import { spaces, shared } from "herdr";', 'import * as herdr from "herdr";'],
    ['"#1b1b1b" : "#ffffff")', '"#000" : "#fff")'],
  ]) {
    assert.throws(() => addStyleMarks(SPACES.replace(anchor, changed)), StyleError, anchor);
  }
  assert.throws(() => addStyleMarks(SPACES.replace("compact({ w }, t, fill) {", "compact({ w }, t, fill) {\n  }\n  compact({ w }, t, fill) {")), StyleError);
});

test("addStyleMenu: the Color item becomes Color and emoji, with Herdr's item for when the mod is off", () => {
  const out = addStyleMenu(MENUS);
  assert.match(out, /^import \{ argusStyleItem \} from "\.\/space-style-view\.js";$/m);
  assert.ok(out.includes('      argusStyleItem(id, { label: "Color", icon: "circle-check", action: () => { this.colors = !this.colors; this.colorAt = -1; } }),\n'));
  assert.ok(parses(out));
});

test("addStyleMenu: refuses a changed Color item or a missing space id", () => {
  assert.throws(() => addStyleMenu(MENUS.replace('label: "Color"', 'label: "Colour"')), StyleError);
  assert.throws(() => addStyleMenu(MENUS.replace("const { space: id } = this.options;", "const id = this.options.space;")), StyleError);
});

test("STYLE_FILES: the view hooks and the lib files they import", () => {
  assert.deepEqual(STYLE_FILES, {
    "space-style-view.js": "lib/space-style-view.js",
    "space-emoji.js": "lib/space-emoji.js",
    "space-clear.js": "lib/space-clear.js",
    "values.js": "lib/values.js",
    "mod-switch.js": "lib/mod-switch.js",
    "argus-file.js": "lib/argus-file.js",
    "paths.js": "lib/paths.js",
  });
});

test("withMarksLabel: the Letter choice of Space marks reads Letter or icon", () => {
  const layout = { options: {
    space_marks: { kind: "choice", label: "Space marks", default: "color", choices: [{ value: "color", label: "Color" }, { value: "letter", label: "Letter" }] },
    compact: { kind: "switch" },
  } };
  const out = withMarksLabel(layout);
  assert.deepEqual(out.options.space_marks.choices, [{ value: "color", label: "Color" }, { value: "letter", label: "Letter or icon" }]);
  assert.deepEqual(out.options.compact, { kind: "switch" });
  assert.equal(layout.options.space_marks.choices[1].label, "Letter");
  // A layout without the option, or without a letter choice, stays as it is.
  assert.deepEqual(withMarksLabel({ options: {} }), { options: {} });
  assert.deepEqual(withMarksLabel({}), {});
  const other = { options: { space_marks: { kind: "choice", choices: [{ value: "color", label: "Color" }] } } };
  assert.deepEqual(withMarksLabel(other), other);
});
