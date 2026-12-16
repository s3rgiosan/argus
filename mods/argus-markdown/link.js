// A Cmd-click (Ctrl-click) on a local Markdown path in a terminal: the tab's
// preview pane shows that file. The pane opens to the right of the clicked
// terminal, or the tab's open preview pane takes the new file and the focus.

import { shared } from "herdr";
import { DISABLED_KEY, isModOff } from "./mod-switch.js";
import { openMarkdown } from "./markdown-open.js";
import { MOD, clickTarget } from "./preview.js";

/**
 * @param {{ link: object, source: object }} click What Herdr passes to a link handler.
 * @returns {Promise<"handled" | "pass">}
 */
export async function handleLink(click) {
  if (isModOff(shared(DISABLED_KEY), MOD)) return "pass";
  const target = clickTarget(click);
  if (!target) return "pass";
  openMarkdown(target);
  return "handled";
}
