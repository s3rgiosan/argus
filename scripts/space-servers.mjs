// The `argus-dev-servers` hook of the sidebar copy `argus-sheet-side` (Herdr's
// `sheet-side` since Herdr 0.1.19): a space row ends with a dot when the space has
// a live dev server, after the ahead and behind counts.

/** Herdr's sidebar no longer has the lines the dev server dot hook needs. */
export class ServerDotError extends Error {
  constructor(reason) {
    super(`the dev server dots do not apply (${reason})`);
    this.name = "ServerDotError";
  }
}

/** The files the hook needs next to the copy's files: copy path to repo path. */
export const SERVER_DOT_FILES = {
  "space-servers-view.js": "lib/space-servers-view.js",
  "space-servers.js": "lib/space-servers.js",
  "values.js": "lib/values.js",
  "mod-switch.js": "lib/mod-switch.js",
  "argus-file.js": "lib/argus-file.js",
  "paths.js": "lib/paths.js",
};

const HERDR_IMPORT = /^import \{[^}]*\} from "herdr";$/;
// The last child of a space row: the git tail (name, branch, ahead and behind counts), or a spacer.
const TAIL = /^(\.child\(g \? this\.gitTail\(g, tree, w\.name, t\) : div\(\)\.flex_1\(\)\))(,?)$/;

/**
 * The line of each anchor, found by its trimmed text. Each anchor must be on exactly one line.
 * @param {string[]} lines
 * @param {Record<string, (text: string) => boolean>} anchors
 * @returns {Record<string, number>}
 * @throws {ServerDotError}
 */
function findAnchors(lines, anchors) {
  const at = {};
  for (const [name, matches] of Object.entries(anchors)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new ServerDotError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  return at;
}

const ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  row: (text) => text === "row({ w, i, g, tree }, t, fill, fromIndex, sp) {",
  tail: (text) => TAIL.test(text),
};

/**
 * `spaces.js` of Herdr's `sheet-side` with a dot after the git tail of each space row
 * whose space has a live dev server. Folded rows in the rail get no dot.
 * @param {string} source
 * @returns {string}
 * @throws {ServerDotError} When an anchor is missing, is on more than one line, or the tail is not in a row.
 */
export function addServerDots(source) {
  const lines = source.split("\n");
  const at = findAnchors(lines, ANCHORS);
  if (at.tail < at.row) throw new ServerDotError("the git tail is not in the space row");
  const out = [];
  lines.forEach((line, i) => {
    if (i === at.tail) {
      const indent = line.match(/^[ \t]*/)[0];
      const [, child, comma] = TAIL.exec(line.trim());
      out.push(`${indent}${child}`, `${indent}.children(argusServerDot(w, t))${comma}`);
      return;
    }
    out.push(line);
    if (i === at.herdrImport) out.push('import { argusServerDot } from "./space-servers-view.js";');
  });
  return out.join("\n");
}
