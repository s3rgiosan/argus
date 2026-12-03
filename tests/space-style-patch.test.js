import { test } from "node:test";
import assert from "node:assert/strict";
import { STYLE_FILES, StyleError, addStyleMarks, addStyleMenu } from "../scripts/space-style.mjs";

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

test("addStyleMarks: rows and folded rows draw the stored emoji; worktree rows stay", () => {
  const out = addStyleMarks(SPACES);
  assert.match(out, /^import \{ spaces, shared \} from "herdr";\nimport \{ argusStyled \} from "\.\/space-style-view\.js";$/m);
  assert.ok(out.includes("  row({ w, i, g, tree }, t, fill, fromIndex, sp) {\n    if (!tree) w = argusStyled(w);\n    const on = w.active;"));
  assert.ok(out.includes("  compact({ w }, t, fill) {\n    w = argusStyled(w);\n    const emoji = w.name;"));
  assert.ok(parses(out));
});

test("addStyleMarks: refuses a missing or doubled anchor", () => {
  for (const [anchor, changed] of [
    ["row({ w, i, g, tree }, t, fill, fromIndex, sp) {", "row({ w, i, g }, t, fill) {"],
    ["compact({ w }, t, fill) {", "compact(r, t, fill) {"],
    ['import { spaces, shared } from "herdr";', 'import * as herdr from "herdr";'],
  ]) {
    assert.throws(() => addStyleMarks(SPACES.replace(anchor, changed)), StyleError, anchor);
  }
  assert.throws(() => addStyleMarks(SPACES.replace("compact({ w }, t, fill) {", "compact({ w }, t, fill) {\n  }\n  compact({ w }, t, fill) {")), StyleError);
});

test("addStyleMenu: the Color item becomes Color and emoji", () => {
  const out = addStyleMenu(MENUS);
  assert.match(out, /^import \{ argusStyleItem \} from "\.\/space-style-view\.js";$/m);
  assert.ok(out.includes("      argusStyleItem(id),\n"));
  assert.doesNotMatch(out, /label: "Color"/);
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
    "values.js": "lib/values.js",
  });
});
