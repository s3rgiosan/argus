// The Argus copies of the mods that Herdr's main layout uses since Herdr 0.1.19:
// `sheet-side` (the sidebar: spaces, agents, its top and foot), `sheet-tabs` (the
// tab row) and `sheet-pane` (the pane header). Each one has several files, so a
// copy takes every shipped file, and its own asset paths and the popups it opens
// on itself point to the copy, as Herdr's `mod.clone` does.

/** The sidebar copy and the shipped mod it is made from. */
export const SHEET_SIDE = "argus-sheet-side";
export const SHIPPED_SHEET_SIDE = "sheet-side";

/** The tab row copy and the shipped mod it is made from. */
export const SHEET_TABS = "argus-sheet-tabs";
export const SHIPPED_SHEET_TABS = "sheet-tabs";

/** The pane header copy and the shipped mod it is made from. */
export const SHEET_PANE = "argus-sheet-pane";
export const SHIPPED_SHEET_PANE = "sheet-pane";

const MARKER = "argus";

/** Shipped files that a copy leaves out: editor helpers that Herdr writes into every mod folder. */
export const SKIPPED_FILES = new Set(["gpui-kit.d.ts", "jsconfig.json", "mod.json"]);

/** Herdr's sheet mods changed so that a copy cannot be made. */
export class SheetCopyError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "SheetCopyError";
  }
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A source of the shipped mod with its own asset paths (`mods/<shipped>/`) and the popups
 * it opens on itself (`mod: "<shipped>"`) pointed to the copy.
 *
 * @param {string} source
 * @param {string} shipped
 * @param {string} copy
 * @returns {string}
 */
export function renameCopy(source, shipped, copy) {
  const name = escape(shipped);
  return source
    .replace(new RegExp(`(["'\`])mods/${name}/`, "g"), `$1mods/${copy}/`)
    .replace(new RegExp(`(\\bmod:\\s*)(["'])${name}\\2`, "g"), `$1$2${copy}$2`);
}

/**
 * The copy's `mod.json`: the shipped one, renamed, with a marker that says this script owns the folder.
 *
 * @param {object} shipped The shipped `mod.json`.
 * @param {string} fallback The title when the shipped one has none.
 * @returns {object}
 */
export function copyManifest(shipped, fallback) {
  const title = typeof shipped?.title === "string" && shipped.title !== "" ? shipped.title : fallback;
  return { ...shipped, title: `${title} (Argus)`, generated_by: MARKER };
}

/**
 * True when a mod folder holds a copy this script wrote, so it may be replaced.
 *
 * @param {object | null} manifest The folder's `mod.json`, or null when it has none.
 * @returns {boolean}
 */
export function ownsCopy(manifest) {
  return manifest?.generated_by === MARKER;
}

/**
 * A copy of `layout` where every block and every pane header that shows `shipped` shows `copy`.
 *
 * @param {object} layout
 * @param {string} shipped
 * @param {string} copy
 * @returns {object}
 */
export function useCopy(layout, shipped, copy) {
  const out = structuredClone(layout);
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.content?.mod === shipped) node.content.mod = copy;
    const header = node.content?.pane?.header;
    if (header?.content?.mod === shipped) header.content.mod = copy;
    for (const child of node.children ?? []) visit(child);
  };
  visit(out);
  return out;
}
