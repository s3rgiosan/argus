// The hooks of `argus-space-style` in Argus's sidebar copy of Herdr's `sheet-side`:
// the space rows draw the stored emoji as the space's mark, and the space menu's
// Color item opens the Space style popup.

import { closeOverlay, openOverlay, props, shared } from "herdr";
import { EMOJI_KEY, emojiOf, styledName } from "./space-emoji.js";

/** The popup's mod and size, as in its `mod.json`. */
const POPUP = { mod: "argus-space-style", width: 340, height: 500 };

/**
 * The space as the sidebar draws it: with its stored emoji at the start of its
 * name, where Herdr's sidebar takes the mark from. Without one, the space itself.
 * @param {{ id: string, name: string }} space
 */
export function argusStyled(space) {
  const emoji = emojiOf(shared(EMOJI_KEY), space.id);
  return emoji ? { ...space, name: styledName(space.name, emoji) } : space;
}

/**
 * The space menu's item that opens the Space style popup for space `id`, in the
 * place of Herdr's Color item.
 * @param {string} id
 */
export function argusStyleItem(id) {
  return {
    label: "Color and emoji…",
    icon: "circle-check",
    action: () => {
      closeOverlay(props().overlay);
      openOverlay({ mod: POPUP.mod, kind: "dialog", width: POPUP.width, height: POPUP.height, props: { space: id } });
    },
  };
}
