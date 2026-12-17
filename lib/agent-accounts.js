// Which Claude Code account an agent runs on, and the programs.json entry that the agents
// lists show for it.

import { expandHome } from "./paths.js";

const CONFIG_DIR = /(?:^|\s)CLAUDE_CONFIG_DIR=(\S+)/;

/**
 * The Claude Code account folder of a process, from its `ps eww -o command=` line: the value of
 * `CLAUDE_CONFIG_DIR` with `~` expanded and no trailing slash, else the default `<home>/.claude`.
 * A value with a space is read up to the space, because `ps` separates the variables with spaces.
 * @param {string} psText
 * @param {string} home
 * @returns {string}
 */
export function configDirOf(psText, home) {
  const value = CONFIG_DIR.exec(String(psText ?? ""))?.[1];
  if (!value) return `${home}/.claude`;
  const folder = expandHome(value, home);
  return folder.length > 1 ? folder.replace(/\/+$/, "") : folder;
}

/**
 * The Claude Code account folder of the process `pid`, from `ps eww`, or null when `ps` fails.
 * @param {(command: string, args: string[], options: {timeout: number}) => Promise<{code: number, stdout: string}>} exec
 * @param {number} pid
 * @param {string} home
 * @param {number} timeout in ms
 * @returns {Promise<string|null>}
 */
export async function accountFolderOf(exec, pid, home, timeout) {
  try {
    const reply = await exec("ps", ["eww", "-o", "command=", "-p", String(pid)], { timeout });
    return reply.code === 0 ? configDirOf(reply.stdout, home) : null;
  } catch {
    return null;
  }
}

/**
 * The program an agents list shows: for a Claude Code agent whose account folder has an entry in
 * `agents.accounts`, the `knownAgents()` entry that the setting names, else `program` as it is.
 * @param {object|null} program the agent's program from Herdr
 * @param {string|undefined} folder the agent's account folder
 * @param {Record<string, {program: string}>} accounts from `agentAccounts`
 * @param {Array<{key: string, name: string, icon: string|null, tint: boolean, tile: string|null, color: string|null}>} known from `knownAgents()`
 * @returns {object|null}
 */
export function accountProgram(program, folder, accounts, known) {
  if (program?.key !== "claude" || folder === undefined) return program;
  const wanted = Object.hasOwn(accounts, folder) ? accounts[folder].program : null;
  const entry = wanted === null ? undefined : known.find((k) => k.key === wanted);
  if (!entry) return program;
  return { ...program, key: entry.key, name: entry.name, icon: entry.icon, tint: entry.tint, tile: entry.tile, color: entry.color };
}

/**
 * The account lookups of an agents list as a plain value for shared state, so another copy of
 * the list (such as the hidden-tabs popup) starts with them and runs no `ps` for a known pid.
 * An address without a pid is left out. The addresses are sorted, so two lists with the same
 * lookups give the same JSON and do not write the shared value again.
 * @param {string|null} text argus.json as last read
 * @param {Array<object>} known from `knownAgents()`
 * @param {Map<string, string>} folders address to account folder
 * @param {Map<string, number>} pids address to the pid that folder came from
 * @returns {{text: string|null, known: Array<object>, agents: Record<string, {pid: number, folder: string}>}}
 */
export function accountCache(text, known, folders, pids) {
  const agents = {};
  for (const [address, folder] of [...folders].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const pid = pids.get(address);
    if (Number.isInteger(pid)) agents[address] = { pid, folder };
  }
  return { text, known, agents };
}

/**
 * A shared-state value written by `accountCache`, with bad agent entries dropped; null when the
 * value is missing or not that shape.
 * @param {unknown} value
 * @returns {{text: string|null, known: Array<object>, agents: Record<string, {pid: number, folder: string}>}|null}
 */
export function readAccountCache(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { text, known, agents } = /** @type {any} */ (value);
  if (text !== null && typeof text !== "string") return null;
  if (!Array.isArray(known) || !agents || typeof agents !== "object" || Array.isArray(agents)) return null;
  const kept = {};
  for (const [address, entry] of Object.entries(agents)) {
    if (Number.isInteger(entry?.pid) && typeof entry.folder === "string") kept[address] = { pid: entry.pid, folder: entry.folder };
  }
  return { text, known, agents: kept };
}
