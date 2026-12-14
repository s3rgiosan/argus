// What the Markdown preview knows without Herdr: which terminal clicks it
// handles, the file of each tab, where a link inside a document leads, and the
// note for a file it cannot show. No Herdr imports, so Node can test it.

import { isObject } from "./values.js";

export const MOD = "argus-markdown";
/** Shared state: an object from tab id to the absolute path that tab's preview shows. */
export const FILES_KEY = "argus-markdown.files";

export const NOT_FOUND = "File not found";
export const TOO_LARGE = "File too large to preview (over 1 MiB)";
export const UNREADABLE = "Cannot read this file";

const MARKDOWN = /\.(md|markdown)$/i;

/**
 * @param {string} path
 * @returns {boolean}
 */
export function isMarkdownPath(path) {
  return MARKDOWN.test(path);
}

/**
 * The file, tab and pane of a terminal click the preview handles: a local
 * Markdown file clicked in a terminal that is in a tab. Null for any other click.
 *
 * @param {{ link: { kind: string, path?: string | null }, source: { machine: string | null, pane: string | null, tab: string | null } }} click
 * @returns {{ path: string, tab: string, pane: string } | null}
 */
export function clickTarget({ link, source }) {
  if (link.kind !== "file" || typeof link.path !== "string") return null;
  if (source.machine !== null || !source.pane || !source.tab) return null;
  if (!isMarkdownPath(link.path)) return null;
  return { path: link.path, tab: source.tab, pane: source.pane };
}

/**
 * A new files object with `tab` set to `path`. It keeps only the entries of
 * tabs in `liveTabs`, so tabs whose preview pane closed drop out.
 *
 * @param {unknown} files `shared(FILES_KEY)`.
 * @param {string} tab
 * @param {string} path
 * @param {Set<string>} liveTabs The tabs that have a preview pane.
 * @returns {Record<string, string>}
 */
export function withFile(files, tab, path, liveTabs) {
  /** @type {Record<string, string>} */
  const next = {};
  if (isObject(files)) {
    for (const [key, value] of Object.entries(files)) {
      if (typeof value === "string" && liveTabs.has(key)) next[key] = value;
    }
  }
  next[tab] = path;
  return next;
}

/** The last part of a path. */
export function fileName(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The folder of a path; "/" for a file at the root. */
export function folderOf(path) {
  const at = path.lastIndexOf("/");
  return at <= 0 ? "/" : path.slice(0, at);
}

/**
 * True when a folder watch batch names the file at `path` or its folder. It
 * compares the last part only, ignoring case, because macOS reports paths with
 * symbolic links resolved (`/tmp` as `/private/tmp`) and in the case on disk.
 *
 * @param {string[]} changed The paths a watch gave.
 * @param {string} path The shown file.
 * @returns {boolean}
 */
export function touchesDoc(changed, path) {
  const name = fileName(path).toLowerCase();
  const folder = fileName(folderOf(path)).toLowerCase();
  return changed.some((changedPath) => {
    const clean = changedPath.replace(/\/+$/, "");
    const last = fileName(clean).toLowerCase();
    return last === name || last === folder;
  });
}

/** An absolute path with "." and ".." parts collapsed. */
function normalize(path) {
  const parts = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/**
 * Where a link in the document at `from` leads: a web page for http and https,
 * a Markdown file (absolute, `file://`, or relative to the document's folder),
 * or null for anything else.
 *
 * @param {string} href
 * @param {string} from The absolute path of the shown document.
 * @returns {{ kind: "web", url: string } | { kind: "doc", path: string } | null}
 */
export function resolveDocLink(href, from) {
  const link = String(href).trim();
  if (/^https?:\/\//i.test(link)) return { kind: "web", url: link };

  let target = link.replace(/[#?].*$/, "");
  if (/^file:\/\//i.test(target)) target = target.slice("file://".length);
  else if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  if (target === "") return null;

  try {
    target = decodeURIComponent(target);
  } catch {
    return null;
  }
  const path = normalize(target.startsWith("/") ? target : `${folderOf(from)}/${target}`);
  return isMarkdownPath(path) ? { kind: "doc", path } : null;
}

/**
 * The document, or the note to show, for one read of the file.
 *
 * @param {string | null} text What `readTextFile` gave.
 * @param {unknown} error What it threw, or null.
 * @returns {{ kind: "doc", text: string } | { kind: "note", text: string }}
 */
export function readState(text, error) {
  if (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: "note", text: /exceeds 1 MiB/.test(message) ? TOO_LARGE : UNREADABLE };
  }
  if (text === null) return { kind: "note", text: NOT_FOUND };
  return { kind: "doc", text };
}
