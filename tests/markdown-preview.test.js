import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOD,
  FILES_KEY,
  NOT_FOUND,
  TOO_LARGE,
  UNREADABLE,
  isMarkdownPath,
  clickTarget,
  withFile,
  fileName,
  folderOf,
  resolveDocLink,
  readState,
  touchesDoc,
} from "../mods/argus-markdown/preview.js";

const click = (link = {}, source = {}) => ({
  link: { kind: "file", raw: "plan.md", path: "/home/test/plan.md", ...link },
  source: { terminal: "1", machine: null, cwd: "/home/test", pane: "p1", tab: "t1", space: "s1", ...source },
});

test("the mod name and its shared key", () => {
  assert.equal(MOD, "argus-markdown");
  assert.equal(FILES_KEY, "argus-markdown.files");
});

test("isMarkdownPath takes .md and .markdown in any case", () => {
  assert.equal(isMarkdownPath("/home/test/plan.md"), true);
  assert.equal(isMarkdownPath("/home/test/NOTES.MARKDOWN"), true);
  assert.equal(isMarkdownPath("/home/test/plan.md.bak"), false);
  assert.equal(isMarkdownPath("/home/test/readme.txt"), false);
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
  assert.equal(clickTarget(click({ path: "/home/test/a.txt" })), null);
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
