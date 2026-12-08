// Patches for Argus's copy of Herdr's `sheet-tabs` tab row. A tab led by a Claude Code agent shows the icon of the
// programs.json entry that `agents.accounts` in argus.json names for the agent's account.

import { AGENT_LIST_FILES } from "./agent-list.mjs";

/** The files the copy needs next to its `main.js`: copy path to repo path. */
export const TAB_ROW_FILES = { ...AGENT_LIST_FILES, "tab-width.js": "lib/tab-width.js" };

const HOOKS_IMPORT = 'import { argusAccountsInit, argusProgram } from "./agent-accounts-view.js";';
const WIDTH_IMPORT = 'import { argusTabWidth } from "./tab-width.js";';
const WIDTH_LINE = "this.rowWidth = width;";
const HERDR_IMPORT = /^import \{[^}]*\} from "herdr";$/;
const INIT = /^init\((?:_props, cx)?\) \{$/;
const PROGRAM = "const program = lead?.program;";
const ACCOUNT_PROGRAM = "const program = argusProgram(this, { address: lead?.terminal, program: lead?.program });";

/** Herdr's tab row no longer has the lines the account hooks need. */
export class TabRowError extends Error {
  constructor(reason) {
    super(`the tab account hooks do not apply (${reason})`);
    this.name = "TabRowError";
  }
}

/** The lines of each anchor, found by their trimmed text. Each anchor must be on exactly one line. */
const ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  init: (text) => INIT.test(text),
};

/** The lines that read the lead pane's program: the tab row and, since Herdr 0.1.21, the hidden-tabs popup. */
const isProgram = (text) => text === PROGRAM;

/**
 * Herdr's tab row source with the account hooks: the import, `argusAccountsInit(this, cx)` at
 * the start of `init`, and the lead pane's program read through `argusProgram` on every line that
 * reads it (the tab row and the hidden-tabs popup). When the row stores its measured width
 * (`this.rowWidth = width;`, in `sheet-tabs`), the width also goes to `argusTabWidth`, so the toolbar can
 * follow it. A row without that line, or with it twice, is refused with the other hooks, so the
 * toolbar never reads a room that nothing writes. Only the icon reads that program; the tab name
 * keeps Herdr's program name. Every hook applies, or none does.
 *
 * @param {string} source The shipped `mods/sheet-tabs/main.js`.
 * @returns {string}
 * @throws {TabRowError} When the import or `init` anchor is missing or is on more than one line,
 *   or no line reads the lead pane's program.
 */
export function addTabAccountHooks(source) {
  const lines = source.split("\n");
  const at = {};
  for (const [name, matches] of Object.entries(ANCHORS)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new TabRowError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  const programs = new Set(lines.flatMap((line, i) => (isProgram(line.trim()) ? [i] : [])));
  if (programs.size === 0) throw new TabRowError("expected a program line, found 0");
  const widths = lines.flatMap((line, i) => (line.trim() === WIDTH_LINE ? [i] : []));
  if (widths.length !== 1) throw new TabRowError(`expected one row width line, found ${widths.length}`);
  const indent = (i) => lines[i].match(/^[ \t]*/)[0];
  const body = indent(at.init) + "  ";
  const out = [];
  lines.forEach((line, i) => {
    if (i === at.init) {
      out.push(`${indent(i)}init(_props, cx) {`, `${body}argusAccountsInit(this, cx);`);
      return;
    }
    out.push(programs.has(i) ? `${indent(i)}${ACCOUNT_PROGRAM}` : line);
    if (i === widths[0]) out.push(`${indent(i)}argusTabWidth(width);`);
    if (i === at.herdrImport) out.push(HOOKS_IMPORT, WIDTH_IMPORT);
  });
  return out.join("\n");
}
