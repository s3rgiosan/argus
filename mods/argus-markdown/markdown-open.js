// Opens a Markdown file in the Markdown preview: the tab's preview pane takes
// the file, or a new preview pane opens to the right of the given pane. A
// terminal click moves the focus to the preview. A click in the Files panel
// leaves the focus where it was.

import { shared, setShared, panes, run, focused } from "herdr";
import { DISABLED_KEY, isModOff } from "./mod-switch.js";
import { MOD, FILES_KEY, filesTarget, focusBack, withFile } from "./markdown-target.js";

/**
 * Without `focus`, the preview pane gets the focus. `focus` holds the
 * `pane.focus` arguments for the pane or terminal that has the focus now, and
 * keeps the focus there. An open preview then takes the file with no
 * `pane.focus`. A new preview pane takes the focus when `pane.split` makes it,
 * so `pane.focus` gives the focus back.
 *
 * @param {{ path: string, tab: string, pane: string }} target
 * @param {{ focus?: { pane: string } | { terminal: string } | null }} [options]
 */
export function openMarkdown(target, { focus = null } = {}) {
  const previews = panes().filter((pane) => pane.mod === MOD);
  const liveTabs = new Set(previews.map((pane) => pane.tab));
  liveTabs.add(target.tab);
  setShared(FILES_KEY, withFile(shared(FILES_KEY), target.tab, target.path, liveTabs));

  const open = previews.find((pane) => pane.tab === target.tab);
  if (open) {
    if (!focus) run("pane.focus", { pane: open.pane });
    return;
  }
  run("pane.split", { pane: target.pane, direction: "right", mod: MOD, props: { tab: target.tab } });
  if (focus) run("pane.focus", focus);
}

/**
 * The hook of the Files panel copy: opens a local Markdown file in the preview,
 * and leaves the focus on the pane or terminal that had it. The Files panel
 * follows the focused pane's folder, and a preview pane has none, so a focus
 * on the preview would move the panel to the space's folder.
 * False when the preview is off or does not take the file, so the panel shows
 * the file itself.
 *
 * @param {string} path The absolute path of the clicked file.
 * @param {string | null | undefined} on The machine of the panel's folder.
 * @returns {boolean}
 */
export function argusOpenMarkdown(path, on) {
  if (isModOff(shared(DISABLED_KEY), MOD)) return false;
  const focus = focused();
  const target = filesTarget(path, on, focus, panes());
  if (!target) return false;
  openMarkdown(target, { focus: focusBack(focus) });
  return true;
}
