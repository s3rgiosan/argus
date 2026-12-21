import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOD,
  FILES_KEY,
  NOT_FOUND,
  TOO_LARGE,
  UNREADABLE,
  isPreviewPath,
  previewKind,
  clickTarget,
  withFile,
  fileName,
  folderOf,
  resolveDocLink,
  readState,
  touchesDoc,
  CACHE_DIR,
  splitDoc,
  diagramFile,
  isDarkColor,
  svgSize,
  fitSize,
  openCommand,
} from "../mods/argus-preview/preview.js";

const click = (link = {}, source = {}) => ({
  link: { kind: "file", raw: "plan.md", path: "/home/test/plan.md", ...link },
  source: { terminal: "1", machine: null, cwd: "/home/test", pane: "p1", tab: "t1", space: "s1", ...source },
});

test("the mod name and its shared key", () => {
  assert.equal(MOD, "argus-preview");
  assert.equal(FILES_KEY, "argus-preview.files");
});

test("isPreviewPath takes the files the preview shows, in any case", () => {
  for (const path of ["/home/test/plan.md", "/home/test/NOTES.MARKDOWN", "/home/test/a.mdx", "/home/test/draft.html", "/home/test/PAGE.HTM", "/home/test/readme.txt", "/home/test/run.log", "/home/test/data.json", "/home/test/a.yaml", "/home/test/b.YML", "/home/test/c.csv", "/home/test/d.tsv"]) {
    assert.equal(isPreviewPath(path), true, path);
  }
  for (const path of ["/home/test/plan.md.bak", "/home/test/main.js", "/home/test/shot.png", "/home/test/Makefile", "/home/test/.json"]) {
    assert.equal(isPreviewPath(path), false, path);
  }
});

test("previewKind: how the pane draws each file, and the word for its text", () => {
  assert.deepEqual(previewKind("/home/test/plan.md"), { view: "markdown", label: "Markdown" });
  assert.deepEqual(previewKind("/home/test/a.MDX"), { view: "markdown", label: "Markdown" });
  assert.deepEqual(previewKind("/home/test/draft.htm"), { view: "html", label: "HTML", language: "html" });
  assert.deepEqual(previewKind("/home/test/run.log"), { view: "code", label: "text", language: "log" });
  assert.deepEqual(previewKind("/home/test/notes.txt"), { view: "code", label: "text", language: "txt" });
  assert.deepEqual(previewKind("/home/test/data.json"), { view: "code", label: "JSON", language: "json" });
  assert.deepEqual(previewKind("/home/test/a.yml"), { view: "code", label: "YAML", language: "yaml" });
  assert.deepEqual(previewKind("/home/test/c.csv"), { view: "code", label: "CSV", language: "csv" });
  assert.deepEqual(previewKind("/home/test/d.tsv"), { view: "code", label: "TSV", language: "tsv" });
  assert.equal(previewKind("/home/test/main.js"), null);
});

test("clickTarget gives the path, tab and pane of a local Markdown click", () => {
  assert.deepEqual(clickTarget(click()), { path: "/home/test/plan.md", tab: "t1", pane: "p1" });
});

test("clickTarget gives null for clicks the mod does not handle", () => {
  assert.equal(clickTarget({ link: { kind: "url", raw: "https://example.com", url: "https://example.com" }, source: click().source }), null);
  assert.equal(clickTarget(click({ path: null })), null);
  assert.equal(clickTarget(click({}, { machine: "box" })), null);
  assert.equal(clickTarget(click({}, { pane: null })), null);
  assert.equal(clickTarget(click({}, { tab: null })), null);
  assert.equal(clickTarget(click({ path: "/home/test/main.js" })), null);
});

test("clickTarget takes HTML, text and data files too", () => {
  for (const path of ["/home/test/draft.html", "/home/test/run.log", "/home/test/data.json"]) {
    assert.deepEqual(clickTarget(click({ path })), { path, tab: "t1", pane: "p1" });
  }
});

test("withFile sets the tab's file and drops tabs without a preview", () => {
  const files = { t1: "/a.md", t2: "/b.md", t3: 5 };
  assert.deepEqual(withFile(files, "t1", "/c.md", new Set(["t1", "t2"])), { t1: "/c.md", t2: "/b.md" });
  assert.deepEqual(files, { t1: "/a.md", t2: "/b.md", t3: 5 });
});

test("withFile starts from nothing when the shared value is not an object", () => {
  assert.deepEqual(withFile(null, "t9", "/d.md", new Set()), { t9: "/d.md" });
  assert.deepEqual(withFile(["x"], "t9", "/d.md", new Set()), { t9: "/d.md" });
});

test("fileName and folderOf split a path", () => {
  assert.equal(fileName("/home/test/docs/plan.md"), "plan.md");
  assert.equal(folderOf("/home/test/docs/plan.md"), "/home/test/docs");
  assert.equal(folderOf("/plan.md"), "/");
});

test("resolveDocLink sends web links to the browser", () => {
  const from = "/home/test/docs/plan.md";
  assert.deepEqual(resolveDocLink("https://example.com/x", from), { kind: "web", url: "https://example.com/x" });
  assert.deepEqual(resolveDocLink("http://example.com", from), { kind: "web", url: "http://example.com" });
});

test("resolveDocLink resolves Markdown files against the shown file's folder", () => {
  const from = "/home/test/docs/plan.md";
  assert.deepEqual(resolveDocLink("next.md", from), { kind: "doc", path: "/home/test/docs/next.md" });
  assert.deepEqual(resolveDocLink("../notes/My%20Plan.md#step-2", from), { kind: "doc", path: "/home/test/notes/My Plan.md" });
  assert.deepEqual(resolveDocLink("./sub/./a.markdown", from), { kind: "doc", path: "/home/test/docs/sub/a.markdown" });
  assert.deepEqual(resolveDocLink("/home/test/other.md", from), { kind: "doc", path: "/home/test/other.md" });
  assert.deepEqual(resolveDocLink("file:///home/test/other.md", from), { kind: "doc", path: "/home/test/other.md" });
  assert.deepEqual(resolveDocLink("page.html", from), { kind: "doc", path: "/home/test/docs/page.html" });
});

test("resolveDocLink ignores links it does not open", () => {
  const from = "/home/test/docs/plan.md";
  for (const href of ["#section", "image.png", "mailto:octo-user@example.com", "javascript:x", "", "%E0%A4%A.md"]) {
    assert.equal(resolveDocLink(href, from), null, href);
  }
});

test("readState turns a read into the document or a note", () => {
  assert.deepEqual(readState("# Hi", null), { kind: "doc", text: "# Hi" });
  assert.deepEqual(readState(null, null), { kind: "note", text: NOT_FOUND });
  assert.deepEqual(readState(null, new Error("Text file exceeds 1 MiB")), { kind: "note", text: TOO_LARGE });
  assert.deepEqual(readState(null, new Error("denied")), { kind: "note", text: UNREADABLE });
});

test("touchesDoc matches the file by name, also under a resolved folder path", () => {
  const path = "/tmp/docs/plan.md";
  assert.equal(touchesDoc(["/tmp/docs/plan.md"], path), true);
  assert.equal(touchesDoc(["/private/tmp/docs/plan.md"], path), true);
  assert.equal(touchesDoc(["/private/tmp/docs/PLAN.md"], path), true);
  assert.equal(touchesDoc(["/private/tmp/docs/"], path), true);
  assert.equal(touchesDoc(["/private/tmp/docs/other.md"], path), false);
  assert.equal(touchesDoc(["/"], "/plan.md"), true);
});

test("the diagram cache folder", () => {
  assert.equal(CACHE_DIR, "argus-cache/markdown");
});

test("splitDoc cuts Mermaid blocks out of the document", () => {
  assert.deepEqual(splitDoc("# A\n\n```mermaid\ngraph TD\nA-->B\n```\n\nEnd\n"), [
    { kind: "md", text: "# A\n\n" },
    { kind: "mermaid", source: "graph TD\nA-->B", fence: "```mermaid\ngraph TD\nA-->B\n```\n" },
    { kind: "md", text: "\nEnd\n" },
  ]);
});

test("splitDoc takes any case, extra words and tilde fences", () => {
  assert.deepEqual(splitDoc("```Mermaid title\nflowchart LR\n```\n").map((part) => part.kind), ["mermaid"]);
  assert.deepEqual(splitDoc("~~~mermaid\nflowchart LR\n~~~\n"), [{ kind: "mermaid", source: "flowchart LR", fence: "~~~mermaid\nflowchart LR\n~~~\n" }]);
});

test("splitDoc leaves a Mermaid example inside a longer fence alone", () => {
  const text = "````markdown\n```mermaid\ngraph TD\n```\n````\n";
  assert.deepEqual(splitDoc(text), [{ kind: "md", text }]);
});

test("splitDoc keeps an unclosed Mermaid fence as Markdown", () => {
  const text = "Text\n```mermaid\ngraph TD\n";
  assert.deepEqual(splitDoc(text), [{ kind: "md", text }]);
});

test("splitDoc gives the whole text without Mermaid, and drops blank parts between diagrams", () => {
  assert.deepEqual(splitDoc("# Plan\n\n```js\nx\n```\n"), [{ kind: "md", text: "# Plan\n\n```js\nx\n```\n" }]);
  assert.deepEqual(splitDoc("```mermaid\na\n```\n\n```mermaid\nb\n```\n").map((part) => part.kind), ["mermaid", "mermaid"]);
});

test("diagramFile names a picture by theme and source", () => {
  assert.match(diagramFile("graph TD", true), /^[0-9a-f]{14}-dark\.svg$/);
  assert.equal(diagramFile("graph TD", true), diagramFile("graph TD", true));
  assert.match(diagramFile("graph TD", false), /-default\.svg$/);
  assert.notEqual(diagramFile("graph TD", true), diagramFile("graph LR", true));
});

test("isDarkColor reads the theme background", () => {
  for (const color of ["#000", "#1e1e2e", "#1e1e2eff", "nope"]) assert.equal(isDarkColor(color), true, color);
  for (const color of ["#fff", "#f5f5f5"]) assert.equal(isDarkColor(color), false, color);
});

test("svgSize reads the root viewBox", () => {
  assert.deepEqual(svgSize('<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg">'), { w: 400, h: 200 });
  assert.deepEqual(svgSize('<svg id="m" viewBox="-8 -8 416.5 216">'), { w: 416.5, h: 216 });
  assert.equal(svgSize("<svg width=\"10\">"), null);
  assert.equal(svgSize('<svg viewBox="0 0 0 10">'), null);
});

test("fitSize scales down to the width and never up", () => {
  assert.deepEqual(fitSize({ w: 800, h: 400 }, 400), { w: 400, h: 200 });
  assert.deepEqual(fitSize({ w: 300, h: 100 }, 400), { w: 300, h: 100 });
  assert.deepEqual(fitSize({ w: 300, h: 100 }, 0), { w: 300, h: 100 });
});

test("diagramFile hashes the drawing settings version, so older drawings are not reused", () => {
  assert.equal(diagramFile("graph TD", true), "183c43bdc95fc7-dark.svg");
});

test("splitDoc adds the link definitions of the whole document to every Markdown part", () => {
  const text = "See [a][x].\n\n```mermaid\ngraph TD\n```\n\nMore [b][y].\n\n[x]: https://example.com\n  [y]: https://example.org \"Title\"\n";
  const parts = splitDoc(text);
  assert.deepEqual(parts.map((part) => part.kind), ["md", "mermaid", "md"]);
  const defs = "[x]: https://example.com\n  [y]: https://example.org \"Title\"\n";
  assert.equal(parts[0].text, `See [a][x].\n\n\n${defs}`);
  assert.equal(parts[2].text, `\nMore [b][y].\n\n${defs}`);
});

test("splitDoc ignores link definitions inside fenced code and footnotes", () => {
  const text = "A\n\n```md\n[z]: https://example.com\n```\n\n```mermaid\ngraph TD\n```\n\nB\n\n[^1]: Note\n";
  const parts = splitDoc(text);
  assert.equal(parts[0].text, "A\n\n```md\n[z]: https://example.com\n```\n\n");
  assert.equal(parts[2].text, "\nB\n\n[^1]: Note\n");
});

test("splitDoc leaves the text alone when it has no Mermaid block", () => {
  const text = "[x]: https://example.com\n\nSee [x].\n";
  assert.deepEqual(splitDoc(text), [{ kind: "md", text }]);
});

test("splitDoc keeps an indented Mermaid fence inside its Markdown", () => {
  const text = "- item\n\n  ```mermaid\n  graph TD\n  ```\n\n- next\n";
  assert.deepEqual(splitDoc(text), [{ kind: "md", text }]);
});

test("openCommand opens a file with the system's default app on macOS and Linux only", () => {
  assert.deepEqual(openCommand("macos", "/home/test/plan.md"), { command: "open", args: ["/home/test/plan.md"] });
  assert.deepEqual(openCommand("linux", "/home/test/plan.md"), { command: "xdg-open", args: ["/home/test/plan.md"] });
  assert.equal(openCommand("windows", "/home/test/plan.md"), null);
  assert.equal(openCommand(undefined, "/home/test/plan.md"), null);
});

test("openCommand opens a file as text, so a script is shown and never run", () => {
  assert.deepEqual(openCommand("macos", "/home/test/run.sh", { asText: true }), { command: "open", args: ["-t", "/home/test/run.sh"] });
  // xdg-open has no way to say "as text".
  assert.equal(openCommand("linux", "/home/test/run.sh", { asText: true }), null);
  assert.equal(openCommand("windows", "/home/test/run.sh", { asText: true }), null);
});
