// What the Markdown preview needs to know where a file opens: its shared key,
// which paths it shows, the file of each tab, the tab and pane for a click in
// the Files panel, and where the focus goes back after that click. No Herdr
// imports, so Node can test it.

import { isObject } from "./values.js";

export const MOD = "argus-markdown";
/** Shared state: an object from tab id to the absolute path that tab's preview shows. */
export const FILES_KEY = "argus-markdown.files";

const MARKDOWN = /\.(md|markdown)$/i;
// An absolute path: "/" on macOS and Linux, a drive letter on Windows.
const ABSOLUTE = /^(\/|[A-Za-z]:[\\/])/;

/**
 * @param {string} path
 * @returns {boolean}
 */
export function isMarkdownPath(path) {
  return MARKDOWN.test(path);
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

/**
 * The file, tab and pane for a file clicked in the Files panel: a local
 * Markdown file opens in the focused tab, beside the focused pane, or beside
 * the tab's first pane when no pane of that tab has the focus. Null for any
 * other file, a folder on another machine, or a tab without panes.
 *
 * @param {string} path The absolute path of the clicked file.
 * @param {string | null | undefined} on The machine of the Files panel's folder; null on this computer.
 * @param {{ tab: string, pane: string | null } | null} focus `focused()`.
 * @param {{ pane: string, tab: string }[]} panes `panes()`.
 * @returns {{ path: string, tab: string, pane: string } | null}
 */
export function filesTarget(path, on, focus, panes) {
  if (on != null || !ABSOLUTE.test(path) || !isMarkdownPath(path) || !focus?.tab) return null;
  const inTab = panes.filter((pane) => pane.tab === focus.tab);
  const pane = inTab.find((pane) => pane.pane === focus.pane) ?? inTab[0];
  return pane ? { path, tab: focus.tab, pane: pane.pane } : null;
}

/**
 * The zoomed pane of `tab` that would hide the preview: a zoomed pane that is
 * not a preview pane. Null when no such pane is zoomed.
 *
 * @param {string} tab
 * @param {{ pane: string, tab: string, mod?: string, zoomed?: boolean }[]} panes `panes()`.
 * @returns {string | null}
 */
export function zoomedPane(tab, panes) {
  return panes.find((pane) => pane.tab === tab && pane.zoomed && pane.mod !== MOD)?.pane ?? null;
}

/**
 * The `pane.focus` arguments that put the focus back where `focused()` had it:
 * the focused pane, or the focused terminal when no pane has the focus (a
 * terminal in a layout block). Null when neither is known.
 *
 * @param {{ pane: string | null, terminal: string | null } | null} focus `focused()`.
 * @returns {{ pane: string } | { terminal: string } | null}
 */
export function focusBack(focus) {
  if (focus?.pane) return { pane: focus.pane };
  if (focus?.terminal) return { terminal: focus.terminal };
  return null;
}
