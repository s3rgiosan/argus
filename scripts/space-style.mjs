// The `argus-space-style` hooks of the sidebar copy `argus-sheet-side` (Herdr's
// `sheet-side` since Herdr 0.1.19): the space rows draw the emoji that the Space
// style popup stores, and the space menu's Color item opens that popup.

/** Herdr's sidebar no longer has the lines the space style hooks need. */
export class StyleError extends Error {
  constructor(reason) {
    super(`the space style hooks do not apply (${reason})`);
    this.name = "StyleError";
  }
}

/** The files the hooks need next to the copy's files: copy path to repo path. */
export const STYLE_FILES = {
  "space-style-view.js": "lib/space-style-view.js",
  "space-emoji.js": "lib/space-emoji.js",
  "values.js": "lib/values.js",
};

const HERDR_IMPORT = /^import \{[^}]*\} from "herdr";$/;

/**
 * The line of each anchor, found by its trimmed text. Each anchor must be on exactly one line.
 * @param {string[]} lines
 * @param {Record<string, (text: string) => boolean>} anchors
 * @returns {Record<string, number>}
 * @throws {StyleError}
 */
function findAnchors(lines, anchors) {
  const at = {};
  for (const [name, matches] of Object.entries(anchors)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new StyleError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  return at;
}

const indentOf = (line) => line.match(/^[ \t]*/)[0];

/** The anchors of `spaces.js`. The hooks reassign `w`, so it must be a parameter of both methods. */
const MARK_ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  row: (text) => text === "row({ w, i, g, tree }, t, fill, fromIndex, sp) {",
  compact: (text) => text === "compact({ w }, t, fill) {",
};

/**
 * `spaces.js` of Herdr's `sheet-side` with the stored emoji as each space's mark. A row
 * and a folded row draw the space with its emoji at the start of its name, where Herdr
 * takes the mark from. A worktree row draws a branch icon and keeps the plain name.
 * @param {string} source
 * @returns {string}
 * @throws {StyleError} When an anchor is missing or is on more than one line.
 */
export function addStyleMarks(source) {
  const lines = source.split("\n");
  const at = findAnchors(lines, MARK_ANCHORS);
  const body = (i) => `${indentOf(lines[i])}  `;
  const out = [];
  lines.forEach((line, i) => {
    out.push(line);
    if (i === at.herdrImport) out.push('import { argusStyled } from "./space-style-view.js";');
    if (i === at.row) out.push(`${body(i)}if (!tree) w = argusStyled(w);`);
    if (i === at.compact) out.push(`${body(i)}w = argusStyled(w);`);
  });
  return out.join("\n");
}

const COLOR_ITEM = '{ label: "Color", icon: "circle-check", action: () => { this.colors = !this.colors; this.colorAt = -1; } },';

/** The anchors of `menus.js`. The item uses `id`, the space of the menu. */
const MENU_ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  spaceId: (text) => text === "const { space: id } = this.options;",
  color: (text) => text === COLOR_ITEM,
};

/**
 * `menus.js` of Herdr's `sheet-side` with "Color and emoji…" in the place of the Color
 * item: it opens the Space style popup, which has Herdr's colors and more, and the emoji.
 * @param {string} source
 * @returns {string}
 * @throws {StyleError} When an anchor is missing, is on more than one line, or the item is not after the space id.
 */
export function addStyleMenu(source) {
  const lines = source.split("\n");
  const at = findAnchors(lines, MENU_ANCHORS);
  if (at.color < at.spaceId) throw new StyleError("the Color item is not in the space menu");
  const out = [];
  lines.forEach((line, i) => {
    if (i === at.color) out.push(`${indentOf(line)}argusStyleItem(id),`);
    else out.push(line);
    if (i === at.herdrImport) out.push('import { argusStyleItem } from "./space-style-view.js";');
  });
  return out.join("\n");
}
