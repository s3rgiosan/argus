// The mark of a space in the Argus sidebar: the "No color" mark of a space, which `argus-space-style` stores apart from
// Herdr's space colors: in letter marks, the Argus sidebar draws the space's mark
// with no fill. Herdr's `space.colors` keeps the space's color for color marks,
// the space picker and Herdr's own sidebars. No Herdr imports, so Node can test it.

import { isObject } from "./values.js";
import { styledName } from "./space-emoji.js";

/** The shared key: per space id, true when its mark has no fill. */
export const CLEAR_KEY = "argus-space-style.clear";

/** A fully transparent color, the fill of a clear mark. */
export const CLEAR_FILL = "#00000000";

/**
 * True when space `id` is stored as clear.
 * @param {unknown} clear The shared `argus-space-style.clear`.
 * @param {string} id
 * @returns {boolean}
 */
export function isClear(clear, id) {
  return isObject(clear) && clear[id] === true;
}

/**
 * The stored clear marks with space `id` set or removed. It drops values that
 * are not true, and keeps every other space, also one `spaces()` does not list.
 * @param {unknown} clear The shared `argus-space-style.clear`.
 * @param {string} id
 * @param {boolean} on
 * @returns {Record<string, true>}
 */
export function clearPlan(clear, id, on) {
  const out = Object.fromEntries(Object.entries(isObject(clear) ? clear : {}).filter(([, value]) => value === true));
  if (on) out[id] = true;
  else delete out[id];
  return out;
}

/**
 * True when a layout's options show letter marks, the mode where a space's
 * stored emoji and clear mark show. Herdr names the choices "color" and "letter".
 * @param {unknown} options `layoutOptions()`
 * @returns {boolean}
 */
export function lettersIn(options) {
  return isObject(options) && options.space_marks === "letter";
}

/**
 * The space and fill a sidebar row draws. With letter marks: the stored emoji at
 * the start of the name, and no fill for a clear space. With color marks: as they are.
 * @param {{ id: string, name: string }} space
 * @param {string} fill The fill Herdr picked.
 * @param {{ letters: boolean, clear: boolean, emoji: string | null }} stored
 * @returns {{ w: { id: string, name: string }, fill: string }}
 */
export function markPlan(space, fill, { letters, clear, emoji }) {
  if (!letters) return { w: space, fill };
  return { w: emoji ? { ...space, name: styledName(space.name, emoji) } : space, fill: clear ? CLEAR_FILL : fill };
}
