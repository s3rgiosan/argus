// The Argus copy of Herdr's Files panel (`files`), made when argus-markdown is
// installed: a click on a local Markdown file opens it in the Markdown preview
// instead of Herdr's read-only text preview. Any other click works as before.

/** The Files panel copy and the shipped mod it is made from. */
export const FILES = "argus-files";
export const SHIPPED_FILES = "files";

/** Herdr's Files panel no longer has the lines the Markdown preview hook needs. */
export class FilesMarkdownError extends Error {
  constructor(reason) {
    super(`the Markdown preview hook does not apply (${reason})`);
    this.name = "FilesMarkdownError";
  }
}

/** The files the hook needs next to the copy's files: copy path to repo path. */
export const FILES_MARKDOWN_FILES = {
  "markdown-open.js": "lib/markdown-open.js",
  "markdown-target.js": "lib/markdown-target.js",
  "mod-switch.js": "lib/mod-switch.js",
  "argus-file.js": "lib/argus-file.js",
  "paths.js": "lib/paths.js",
  "values.js": "lib/values.js",
};

const HERDR_IMPORT = /^import \{[^}]*\} from "herdr";$/;
// The helper that joins the panel's folder and a path inside it.
const UNDER = /^const under = \(root, path\) => /;
// The line in Herdr's show() that reads the panel's folder and machine, the two fields the new click reads.
const FIELDS = "const context = this.context, root = this.root, on = this.on;";
// A row's click: a folder opens or closes, a file shows in Herdr's preview.
const CLICK = ".on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))";
const SHOW = "this.show(path, cx))";

/**
 * The line of each anchor, found by its trimmed text. Each anchor must be on exactly one line.
 * @param {string[]} lines
 * @param {Record<string, (text: string) => boolean>} anchors
 * @returns {Record<string, number>}
 * @throws {FilesMarkdownError}
 */
function findAnchors(lines, anchors) {
  const at = {};
  for (const [name, matches] of Object.entries(anchors)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new FilesMarkdownError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  return at;
}

const ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  under: (text) => UNDER.test(text),
  fields: (text) => text === FIELDS,
  click: (text) => text === CLICK,
};

/**
 * `main.js` of Herdr's `files` where a file click first offers the file to the
 * Markdown preview, and shows it in Herdr's preview when the preview does not take it.
 * The new click reads `this.root` and `this.on`, so the panel's own line that reads
 * them is an anchor too. When Herdr renames them, the patch is refused, so a click
 * never throws.
 * @param {string} source
 * @returns {string}
 * @throws {FilesMarkdownError} When an anchor is missing or is on more than one line.
 */
export function addMarkdownOpen(source) {
  const lines = source.split("\n");
  const at = findAnchors(lines, ANCHORS);
  const out = [];
  lines.forEach((line, i) => {
    if (i === at.click) {
      out.push(line.replace(SHOW, "(argusOpenMarkdown(under(this.root, path), this.on) || this.show(path, cx)))"));
      return;
    }
    out.push(line);
    if (i === at.herdrImport) out.push('import { argusOpenMarkdown } from "./markdown-open.js";');
  });
  return out.join("\n");
}
