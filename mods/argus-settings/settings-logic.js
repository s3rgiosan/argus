// What the Settings panel says and does around a save or a revert of
// `argus.json`, and the rows of its Mods tab. No Herdr imports, so Node can test it.

import { SWITCHABLE_MODS, modSwitches } from "./argus-file.js";
import { withModSwitch } from "./mod-switch.js";
import { compareNames } from "./follow.js";

/** The text the panel shows when `argus.json` does not exist. */
export const TEMPLATE = `${JSON.stringify({ toolbar: { display: "both" } }, null, 2)}\n`;

/** The message when the file on disk is not the text the panel last read. */
export const CONFLICT = "argus.json changed on disk. Revert to load it, or copy your edits first.";

/** The message when a switch found the file changed on disk, with no unsaved edits: the window loaded the new file. */
export const MODS_CONFLICT = "argus.json changed on disk, so the switches now show the file. Click the switch again if you still want the change.";

/**
 * Whether the window takes the text it just read from disk: only when the text differs from
 * `base`, no read or write runs, and the editor has no unsaved edits. With unsaved edits the
 * window keeps them, and Save then reports the conflict.
 *
 * @param {{ base: string | null, onDisk: string | null, dirty: boolean, busy: boolean }} state
 */
export function takesDiskText({ base, onDisk, dirty, busy }) {
  return onDisk !== base && !dirty && !busy;
}

const ASKING = "Unsaved changes will be lost. Click Revert again to discard them.";
const MISSING = "argus.json does not exist yet. Save creates it.";
const UNSAVED = "Unsaved changes";

/**
 * Whether the editor text has edits: it differs from the file, or from the
 * template when the file does not exist (`base` null).
 *
 * @param {string} value The editor text.
 * @param {string | null} base The file text at the last read or save, or null.
 */
export function isDirty(value, base) {
  return value !== (base ?? TEMPLATE);
}

/**
 * What a click on Revert does: reload the file, or first ask when the editor
 * has unsaved changes. A second click while the panel asks reloads.
 *
 * @param {boolean} dirty
 * @param {boolean} asking
 * @returns {"reload" | "ask"}
 */
export function revertStep(dirty, asking) {
  return dirty && !asking ? "ask" : "reload";
}

/**
 * The message for a write that failed. When the file on disk is not the text
 * the write expected, the file changed under the panel.
 *
 * @param {string | null} expected The text the write expected on disk, null for a new file.
 * @param {string | null} onDisk The text on disk after the failure, null when the file is missing.
 * @param {string} message The reason the write gave.
 */
export function saveFailure(expected, onDisk, message) {
  if (onDisk !== expected) return CONFLICT;
  return `Could not save argus.json (${message})`;
}

/**
 * The status line under the editor: the ask before a revert, else an error,
 * else the problems that stopped a save, else the state of the text.
 *
 * @param {{ base: string | null, dirty: boolean, asking: boolean, problems: string[], saved: Date | null, error: string | null }} state
 * @returns {{ text: string, level: "dim" | "error" }}
 */
export function statusText({ base, dirty, asking, problems, saved, error }) {
  if (asking) return { text: ASKING, level: "dim" };
  if (error !== null) return { text: error, level: "error" };
  if (problems.length > 0) return { text: problems.join("\n"), level: "error" };
  if (base === null) return { text: MISSING, level: "dim" };
  if (dirty) return { text: UNSAVED, level: "dim" };
  if (saved !== null) return { text: `Saved at ${clock(saved)}`, level: "dim" };
  return { text: "", level: "dim" };
}

/** The time of `date` as HH:MM. */
function clock(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The title and the one-line description of each mod that can be turned off. */
const MOD_INFO = {
  "argus-agents": { title: "Overview", about: "The board of agents that need you." },
  "argus-artifacts": { title: "Artifacts", about: "The files that Claude Code agents write, to read, review and answer." },
  "argus-browser": { title: "Browser", about: "The live Playwright browser of an agent, in a pane beside it. Needs --bind in the Playwright MCP args. Off, open browser panes close." },
  "argus-claude-usage": { title: "Claude usage", about: "Plan limits of every Claude Code account." },
  "argus-dev-servers": { title: "Dev servers", about: "The dev server rows at the bottom of the sidebar." },
  "argus-issues": { title: "Issues", about: "GitHub and GitLab issues." },
  "argus-jobs": { title: "Jobs", about: "Jobs that several agents run from a template. Off, no job step starts." },
  "argus-preview": { title: "File preview", about: "Cmd-click a Markdown, HTML, text or data file in a terminal, or click a Markdown or HTML file in the Files panel, to read it in a pane. Off, the click opens the file as before." },
  "argus-pull-requests": { title: "Pull requests", about: "GitHub pull requests and GitLab merge requests." },
  "argus-space-groups": { title: "Space groups", about: "Named groups of spaces in the sidebar." },
  "argus-space-style": { title: "Space style", about: "Space colors and emoji. Off, the sidebar shows Herdr's own marks and Color item." },
  "argus-stay-awake": { title: "Stay awake", about: "The coffee-cup button that keeps the display awake." },
  "argus-tsk": { title: "Tasks", about: "The tsk task board." },
};

/** The message when a switch is used while the editor has unsaved edits. */
export const EDITS_FIRST = "Save or revert your edits in the argus.json tab first.";

/**
 * The rows of the Mods tab: one per mod that can be turned off, A to Z by title.
 * With `installed`, only those mods; with null (unknown), every mod.
 *
 * @param {string|null} text The file text, null when the file is missing.
 * @param {Set<string>|null} installed
 * @returns {{name: string, title: string, about: string, on: boolean}[]}
 */
export function modRows(text, installed) {
  const off = modSwitches(text).disabled;
  return SWITCHABLE_MODS.filter((name) => installed === null || installed.has(name))
    .map((name) => ({ name, ...MOD_INFO[name], on: !off.includes(name) }))
    .sort((a, b) => compareNames(a.title, b.title));
}

/**
 * The text to write for a click on a mod's switch, or the reason it cannot be written.
 *
 * @param {{ base: string | null, dirty: boolean }} state The file text last read, and whether the editor has unsaved edits.
 * @param {string} name
 * @param {boolean} on The new state.
 * @returns {{text: string, error?: undefined} | {error: string}}
 */
export function switchText({ base, dirty }, name, on) {
  if (dirty) return { error: EDITS_FIRST };
  return withModSwitch(base, name, on);
}
