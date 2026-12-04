// The hooks of `argus-space-style` in Argus's sidebar copy of Herdr's `sheet-side`:
// in letter marks, the space rows draw the stored emoji as the space's mark and a
// clear mark with no fill; the space menu's Color item opens the Space style popup.
// While `argus-space-style` is off in `argus.json`, the hooks give Herdr's own marks
// and Color item.

import { closeOverlay, layoutOptions, openOverlay, props, shared, theme } from "herdr";
import { EMOJI_KEY, emojiOf } from "./space-emoji.js";
import { CLEAR_FILL, CLEAR_KEY, isClear, lettersIn, markPlan } from "./space-clear.js";
import { DISABLED_KEY, isModOff } from "./mod-switch.js";

/** The popup's mod and size, as in its `mod.json`. With color marks it shows only the colors, so it is shorter. */
const POPUP = { mod: "argus-space-style", width: 340, height: 500, colorsHeight: 250 };

/** True while `argus-space-style` is turned off in `argus.json`. */
const styleOff = () => isModOff(shared(DISABLED_KEY), POPUP.mod);

/** True when the sidebar shows letter marks, the mode where a space's emoji and clear mark show. */
const lettersOn = () => lettersIn(layoutOptions());

/**
 * The space and fill a sidebar row draws, from the stored marks (`markPlan`).
 * @param {{ id: string, name: string }} space
 * @param {string} fill The fill Herdr picked.
 */
export function argusMark(space, fill) {
  if (styleOff()) return { w: space, fill };
  return markPlan(space, fill, {
    letters: lettersOn(),
    clear: isClear(shared(CLEAR_KEY), space.id),
    emoji: emojiOf(shared(EMOJI_KEY), space.id),
  });
}

/**
 * The letter's color on a mark: the theme's text color on a clear mark, else Herdr's.
 * @param {string} fill
 * @param {string} herdr The color Herdr picked for this fill.
 */
export function argusMarkText(fill, herdr) {
  if (styleOff()) return herdr;
  return fill === CLEAR_FILL ? theme().foreground : herdr;
}

/**
 * The space menu's item that opens the Space style popup for space `id`, in the
 * place of Herdr's Color item: "Color and emoji…" with letter marks, else "Color".
 * While the mod is off, Herdr's own item.
 * @param {string} id
 * @param {object} herdr Herdr's Color item.
 */
export function argusStyleItem(id, herdr) {
  if (styleOff()) return herdr;
  // With color marks the popup offers only colors, so the item says only that.
  const letters = lettersOn();
  return {
    label: letters ? "Color and emoji…" : "Color",
    icon: "circle-check",
    action: () => {
      closeOverlay(props().overlay);
      const height = letters ? POPUP.height : POPUP.colorsHeight;
      openOverlay({ mod: POPUP.mod, kind: "dialog", width: POPUP.width, height, props: { space: id } });
    },
  };
}
