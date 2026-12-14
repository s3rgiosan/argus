// A Cmd-click (Ctrl-click) on a local Markdown path in a terminal: the tab's
// preview pane shows that file. The pane opens to the right of the clicked
// terminal, or the tab's open preview pane takes the new file and the focus.

import { shared, setShared, panes, run } from "herdr";
import { DISABLED_KEY, isModOff } from "./mod-switch.js";
import { MOD, FILES_KEY, clickTarget, withFile } from "./preview.js";

/**
 * @param {{ link: object, source: object }} click What Herdr passes to a link handler.
 * @returns {Promise<"handled" | "pass">}
 */
export async function handleLink(click) {
  if (isModOff(shared(DISABLED_KEY), MOD)) return "pass";
  const target = clickTarget(click);
  if (!target) return "pass";

  const previews = panes().filter((pane) => pane.mod === MOD);
  const liveTabs = new Set(previews.map((pane) => pane.tab));
  liveTabs.add(target.tab);
  setShared(FILES_KEY, withFile(shared(FILES_KEY), target.tab, target.path, liveTabs));

  const open = previews.find((pane) => pane.tab === target.tab);
  if (open) run("pane.focus", { pane: open.pane });
  else run("pane.split", { pane: target.pane, direction: "right", mod: MOD, props: { tab: target.tab } });
  return "handled";
}
