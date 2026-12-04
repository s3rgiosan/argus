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
