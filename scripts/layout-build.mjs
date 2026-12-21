// Builds the argus layout from Herdr's shipped main layout: Herdr's
// blocks stay as they are, with a keep-awake button and a toolbar beside the
// tab bar and a panel column for this repo's panel mods.

import { toolbarWidthFor } from "./toolbar-seed.mjs";
import { compareNames } from "../lib/follow.js";
import { currentModName } from "../lib/argus-file.js";

export const TOOLBAR_ID = "argus-toolbar";
/** The generated layout's name, which Herdr shows in Settings. */
export const LAYOUT_NAME = "Argus";
/** The name earlier versions wrote the layout under. */
export const LEGACY_NAME = "argus";
/** The `generated_by` value of a layout this script wrote. */
export const MARKER = "argus";
export const STAY_AWAKE_ID = "argus-stay-awake";
/** The block with no size in the tab row that runs the Jobs engine while the window is open. */
export const JOBS_ENGINE_ID = "argus-jobs-engine";
/** The dev servers block at the bottom of the sidebar; the mod sizes it to its rows. */
export const DEV_SERVERS_ID = "argus-dev-servers";
export const PANEL_ID = "argus-panel";
export const STACK_ID = "argus-panels";
const ROW_ID = "argus-tabs-row";
// The panel column's size, min and max used when Herdr's layout has no panel block (or leaves one out).
const PANEL_WIDTH = 368;
const PANEL_MIN = 280;
const PANEL_MAX = 900;
/** The keep-awake block's width in px: one 26 px icon button and 10 px of padding. */
export const STAY_AWAKE_WIDTH = 36;
/** The keep-awake block's width beside Herdr's `sheet-tabs`: its 28 px button and 10 px of padding. */
export const SHEET_STAY_AWAKE_WIDTH = 38;
/**
 * The height of the button line at the bottom of Herdr's `sheet-tabs` block (its
 * TAB_HEIGHT). The toolbar and keep-awake blocks put their buttons on that line.
 */
export const SHEET_TAB_ROW = 35;

/** The input layout already holds the blocks this script adds. */
export class ArgusBlocksError extends Error {
  constructor() {
    super("main.json already contains argus blocks");
    this.name = "ArgusBlocksError";
  }
}

/**
 * What to do with the layout files before writing `LAYOUT_NAME`: migrate a
 * generated legacy file, drop a generated legacy file that sits next to the
 * new one, or refuse a file the script did not write.
 *
 * @param {string[]} files Names in the layouts folder.
 * @param {(file: string) => boolean} ours Whether the script wrote that file.
 * @returns {{ migrate: boolean, removeLegacy: boolean, error: string | null }}
 */
export function planLayoutFile(files, ours) {
  const legacy = `${LEGACY_NAME}.json`;
  const current = `${LAYOUT_NAME}.json`;
  const hasLegacy = files.includes(legacy);
  const hasCurrent = files.includes(current);
  if (hasCurrent && !ours(current)) return { migrate: false, removeLegacy: false, error: `${current} was not written by this script` };
  if (hasLegacy && hasCurrent) return { migrate: false, removeLegacy: ours(legacy), error: null };
  if (hasLegacy && !ours(legacy)) return { migrate: false, removeLegacy: false, error: `${legacy} was not written by this script` };
  return { migrate: hasLegacy, removeLegacy: false, error: null };
}

/**
 * Whether `layout`, the parsed file `layouts/<name>.json`, is one this script
 * wrote. Herdr writes a personal layout again when it adds a link mod to it,
 * and keeps only the keys it knows, so `generated_by` goes. Such a layout
 * still counts: it has no `generated_by`, its `preview` is the picture this
 * script writes beside it, and it holds the toolbar block.
 *
 * @param {unknown} layout
 * @param {string} name The file name without `.json`.
 * @returns {boolean}
 */
export function isArgusLayout(layout, name) {
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) return false;
  if (layout.generated_by === MARKER) return true;
  return !Object.hasOwn(layout, "generated_by") && layout.preview === `layouts/${name}.svg` && find(layout, TOOLBAR_ID) !== null;
}

/**
 * Whether to rename the legacy layout state file (`.state/argus.json`) to the
 * new name: when it exists and the new name does not. On a case-insensitive
 * disk both names are the same file, so nothing moves.
 *
 * @param {{ legacy: boolean, target: boolean }} exists
 * @returns {{ migrate: boolean }}
 */
export function planStateFile({ legacy, target }) {
  return { migrate: legacy && !target };
}

/**
 * The panels the installed mods declare with `panel` in their mod.json.
 *
 * @param {{ name: string, manifest: { panel?: { label?: string, icon?: string } } }[]} entries
 * @returns {{ id: string, label: string, icon: string | null }[]}
 */
export function panelsFromManifests(entries) {
  return entries
    .filter(({ manifest }) => typeof manifest?.panel?.label === "string" && manifest.panel.label.trim())
    .map(({ name, manifest }) => ({
      id: name,
      label: manifest.panel.label.trim(),
      icon: safeIcon(manifest.panel.icon) ? `mods/${name}/${manifest.panel.icon}` : null,
    }))
    .sort((a, b) => compareNames(a.id, b.id));
}

/**
 * The mods the layout's root `link_handlers` lists, in order: the names the
 * current layout already lists whose mod is installed (an old mod name counts as
 * its new name, in the same place), then each installed Argus
 * mod whose mod.json declares `link_handlers`, A to Z. A rebuild keeps a link
 * mod that Herdr or the person added.
 *
 * @param {unknown} existing The current layout's `link_handlers`.
 * @param {{ name: string, manifest: { link_handlers?: unknown } }[]} entries The installed mods.
 * @returns {string[]}
 */
export function linkHandlersFor(existing, entries) {
  const installed = new Set(entries.map(({ name }) => name));
  const names = Array.isArray(existing)
    ? existing.map(currentModName).filter((name) => typeof name === "string" && installed.has(name))
    : [];
  const own = entries
    .filter(({ name, manifest }) => name.startsWith("argus-") && Array.isArray(manifest?.link_handlers) && manifest.link_handlers.length > 0)
    .map(({ name }) => name)
    .sort(compareNames);
  return [...new Set([...names, ...own])];
}

/**
 * The layout with the toolbar told to use the tab row's shared width (`tabRoom`). The build
 * calls it only when the tab row copy has the width hook, so the toolbar never reads a width
 * that nothing writes.
 *
 * @param {object} layout
 * @returns {object}
 */
export function withTabRoom(layout) {
  const out = structuredClone(layout);
  const toolbar = find(out, TOOLBAR_ID);
  if (toolbar?.content) toolbar.content.props = { ...toolbar.content.props, tabRoom: true };
  return out;
}

/**
 * Returns a new layout: `main` with the keep-awake button and the toolbar
 * beside its `tabs` block and a hidden panel column. The column goes right
 * after Herdr's own `panel` block when that block sits in a row (the rounded
 * `sheet` of Herdr 0.1.19), else at the end of the `work-body` row. It copies
 * its size, min and max, and its look, from Herdr's `panel` block, and each
 * layout option that changes Herdr's panel changes it the same way.
 *
 * @param {object} main Herdr's layouts/main.json.
 * @param {{ id: string, label: string, icon: string | null }[]} panels
 * @param {{ stayAwake?: boolean, jobs?: boolean, devServers?: boolean, display?: string }} [options] `stayAwake: false` leaves out the
 *   keep-awake button; `jobs: true` adds the Jobs engine block; `devServers: true` adds the dev servers block above the
 *   sidebar footer; `display` ("icons", "labels" or "both") sizes the toolbar block.
 * @returns {object}
 * @throws {Error} When `main` has no `tabs` block or no `work-body` row.
 */
export function buildLayout(main, panels, { stayAwake = true, jobs = false, devServers = false, display = "both" } = {}) {
  const out = structuredClone(main);
  if ([TOOLBAR_ID, STAY_AWAKE_ID, JOBS_ENGINE_ID, DEV_SERVERS_ID, PANEL_ID].some((id) => find(out, id))) throw new ArgusBlocksError();

  const tabsParent = parentOf(out, "tabs");
  if (!tabsParent) throw new Error("no tabs block");
  const body = find(out, "work-body");
  if (!body || !Array.isArray(body.children)) throw new Error("no work-body row");

  const index = tabsParent.children.findIndex((child) => child.id === "tabs");
  const tabs = tabsParent.children[index];
  // Herdr 0.1.19's tab row puts its buttons on a line at its bottom; the blocks beside it follow.
  const tabRow = tabs.content?.mod === "sheet-tabs" ? { tabRow: SHEET_TAB_ROW } : {};
  tabsParent.children[index] = {
    id: ROW_ID,
    type: "row",
    size: tabs.size ?? { px: 42 },
    resizable: false,
    children: [
      { ...tabs, size: { weight: 1 } },
      {
        id: TOOLBAR_ID,
        type: "block",
        size: { px: toolbarWidthFor(panels, display) },
        window_drag: true,
        content: { mod: TOOLBAR_ID, props: { panel: PANEL_ID, stack: STACK_ID, buttons: panels, ...tabRow } },
      },
      ...(stayAwake
        ? [{ id: STAY_AWAKE_ID, type: "block", size: { px: tabRow.tabRow ? SHEET_STAY_AWAKE_WIDTH : STAY_AWAKE_WIDTH }, window_drag: true, content: { mod: STAY_AWAKE_ID, ...(tabRow.tabRow ? { props: tabRow } : {}) } }]
        : []),
      // A copy starts the first time it shows, so this block starts the engine with the window, also when the Jobs panel never shows.
      ...(jobs ? [{ id: JOBS_ENGINE_ID, type: "block", size: { px: 0 }, window_drag: true, content: { mod: "argus-jobs", props: { view: "engine" } } }] : []),
    ],
  };

  const herdrPanel = find(main, "panel");
  const panelRow = parentOf(out, "panel");
  const row = panelRow?.type === "row" && Array.isArray(panelRow.children) ? panelRow : body;
  const at = row === body ? body.children.length : row.children.findIndex((child) => child.id === "panel") + 1;
  row.children.splice(at, 0, {
    id: PANEL_ID,
    type: "column",
    ...panelSize(herdrPanel),
    ...panelLook(herdrPanel),
    hidden: true,
    children: [
      {
        id: STACK_ID,
        type: "stack",
        ...(panels.length > 0 ? { active: panels[0].id } : {}),
        // `bare`, as Herdr gives its own panel mods: the column draws the corners, so a mod draws none.
        children: panels.map((panel) => ({ id: panel.id, type: "block", content: { mod: panel.id, props: { bare: true } } })),
      },
    ],
  });

  const sidebar = find(out, "sidebar");
  if (devServers && sidebar?.type === "column" && Array.isArray(sidebar.children)) {
    // Starts at 0 px; the mod sets its height to its rows with layout.resize.
    const footer = sidebar.children.findIndex((child) => child.id === "sidebar-footer");
    sidebar.children.splice(footer < 0 ? sidebar.children.length : footer, 0, {
      id: DEV_SERVERS_ID,
      type: "block",
      size: { px: 0 },
      min: 0,
      content: { mod: DEV_SERVERS_ID, props: { part: "sidebar" } },
    });
  }

  mirrorPanelOptions(out);
  return out;
}

/** The look fields of Herdr's panel block that the Argus panel column copies. */
const LOOK = ["background", "border", "corners", "padding", "radius", "shadow"];

/**
 * The look of the panel column: the look fields of Herdr's `panel` block.
 *
 * @param {object | null} herdrPanel
 * @returns {object}
 */
function panelLook(herdrPanel) {
  const look = {};
  for (const key of LOOK) if (herdrPanel && key in herdrPanel) look[key] = structuredClone(herdrPanel[key]);
  return look;
}

/**
 * Gives the panel column the look changes that each layout option makes to Herdr's
 * `panel` block (Herdr's pane gaps choices round it, for example). Changes in place.
 *
 * @param {object} layout
 */
function mirrorPanelOptions(layout) {
  const options = layout.options;
  if (!options || typeof options !== "object") return;
  for (const option of Object.values(options)) {
    const set = option?.set;
    if (!set || typeof set !== "object") continue;
    for (const patch of Object.values(set)) {
      if (!patch || typeof patch !== "object" || !patch.panel || PANEL_ID in patch) continue;
      // Only the look: an option that shows, hides or sizes Herdr's panel leaves the Argus panel alone.
      const look = panelLook(patch.panel);
      if (Object.keys(look).length > 0) patch[PANEL_ID] = look;
    }
  }
}

/**
 * The size, min and max of the panel column: copied from Herdr's `panel`
 * block, and the defaults for whatever that block leaves out.
 *
 * @param {object | null} herdrPanel
 * @returns {{ size: object, min: number, max: number }}
 */
function panelSize(herdrPanel) {
  const size = herdrPanel?.size;
  const usable = size && typeof size === "object" && !Array.isArray(size);
  return {
    size: usable ? structuredClone(size) : { px: PANEL_WIDTH },
    min: Number.isFinite(herdrPanel?.min) ? herdrPanel.min : PANEL_MIN,
    max: Number.isFinite(herdrPanel?.max) ? herdrPanel.max : PANEL_MAX,
  };
}

/** An icon path that stays inside the mod's folder. */
function safeIcon(icon) {
  return typeof icon === "string" && icon !== "" && !icon.startsWith("/") && !icon.split("/").includes("..");
}

function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
}

function parentOf(node, id) {
  for (const child of node?.children ?? []) {
    if (child.id === id) return node;
    const hit = parentOf(child, id);
    if (hit) return hit;
  }
  return null;
}
