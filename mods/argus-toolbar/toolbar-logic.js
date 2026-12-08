// What the toolbar shows as open and what a click does. No Herdr imports, so
// Node can test it.

import { ORDER_ERROR, DISPLAY_ERROR } from "./argus-file.js";

export { POLL_MS, SETTLE_MS, touchesFile, waitAfter } from "./mod-switch.js";

/** The toolbar's padding to the right of its buttons. */
const BAR_PAD = 10;

/**
 * Whether `target` is the panel shown now.
 *
 * @param {object} tree The shown layout, from `layout()`.
 * @param {{ panel: string, stack: string }} ids The panel column and its stack.
 * @param {string} target A child id of the stack.
 */
export function isOpen(tree, ids, target) {
  const panel = find(tree, ids.panel);
  const stack = find(tree, ids.stack);
  return Boolean(panel) && !panel.hidden && stack?.active === target;
}

/**
 * The app commands for a click on `target`'s button: hide the panel when it
 * is the one shown, else show it with `target` selected.
 *
 * @param {object} tree
 * @param {{ panel: string, stack: string }} ids
 * @param {string} target
 * @returns {[string, Record<string, unknown>][]}
 */
export function clickCommands(tree, ids, target) {
  if (isOpen(tree, ids, target)) return [["layout.hide", { id: ids.panel }]];
  return [
    ["layout.select", { stack: ids.stack, child: target }],
    ["layout.show", { id: ids.panel }],
  ];
}

/**
 * The toast for a settings `error` from `toolbarSettings` or `modSwitches`. An
 * invalid `order`, `display` or `mods` value alone leaves the other settings as
 * written; any other error means the whole file uses the defaults.
 *
 * @param {string} error
 * @returns {{ title: string, body: string, level: "warning" }}
 */
export function badFileToast(error) {
  const partial = error === ORDER_ERROR || error === DISPLAY_ERROR || error.startsWith("mods");
  return {
    title: partial ? "argus.json has invalid settings; using defaults for them" : "argus.json could not be read; using the default settings",
    body: error,
    level: "warning",
  };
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

/**
 * The width to resize the toolbar block to for a measured button row, or null
 * when the live layout has no such block, the measure is not a positive
 * number, or the block already has that width.
 *
 * @param {unknown} tree The shown layout, from `layout()`.
 * @param {string} id The toolbar block's id.
 * @param {unknown} measured The rendered button row's width in px.
 * @returns {number | null}
 */
export function measuredResize(tree, id, measured) {
  if (typeof measured !== "number" || !Number.isFinite(measured) || measured <= 0) return null;
  const node = find(tree, id);
  if (!node) return null;
  const px = Math.ceil(measured) + BAR_PAD;
  return node.size?.px === px ? null : px;
}

/**
 * The buttons of the mods that are on.
 *
 * @param {{ id: string }[] | undefined} buttons
 * @param {string[]} disabled The turned-off mods.
 */
export function shownButtons(buttons, disabled) {
  return (buttons ?? []).filter((button) => !disabled.includes(button.id));
}

/**
 * The app commands that hide the panel column when it shows a mod that is now off.
 *
 * @param {object} tree The shown layout, from `layout()`.
 * @param {{ panel: string, stack: string }} ids
 * @param {string[]} disabled
 * @returns {[string, Record<string, unknown>][]}
 */
export function hideDisabled(tree, ids, disabled) {
  const active = find(tree, ids.stack)?.active;
  if (typeof active !== "string" || !disabled.includes(active) || !isOpen(tree, ids, active)) return [];
  return [["layout.hide", { id: ids.panel }]];
}

/** The tab row's width, without the toolbar, that shows the labels: Herdr's own rule for its Files and Changes labels (110 px of tabs, 150 px of labels, 51 px of margins). */
export const LABELS_ROOM = 311;
/** Extra room the labels need to come back after the toolbar showed icons, so the buttons do not flip at the edge. */
export const LABELS_BACK = 24;

/**
 * The width of the toolbar's block for a mode, estimated from its buttons: 10 px of
 * padding, a 3 px gap between buttons, and per button its side padding, a 14 px icon,
 * the icon's gap and about 7 px per label character. A button without an icon shows
 * its label in every mode.
 *
 * @param {{ label: string, icon?: string | null }[]} buttons
 * @param {{ padding: number, gap: number }} size The button's side padding and icon gap.
 * @returns {{ both: number, icons: number }}
 */
export function estimateWidths(buttons, size) {
  const list = buttons ?? [];
  const add = (mode) =>
    list.reduce((sum, { label, icon }) => {
      const text = 7 * String(label ?? "").length;
      const slot = mode === "icons" && icon ? 0 : text + (icon ? size.gap : 0);
      return sum + 2 * size.padding + (icon ? 14 : 0) + slot;
    }, 0);
  const gaps = 3 * Math.max(0, list.length - 1);
  return { both: BAR_PAD + add("both") + gaps, icons: BAR_PAD + add("icons") + gaps };
}

/**
 * Whether the toolbar shows labels with its icons ("both") or icons only ("icons"),
 * from the room the tab row and the toolbar share. That room only changes with
 * the window, not with the toolbar's own mode. Without it (a tab row that does
 * not share it) the toolbar keeps the labels.
 *
 * @param {{ room: unknown, widths: { both: number, icons: number }, previous?: "both" | "icons" }} input
 *   `widths` is the toolbar block's width for each mode.
 * @returns {"both" | "icons"}
 */
export function responsiveDisplay({ room, widths, previous }) {
  if (!(typeof room === "number" && Number.isFinite(room) && room > 0)) return "both";
  return room - widths.both >= LABELS_ROOM + (previous === "icons" ? LABELS_BACK : 0) ? "both" : "icons";
}

/** The room kept for the tab row before the toolbar takes any: Herdr's 110 px of tabs, its two icon buttons (64 px) and 51 px of margins. */
export const TAB_MIN = 225;
/** The width of the "N ›" chip that lists the hidden buttons, with its gap to the last button. */
export const CHIP = 46;
const GAP = 3;

/**
 * How many buttons fit in the toolbar's `budget`. All of them when they fit;
 * otherwise as many as fit beside the "N ›" chip, possibly none.
 *
 * @param {unknown} budget The toolbar's width in px, with its padding.
 * @param {number[]} widths Each button's width, in the order they show.
 * @returns {number}
 */
export function fitCount(budget, widths) {
  if (typeof budget !== "number" || !Number.isFinite(budget)) return widths.length;
  const need = (k) => BAR_PAD + widths.slice(0, k).reduce((sum, w) => sum + w, 0) + GAP * Math.max(0, k - 1);
  if (need(widths.length) <= budget) return widths.length;
  let k = widths.length - 1;
  while (k > 0 && need(k) + GAP + CHIP > budget) k -= 1;
  return k;
}

/**
 * The toolbar's width budget: the shared room less the room kept for the tab
 * row. Null when the room is unknown, which means no limit.
 *
 * @param {unknown} room
 * @returns {number | null}
 */
export function toolbarBudget(room) {
  return typeof room === "number" && Number.isFinite(room) && room > 0 ? room - TAB_MIN : null;
}

/** The mod of Argus's copy of Herdr's tab row, the one that shares the room. */
const TAB_COPY = "argus-sheet-tabs";

/**
 * The shared room, or null when the layout does not use Argus's tab row copy. Herdr keeps shared
 * values between runs, so a value from an earlier layout must not count when no copy writes it now.
 *
 * @param {unknown} tree The shown layout.
 * @param {unknown} room The shared value.
 * @returns {number | null}
 */
export function sharedRoom(tree, room) {
  return typeof room === "number" && usesTabCopy(tree) ? room : null;
}

function usesTabCopy(node) {
  if (!node || typeof node !== "object") return false;
  if (node.content?.mod === TAB_COPY) return true;
  return (node.children ?? []).some(usesTabCopy);
}
