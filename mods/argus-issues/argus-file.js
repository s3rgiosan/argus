// Reads and checks the settings in `argus.json`, the file in Herdr's app folder
// that people edit by hand. No Herdr imports, so Node can test it.

import { expandHome } from "./paths.js";
import { isObject } from "./values.js";

/** @typedef {{key: string, instructions: string|null, promptFile: string|null}} AccountSettings */

/** The ways a button shows: icon only, label only, or both. */
export const DISPLAYS = ["icons", "labels", "both"];
/** Errors that leave the other setting valid. */
export const ORDER_ERROR = "toolbar.order is not a list";
export const DISPLAY_ERROR = 'toolbar.display is not "icons", "labels" or "both"';
/**
 * The toolbar settings in the text of `argus.json`:
 * `{ "toolbar": { "order": [ids], "display": "icons" | "labels" | "both" } }`.
 * A missing, empty or blank file, or a missing key, gives the defaults
 * (`order: null`, `display: "both"`). Text that is not JSON gives the
 * defaults and an `error`. A value of the wrong type or an unknown `display`
 * gives an `error` and the default for that setting only; the other setting
 * keeps its valid value.
 *
 * @param {string | null | undefined} text
 * @returns {{ order: string[] | null, display: "icons" | "labels" | "both", error: string | null }}
 */
export function toolbarSettings(text) {
  const result = { order: null, display: "both", error: null };
  if (text === null || text === undefined || text.trim() === "") return result;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ...result, error: error.message };
  }
  if (!isObject(data)) return { ...result, error: "the file is not an object" };
  if (!("toolbar" in data)) return result;
  const toolbar = data.toolbar;
  if (!isObject(toolbar)) return { ...result, error: "toolbar is not an object" };
  if ("order" in toolbar) {
    if (Array.isArray(toolbar.order)) result.order = toolbar.order.filter((id) => typeof id === "string" && id !== "");
    else result.error = ORDER_ERROR;
  }
  if ("display" in toolbar) {
    if (DISPLAYS.includes(toolbar.display)) result.display = toolbar.display;
    else result.error ??= DISPLAY_ERROR;
  }
  return result;
}

/**
 * The review settings from the text of `argus.json`: `pullRequests.review.instructions`, text
 * added to every review prompt, `pullRequests.review.promptFile`, a file whose text replaces
 * the built-in prompt, and `pullRequests.review.accounts`, the same two settings per Claude Code
 * account folder, and `pullRequests.review.reportFolders`, the dot folders where report files may go.
 * `accounts` is keyed by the folder with `~` expanded and has no prototype; each entry
 * keeps its key as written. A key must be non-empty and expand to an absolute folder, and no two keys
 * may expand to the same folder. A missing file or key gives none and no error.
 * @param {string|null} text
 * @param {string} [home]
 * @returns {{instructions: string|null, promptFile: string|null, accounts: Record<string, AccountSettings>, reportFolders: string[], error: string|null}}
 */
export function reviewInstructions(text, home = "") {
  const none = { instructions: null, promptFile: null, accounts: {}, reportFolders: [], error: null };
  if (text === null || text === undefined || text.trim() === "") return none;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ...none, error: `argus.json is not valid JSON (${error instanceof Error ? error.message : String(error)})` };
  }
  const parent = data?.pullRequests;
  if (parent !== undefined && parent !== null && !isObject(parent)) return { ...none, error: "pullRequests is not an object" };
  const review = parent?.review;
  if (review !== undefined && review !== null && !isObject(review)) return { ...none, error: "pullRequests.review is not an object" };
  // Reads one text value of an object: null when missing or empty.
  const read = (source, key, name) => {
    const value = source?.[key];
    if (value === undefined || value === null) return { value: null };
    if (typeof value !== "string") return { error: `${name} is not text` };
    const trimmed = value.trim();
    return { value: trimmed === "" ? null : trimmed };
  };
  const instructions = read(review, "instructions", "pullRequests.review.instructions");
  if (instructions.error) return { ...none, error: instructions.error };
  const promptFile = read(review, "promptFile", "pullRequests.review.promptFile");
  if (promptFile.error) return { ...none, error: promptFile.error };
  const accounts = Object.create(null);
  const raw = review?.accounts;
  if (raw !== undefined && raw !== null) {
    if (typeof raw !== "object" || Array.isArray(raw)) return { ...none, error: "pullRequests.review.accounts is not an object" };
    const named = accountFolders(raw, home, "pullRequests.review.accounts");
    if (named.error) return { ...none, error: named.error };
    for (const { key, entry, folder, name } of named.list) {
      const text = read(entry, "instructions", `${name}.instructions`);
      if (text.error) return { ...none, error: text.error };
      const file = read(entry, "promptFile", `${name}.promptFile`);
      if (file.error) return { ...none, error: file.error };
      accounts[folder] = { key, instructions: text.value, promptFile: file.value };
    }
  }
  const folders = reportFolders(review?.reportFolders);
  if (folders.error) return { ...none, error: folders.error };
  return { instructions: instructions.value, promptFile: promptFile.value, accounts, reportFolders: folders.value, error: null };
}

/** Dot folders that hold what git, forges, editors and agents read or run. Compared in lowercase. */
const TOOL_FOLDERS = [".git", ".github", ".gitlab", ".claude", ".githooks", ".husky", ".vscode"];

/**
 * The dot folder names of `pullRequests.review.reportFolders`, trimmed, with no repeats, in file order.
 * Each entry is one folder name that starts with a dot and is not a folder of `TOOL_FOLDERS`.
 * @param {unknown} raw
 * @returns {{value: string[], error?: undefined} | {error: string}}
 */
function reportFolders(raw) {
  if (raw === undefined || raw === null) return { value: [] };
  if (!Array.isArray(raw)) return { error: "pullRequests.review.reportFolders is not a list" };
  const value = [];
  for (const [index, entry] of raw.entries()) {
    const name = `pullRequests.review.reportFolders[${index}]`;
    if (typeof entry !== "string") return { error: `${name} is not text` };
    const folder = entry.trim();
    if (!folder.startsWith(".") || folder.includes("/") || folder === "." || folder === "..") {
      return { error: `${name} must be one folder name that starts with a dot, for example ".drafts".` };
    }
    if (TOOL_FOLDERS.includes(folder.toLowerCase())) return { error: `${name} cannot be ${JSON.stringify(folder)}: tools read or run files in it.` };
    if (!value.includes(folder)) value.push(folder);
  }
  return { value };
}

/**
 * The entries of an object keyed by Claude Code account folder, in file order, each with its
 * folder (`~` expanded) and its name for messages. A key must be non-empty, not `__proto__`,
 * absolute or `~/`, and no two keys may expand to one folder. Each entry must be an object.
 * @param {Record<string, unknown>} raw
 * @param {string} home
 * @param {string} setting the setting's path, for messages
 * @returns {{list: {key: string, entry: Record<string, unknown>, folder: string, name: string}[], error?: undefined} | {error: string}}
 */
function accountFolders(raw, home, setting) {
  /** @type {Map<string, string>} */
  const named = new Map();
  const list = [];
  for (const [key, entry] of Object.entries(raw)) {
    const name = `${setting}[${JSON.stringify(key)}]`;
    const folder = expandHome(key, home);
    if (key.trim() === "") return { error: `${setting} has an empty key.` };
    if (key === "__proto__") return { error: `${name} is not a valid key.` };
    if (!folder.startsWith("/")) return { error: `${name} must be an absolute or ~/ folder.` };
    if (named.has(folder)) return { error: `${named.get(folder)} and ${name} name the same account folder.` };
    named.set(folder, name);
    if (!isObject(entry)) return { error: `${name} is not an object` };
    list.push({ key, entry: /** @type {Record<string, unknown>} */ (entry), folder, name });
  }
  return { list };
}

/**
 * `agents.accounts` from the text of `argus.json`: a `programs.json` key per Claude Code
 * account folder, so the agents lists show that entry's icon for the account's agents. Keyed by
 * the folder with `~` expanded, with no prototype; each entry keeps its key as written. A missing
 * file or key gives none and no error.
 * @param {string|null} text
 * @param {string} [home]
 * @returns {{accounts: Record<string, {key: string, program: string}>, error: string|null}}
 */
export function agentAccounts(text, home = "") {
  const none = { accounts: Object.create(null), error: null };
  if (text === null || text === undefined || text.trim() === "") return none;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ...none, error: `argus.json is not valid JSON (${error instanceof Error ? error.message : String(error)})` };
  }
  const agents = data?.agents;
  if (agents !== undefined && agents !== null && !isObject(agents)) return { ...none, error: "agents is not an object" };
  const raw = agents?.accounts;
  if (raw === undefined || raw === null) return none;
  if (!isObject(raw)) return { ...none, error: "agents.accounts is not an object" };
  const named = accountFolders(raw, home, "agents.accounts");
  if (named.error) return { ...none, error: named.error };
  const accounts = Object.create(null);
  for (const { key, entry, folder, name } of named.list) {
    const program = entry.program;
    if (typeof program !== "string") return { ...none, error: `${name}.program is not text` };
    if (program.trim() === "") return { ...none, error: `${name}.program is empty` };
    accounts[folder] = { key, program: program.trim() };
  }
  return { accounts, error: null };
}

/** A step id: a short name that names a tab, a file and a branch. */
export const JOB_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * @typedef {{id: string, instruction: string, agent: string, account: string|null, after: string[], wait: boolean, worktree: boolean}} JobStep
 * @typedef {{name: string, steps: JobStep[]}} JobTemplate
 */

/**
 * The job templates in the text of `argus.json`: `{ "jobs": { "templates": [{ name, steps }] } }`.
 * A step has `id`, `instruction` and `agent`, and optional `account` (a Claude Code account
 * folder, as written), `after` (step ids), `wait` and `worktree`. A missing key or blank text gives
 * no templates. A problem gives no templates and an `error` that names it. An `account` needs
 * `agent` to be `claude` and a folder that is absolute once `~` is expanded with `home`.
 *
 * @param {string|null|undefined} text
 * @param {string} [home]
 * @returns {{templates: JobTemplate[], error: string|null}}
 */
export function jobTemplates(text, home) {
  const none = { templates: [], error: null };
  if (text === null || text === undefined || text.trim() === "") return none;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ...none, error: `argus.json is not valid JSON (${error instanceof Error ? error.message : String(error)})` };
  }
  if (data?.jobs !== undefined && data?.jobs !== null && !isObject(data.jobs)) return { ...none, error: "jobs is not an object" };
  const extraJobs = isObject(data?.jobs) ? unknownKey(data.jobs, JOBS_KEYS) : undefined;
  if (extraJobs !== undefined) return { ...none, error: `jobs has an unknown key ${extraJobs}` };
  const raw = data?.jobs?.templates;
  if (raw === undefined || raw === null) return none;
  if (!Array.isArray(raw)) return { ...none, error: "jobs.templates is not a list" };
  const templates = [];
  const names = new Set();
  for (const [index, entry] of raw.entries()) {
    const read = readTemplate(entry, `jobs.templates[${index}]`, home);
    if (read.error) return { ...none, error: read.error };
    if (names.has(read.template.name)) return { ...none, error: `jobs.templates has two templates named ${read.template.name}` };
    names.add(read.template.name);
    templates.push(read.template);
  }
  return { templates, error: null };
}

const JOBS_KEYS = ["templates"];
const TEMPLATE_KEYS = ["name", "steps"];
const STEP_KEYS = ["id", "instruction", "agent", "account", "after", "wait", "worktree"];

// The first key of an entry that the format does not know.
const unknownKey = (entry, keys) => Object.keys(entry).find((key) => !keys.includes(key));

function readTemplate(entry, name, home) {
  if (!isObject(entry)) return { error: `${name} is not an object` };
  const extra = unknownKey(entry, TEMPLATE_KEYS);
  if (extra !== undefined) return { error: `${name} has an unknown key ${extra}` };
  const title = typeof entry.name === "string" ? entry.name.trim() : "";
  if (title === "") return { error: `${name}.name is empty` };
  if (!Array.isArray(entry.steps)) return { error: `${name}.steps is not a list` };
  if (entry.steps.length === 0) return { error: `${name} has no steps` };
  const steps = [];
  for (const [index, raw] of entry.steps.entries()) {
    const read = readStep(raw, `${name}.steps[${index}]`, home);
    if (read.error) return read;
    if (steps.some((other) => other.id === read.step.id)) return { error: `${name} has two steps named ${read.step.id}` };
    steps.push(read.step);
  }
  for (const [index, current] of steps.entries()) {
    const missing = current.after.find((id) => !steps.some((other) => other.id === id));
    if (missing !== undefined) return { error: `${name}.steps[${index}].after names missing step ${missing}` };
  }
  const cycle = findCycle(steps);
  if (cycle) return { error: `${name} has a cycle: ${cycle.join(", ")}` };
  return { template: { name: title, steps } };
}

function readStep(raw, name, home) {
  if (!isObject(raw)) return { error: `${name} is not an object` };
  const extra = unknownKey(raw, STEP_KEYS);
  if (extra !== undefined) return { error: `${name} has an unknown key ${extra}` };
  if (typeof raw.id !== "string" || !JOB_ID.test(raw.id)) return { error: `${name}.id is not a short name (a-z, 0-9 and -)` };
  const texts = {};
  for (const key of ["instruction", "agent"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") return { error: `${name}.${key} is not text` };
    texts[key] = (raw[key] ?? "").trim();
    if (texts[key] === "") return { error: `${name}.${key} is empty` };
  }
  if (raw.account !== undefined && raw.account !== null && typeof raw.account !== "string") return { error: `${name}.account is not text` };
  const account = typeof raw.account === "string" && raw.account.trim() !== "" ? raw.account.trim() : null;
  if (account !== null && texts.agent !== "claude") return { error: `${name}.account needs agent claude` };
  if (account !== null && !expandHome(account, home).startsWith("/")) return { error: `${name}.account must be an absolute or ~/ folder` };
  const after = raw.after ?? [];
  if (!Array.isArray(after) || after.some((id) => typeof id !== "string")) return { error: `${name}.after is not a list` };
  const flags = {};
  for (const key of ["wait", "worktree"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "boolean") return { error: `${name}.${key} is not true or false` };
    flags[key] = raw[key] === true;
  }
  return { step: { id: raw.id, instruction: texts.instruction, agent: texts.agent, account, after: [...new Set(after)], wait: flags.wait, worktree: flags.worktree } };
}

// Walks the `after` links of each step in template order. Returns the ids of the first cycle found, in walk order, or null.
function findCycle(steps) {
  const byId = new Map(steps.map((entry) => [entry.id, entry]));
  const done = new Set();
  const walk = (id, path) => {
    const at = path.indexOf(id);
    if (at >= 0) return path.slice(at);
    if (done.has(id)) return null;
    for (const next of byId.get(id).after) {
      const cycle = walk(next, [...path, id]);
      if (cycle) return cycle;
    }
    done.add(id);
    return null;
  };
  for (const entry of steps) {
    const cycle = walk(entry.id, []);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * The pairs of steps that can run at the same time and both work in the job folder, so both can edit the same files.
 * Two steps can run at the same time when neither one follows the other through `after`.
 *
 * @param {JobTemplate} template A template from `jobTemplates`, so it has no cycle.
 * @returns {[string, string][]}
 */
export function sharedFolderPairs(template) {
  const byId = new Map(template.steps.map((entry) => [entry.id, entry]));
  const follows = (id, earlier) => byId.get(id).after.some((before) => before === earlier || follows(before, earlier));
  const inFolder = template.steps.filter((entry) => !entry.worktree);
  const pairs = [];
  for (const [index, first] of inFolder.entries()) {
    for (const second of inFolder.slice(index + 1)) {
      if (!follows(first.id, second.id) && !follows(second.id, first.id)) pairs.push([first.id, second.id]);
    }
  }
  return pairs;
}

/** The Argus mods that `mods.disabled` can turn off. */
export const SWITCHABLE_MODS = [
  "argus-agents",
  "argus-artifacts",
  "argus-browser",
  "argus-claude-usage",
  "argus-dev-servers",
  "argus-issues",
  "argus-jobs",
  "argus-preview",
  "argus-pull-requests",
  "argus-space-groups",
  "argus-space-style",
  "argus-stay-awake",
  "argus-tsk",
];

/** Old mod names and the names they have now, so an old `mods.disabled` entry still counts. */
export const RENAMED_MODS = { "argus-markdown": "argus-preview" };

/** The name a mod has now: the new name for an old one in `RENAMED_MODS`, else `name` as it is. */
export function currentModName(name) {
  return typeof name === "string" && Object.hasOwn(RENAMED_MODS, name) ? RENAMED_MODS[name] : name;
}

/** The mods that always stay on. With one of them off, nothing could turn the others back on. */
export const ALWAYS_ON = ["argus-settings", "argus-toolbar"];

const MODS_KEYS = ["disabled"];

/**
 * The mods turned off in the text of `argus.json`: `{ "mods": { "disabled": [names] } }`.
 * A missing file, key or list turns no mod off. `disabled` keeps the names of
 * `SWITCHABLE_MODS` in file order, once each, even when `error` names a problem.
 * An old name in `RENAMED_MODS` counts as the mod's new name.
 * A name that is not an Argus mod, or one of `ALWAYS_ON`, is left out with an `error`.
 * A value of the wrong type gives no names and an `error`.
 * `readable` is false when the text cannot give a list at all: it is not JSON, not an
 * object, or `mods` or `mods.disabled` has the wrong type, or `mods` has an unknown key.
 * A mod that follows the file then keeps the list it had, so a half-written file turns
 * nothing back on.
 *
 * @param {string|null|undefined} text
 * @returns {{disabled: string[], error: string|null, readable: boolean}}
 */
export function modSwitches(text) {
  const none = { disabled: [], error: null, readable: true };
  const broken = (error) => ({ disabled: [], error, readable: false });
  if (text === null || text === undefined || text.trim() === "") return none;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return broken(`argus.json is not valid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  // The toolbar's check reports a file that is not an object.
  if (!isObject(data)) return broken(null);
  const mods = data.mods;
  if (mods === undefined || mods === null) return none;
  if (!isObject(mods)) return broken("mods is not an object");
  const extra = unknownKey(mods, MODS_KEYS);
  if (extra !== undefined) return broken(`mods has an unknown key ${extra}`);
  const raw = mods.disabled;
  if (raw === undefined || raw === null) return none;
  if (!Array.isArray(raw)) return broken("mods.disabled is not a list");
  const disabled = [];
  let error = null;
  for (const [index, item] of raw.entries()) {
    const name = `mods.disabled[${index}]`;
    const entry = currentModName(item);
    if (typeof entry !== "string") error ??= `${name} is not text`;
    else if (ALWAYS_ON.includes(entry)) error ??= `${name} cannot be ${entry}: the toolbar and the settings always stay on.`;
    else if (!SWITCHABLE_MODS.includes(entry)) error ??= `${name} is ${JSON.stringify(entry)}, which is not an Argus mod. mods.disabled takes Argus mod names only.`;
    else if (!disabled.includes(entry)) disabled.push(entry);
  }
  return { disabled, error, readable: true };
}

/**
 * The problems in the text of `argus.json`, one line each, with the same rules
 * that the mods use when they read the file. Blank text has no problems,
 * because the mods then use the defaults.
 *
 * @param {string} text
 * @param {string} home
 * @returns {string[]} Empty when the text is good.
 */
export function checkArgusFile(text, home) {
  if (text.trim() === "") return [];
  try {
    JSON.parse(text);
  } catch (error) {
    return [`argus.json is not valid JSON (${error instanceof Error ? error.message : String(error)})`];
  }
  const errors = [toolbarSettings(text).error, reviewInstructions(text, home).error, agentAccounts(text, home).error, jobTemplates(text, home).error, modSwitches(text).error];
  return errors.filter((error) => error !== null);
}
