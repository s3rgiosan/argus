// How much room the tab row and the toolbar share in Argus's layout, published by
// Argus's copy of Herdr's tab row so the toolbar can choose between labels, icons
// and a "N ›" chip the way Herdr's own tab row does.

import { setShared, shared, settings, layout } from "herdr";

/** The shared key that holds the room in layout px: the tab row's width plus the toolbar block's. */
export const TAB_ROOM_KEY = "argus.tabs.room";
const TOOLBAR_ID = "argus-toolbar";

/** The window zoom. Measured widths are in screen px; the layout and Herdr's tab row count in layout px. */
export function zoom() {
  return Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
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
 * Shares the room the tab row and the toolbar have together, once per change. The
 * two widths are read in the same call, so the sum stays the same while the toolbar
 * resizes its block: the tab row loses what the block gains. Call it from the row's
 * size handler, never from render.
 *
 * @param {number} width The tab row's measured width.
 */
export function argusTabWidth(width) {
  const block = find(layout(), TOOLBAR_ID)?.size?.px;
  const room = Math.round(width / zoom()) + (typeof block === "number" && block > 0 ? block : 0);
  if (Number.isFinite(room) && room > 0 && shared(TAB_ROOM_KEY) !== room) setShared(TAB_ROOM_KEY, room);
}
