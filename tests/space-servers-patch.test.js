import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { SERVER_DOT_FILES, ServerDotError, addServerDots } from "../scripts/space-servers.mjs";
import { addStyleMarks } from "../scripts/space-style.mjs";

const parses = (source) => {
  try {
    // Import lines are not valid in a function body; drop them before the check.
    new Function(source.replace(/^import .*$/gm, "").replace(/^export /gm, ""));
    return true;
  } catch {
    return false;
  }
};

// A made-up file with the lines of Herdr's sheet-side that the hook needs.
const SPACES = `import { div, h_flex } from "gpui-kit";
import { spaces, shared } from "herdr";

const letterMark = (name, fill, size, text) => div().bg(fill)
  .text_color(/^#[0-9a-f]{6}$/i.test(fill) && luminance(fill) > 0.18 ? "#1b1b1b" : "#ffffff")
  .child(name);

export class SpaceList {
  gitTail(g, tree, name, t) {
    return h_flex().child(String(g.ahead));
  }

  row({ w, i, g, tree }, t, fill, fromIndex, sp) {
    return div()
      .child(
        h_flex()
          .gap(9)
          .child(div().child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  compact({ w }, t, fill) {
    return div().child(w.name);
  }
}
`;

test("addServerDots: the space row ends with the dot, after the git tail", () => {
  const out = addServerDots(SPACES);
  assert.match(out, /^import \{ spaces, shared \} from "herdr";\nimport \{ argusServerDot \} from "\.\/space-servers-view\.js";$/m);
  assert.ok(out.includes([
    "          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())",
    "          .children(argusServerDot(w, t)),",
    "      );",
  ].join("\n")));
  assert.doesNotMatch(out.slice(out.indexOf("compact(")), /argusServerDot/);
  assert.ok(parses(out));
});

test("addServerDots: works on a tail line without a trailing comma", () => {
  const out = addServerDots(SPACES.replace("div().flex_1()),\n      );", "div().flex_1())\n      );"));
  assert.ok(out.includes("          .children(argusServerDot(w, t))\n      );"));
  assert.ok(parses(out));
});

test("addServerDots: applies after the space style hooks, and they apply after it", () => {
  for (const out of [addServerDots(addStyleMarks(SPACES)), addStyleMarks(addServerDots(SPACES))]) {
    assert.match(out, /argusServerDot\(w, t\)/);
    assert.match(out, /argusMark\(w, fill\)/);
    assert.ok(parses(out));
  }
});

test("addServerDots: refuses a missing, doubled or misplaced anchor", () => {
  for (const [anchor, changed] of [
    ['import { spaces, shared } from "herdr";', 'import * as herdr from "herdr";'],
    ["row({ w, i, g, tree }, t, fill, fromIndex, sp) {", "row(r, t, fill) {"],
    [".child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),", ".child(this.tail(g)),"],
  ]) {
    assert.throws(() => addServerDots(SPACES.replace(anchor, changed)), ServerDotError, anchor);
  }
  const doubled = SPACES.replace("return div().child(w.name);\n  }\n}", "return div().child(\n      div()\n        .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),\n    );\n  }\n}");
  assert.throws(() => addServerDots(doubled), ServerDotError);
  const before = SPACES.replace(".child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),", ".child(div()),")
    .replace("return h_flex().child(String(g.ahead));", "return h_flex().child(\n      div()\n        .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),\n    );");
  assert.throws(() => addServerDots(before), /not in the space row/);
});

test("SERVER_DOT_FILES: the view hook and the lib files it imports", () => {
  assert.deepEqual(SERVER_DOT_FILES, {
    "space-servers-view.js": "lib/space-servers-view.js",
    "space-servers.js": "lib/space-servers.js",
    "values.js": "lib/values.js",
    "mod-switch.js": "lib/mod-switch.js",
    "argus-file.js": "lib/argus-file.js",
    "paths.js": "lib/paths.js",
  });
});

test("SERVER_DOT_FILES holds every local file the hook imports, and their imports", () => {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const source = readFileSync(new URL(`../lib/${name}`, import.meta.url), "utf8");
    for (const [, dep] of source.matchAll(/from "\.\/([\w-]+\.js)"/g)) visit(dep);
  };
  visit("space-servers-view.js");
  assert.deepEqual([...seen].sort(), Object.keys(SERVER_DOT_FILES).sort());
});
