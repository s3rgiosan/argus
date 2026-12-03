// The emoji icon of a space, which `argus-space-style` stores apart from the
// space's name, and the rule Herdr uses for the emoji a space name starts with.
// No Herdr imports, so Node can test it.

import { isObject } from "./values.js";

/** The shared key: per space id, the space's emoji. */
export const EMOJI_KEY = "argus-space-style.emojis";

// Herdr's rule for the leading emoji of a space name (mods/spaces, mods/sheet-side and
// mods/picker): the whole emoji, with joiners, skin tones, keycaps and flags.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

/**
 * The emoji that a space name starts with, by Herdr's rule, or null.
 * @param {string} name
 * @returns {string | null}
 */
export function leadingEmoji(name) {
  return EMOJI.exec(name ?? "")?.[0] ?? null;
}

const isEmoji = (value) => typeof value === "string" && value !== "" && leadingEmoji(value) === value;

/**
 * The stored emoji of space `id`, or null.
 * @param {unknown} emojis The shared `argus-space-style.emojis`.
 * @param {string} id
 * @returns {string | null}
 */
export function emojiOf(emojis, id) {
  const value = isObject(emojis) ? emojis[id] : null;
  return isEmoji(value) ? value : null;
}

/**
 * The stored emojis with `emoji` for space `id`, or without it when null. It
 * drops values that are not one whole emoji. It keeps the entries of every other
 * space, also one that `spaces()` does not list: a space on a machine that is
 * offline or still loading is missing from it for a while.
 * @param {unknown} emojis The shared `argus-space-style.emojis`.
 * @param {string} id
 * @param {string | null} emoji
 * @returns {Record<string, string> | null} null when `emoji` is not one whole emoji.
 */
export function emojiPlan(emojis, id, emoji) {
  if (emoji !== null && !isEmoji(emoji)) return null;
  const out = Object.fromEntries(Object.entries(isObject(emojis) ? emojis : {}).filter(([, value]) => isEmoji(value)));
  if (emoji === null) delete out[id];
  else out[id] = emoji;
  return out;
}

/**
 * The name a sidebar draws for a space with a stored emoji: the emoji, then the
 * name without its own leading emoji. Herdr's sidebar draws a name's leading
 * emoji as the space's mark, so the stored emoji becomes the mark.
 * @param {string} name
 * @param {string | null} emoji
 * @returns {string}
 */
export function styledName(name, emoji) {
  if (!emoji) return name;
  const own = leadingEmoji(name);
  const rest = (own ? name.slice(own.length) : name).trimStart();
  return rest ? `${emoji} ${rest}` : emoji;
}
