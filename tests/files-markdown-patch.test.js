import { test } from "node:test";
import assert from "node:assert/strict";
import { FilesMarkdownError, addMarkdownOpen } from "../scripts/files-markdown.mjs";

const FILES = `import { View, div, svg } from "gpui-kit";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props } from "herdr";

const under = (root, path) => \`\${root.endsWith("/") ? root : root + "/"}\${path}\`;

export default class Files extends View {
  show(path, cx) {
    const context = this.context, root = this.root, on = this.on;
  }

  rows(prefix, depth, out, t) {
    for (const entry of this.entries.get(prefix) ?? []) {
      out.push(h_flex()
        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
        .child(entry.name));
    }
    return out;
  }
}
`;

test("addMarkdownOpen: a file click tries the Markdown preview first, then Herdr's preview", () => {
  const out = addMarkdownOpen(FILES);
  assert.match(out, /^import \{ spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props \} from "herdr";\nimport \{ argusOpenMarkdown \} from "\.\/markdown-open\.js";$/m);
  assert.match(
    out,
    /^\s+\.on_click\(\(_e, cx\) => entry\.dir \? this\.toggle\(path, cx\) : \(argusOpenMarkdown\(under\(this\.root, path\), this\.on\) \|\| this\.show\(path, cx\)\)\)$/m,
  );
  assert.equal(out.split("\n").length, FILES.split("\n").length + 1);
});

test("addMarkdownOpen: refuses a Files panel whose click, path helper or folder fields changed", () => {
  assert.throws(() => addMarkdownOpen(FILES.replace("this.show(path, cx))", "this.open(path, cx))")), FilesMarkdownError);
  assert.throws(() => addMarkdownOpen(FILES.replace("const under =", "const join =")), FilesMarkdownError);
  assert.throws(() => addMarkdownOpen(FILES.replace(' from "herdr";', ' from "herdr-kit";')), FilesMarkdownError);
  assert.throws(() => addMarkdownOpen(FILES.replace("root = this.root", "root = this.folder")), FilesMarkdownError);
  assert.throws(() => addMarkdownOpen(FILES.replace("on = this.on;", "on = this.machine;")), FilesMarkdownError);
});

test("addMarkdownOpen: refuses a Files panel where an anchor line appears twice", () => {
  const click = "        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))";
  assert.throws(() => addMarkdownOpen(FILES.replace(click, `${click}\n${click}`)), /expected one click line, found 2/);
});
