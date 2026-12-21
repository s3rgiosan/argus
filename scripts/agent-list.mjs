// Patches for the agents list of Argus's copy of Herdr's `sheet-side` sidebar. The copy shows a
// Claude Code agent with the programs.json entry that `agents.accounts` in argus.json names for its account.

/** The files the copy needs next to its `main.js`: copy path to repo path. */
export const AGENT_LIST_FILES = {
  "agent-accounts-view.js": "lib/agent-accounts-view.js",
  "agent-accounts.js": "lib/agent-accounts.js",
  "argus-file.js": "lib/argus-file.js",
  "paths.js": "lib/paths.js",
  "values.js": "lib/values.js",
};

const HOOKS_IMPORT = 'import { argusAccountsInit, argusProgram } from "./agent-accounts-view.js";';
const HERDR_IMPORT = /^import \{[^}]*\} from "herdr";$/;

/** Herdr's agents list no longer has the lines the account hooks need. */
export class AgentListError extends Error {
  constructor(reason) {
    super(`the agent account hooks do not apply (${reason})`);
    this.name = "AgentListError";
  }
}

/**
 * The anchors of one agents list, found by their trimmed text, and the icon calls the hooks
 * change. Each anchor must be on exactly one line.
 * @typedef {{ anchors: Record<string, (text: string) => boolean>, iconCall: RegExp, iconName: string }} AgentListShape
 */

/** `agents.js` of Herdr's `sheet-side` sidebar: an `AgentList` class with `constructor(cx, persist)` and an `appIcon(program, size, t)` helper. */
const SHEET_AGENTS_SHAPE = {
  anchors: {
    herdrImport: (text) => HERDR_IMPORT.test(text),
    initCx: (text) => text === "constructor(cx, persist) {",
    init: (text) => text === "this.folded = new Set();",
    iconHelper: (text) => text === "function appIcon(program, size, t) {",
  },
  iconCall: /\bappIcon\((\w+)\.program, /g,
  iconName: "appIcon",
};

/** The files the snooze hook needs next to its `agents.js`: copy path to repo path. */
export const SNOOZE_FILES = {
  "agent-snooze-view.js": "lib/agent-snooze-view.js",
  "agent-holds.js": "lib/agent-holds.js",
  "mod-switch.js": "lib/mod-switch.js",
  "argus-file.js": "lib/argus-file.js",
  "paths.js": "lib/paths.js",
  "values.js": "lib/values.js",
};

const SNOOZE_IMPORT = 'import { argusSnoozed } from "./agent-snooze-view.js";';
const LIST_LINE = "const list = agents().map(agent => {";

/** Herdr's agents list no longer has the lines the snooze hook needs. */
export class AgentSnoozeError extends Error {
  constructor(reason) {
    super(`the agent snooze hook does not apply (${reason})`);
    this.name = "AgentSnoozeError";
  }
}

/**
 * The agents list of Herdr's `sheet-side` sidebar with the snooze hook: the import, and
 * `argusSnoozed(agents())` in place of `agents()` where `rows` builds its list. Everything the
 * list draws and the agent order it sets for Herdr come from that list.
 *
 * @param {string} source The shipped or already patched `mods/sheet-side/agents.js`.
 * @returns {string}
 * @throws {AgentSnoozeError} When the Herdr import or the list line is missing or is on more than one line.
 */
export function addSheetSnoozeHook(source) {
  const lines = source.split("\n");
  const find = (name, matches) => {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new AgentSnoozeError(`expected one ${name} line, found ${found.length}`);
    return found[0];
  };
  const herdrImport = find("herdrImport", (text) => HERDR_IMPORT.test(text));
  const list = find("list", (text) => text === LIST_LINE);
  const out = [];
  lines.forEach((line, i) => {
    out.push(i === list ? line.replace("agents().map(", "argusSnoozed(agents()).map(") : line);
    if (i === herdrImport) out.push(SNOOZE_IMPORT);
  });
  return out.join("\n");
}

/**
 * An agents list source with the account hooks: the import, `argusAccountsInit(this, cx)`
 * after the folded set, and `argusProgram(this, x)` in place of `x.program` in each icon call.
 * Every hook applies, or none does.
 * @param {string} source
 * @param {AgentListShape} shape
 * @returns {string}
 */
function accountHooks(source, { anchors, iconCall, iconName }) {
  const lines = source.split("\n");
  const at = {};
  for (const [name, matches] of Object.entries(anchors)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new AgentListError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  if ([...source.matchAll(iconCall)].length === 0) throw new AgentListError(`no ${iconName}(<agent>.program, …) call`);
  const indent = (i) => lines[i].match(/^[ \t]*/)[0];
  const out = [];
  lines.forEach((line, i) => {
    out.push(line.replace(iconCall, (_match, name) => `${iconName}(argusProgram(this, ${name}), `));
    if (i === at.herdrImport) out.push(HOOKS_IMPORT);
    if (i === at.init) out.push(`${indent(i)}argusAccountsInit(this, cx);`);
  });
  return out.join("\n");
}

/**
 * The agents list of Herdr's `sheet-side` sidebar with the account hooks: the import,
 * `argusAccountsInit(this, cx)` in the `AgentList` constructor, and `argusProgram(this, x)` in
 * place of `x.program` in each `appIcon(…)` call. Every hook applies, or none does.
 *
 * @param {string} source The shipped `mods/sheet-side/agents.js`.
 * @returns {string}
 * @throws {AgentListError} When an anchor is missing or is on more than one line, or no icon call is found.
 */
export function addSheetAccountHooks(source) {
  return accountHooks(source, SHEET_AGENTS_SHAPE);
}
