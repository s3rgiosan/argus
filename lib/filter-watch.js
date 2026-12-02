// Empties a board's filter field when the scope or the focused space changes, or
// when the board shows again after it was hidden.

import { checking, focused, layout } from "herdr";
import { clearsFilter } from "./forge-board.js";
import { modShown } from "./layout-tree.js";

/** How often a board checks whether it is shown. It reads only Herdr state. */
export const FILTER_TICK = 1_000;

/**
 * Makes the check for one board copy. Call it from render and from a `FILTER_TICK` timer,
 * because a hidden board does not render. The clear runs in a task after the call.
 *
 * @param {string} mod The mod folder name of the board's layout block.
 * @param {{ set_value(value: string): void }} input The filter field.
 * @param {() => unknown} readScope Gives the board's scope now.
 * @returns {(cx: any) => void}
 */
export function createFilterWatch(mod, input, readScope) {
  /** @type {{scope: string, space: string | null, shown: boolean} | null} */
  let look = null;
  return (cx) => {
    const now = { scope: JSON.stringify(readScope()), space: focused()?.space ?? look?.space ?? null, shown: modShown(layout(), mod) };
    const clear = clearsFilter(look, now);
    look = now;
    if (!clear || checking()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      input.set_value("");
      cx.notify();
    });
  };
}
