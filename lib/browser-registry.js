// The browsers that Playwright MCP servers share with `--bind`, and which agent
// runs each one. Playwright writes one JSON file per shared browser. No Herdr
// imports: the toolbar and the viewer program both use it.

import { descendantPids } from "./process-tree.js";

export const BROWSER_MOD = "argus-browser";
/** The end of the viewer's path in a terminal's argv. */
export const VIEWER = `/${BROWSER_MOD}/view.mjs`;

const GUID = /^browser@[\w-]+$/;
/** The viewer loads this library, so only an installed `playwright-core` package counts. */
const LIBRARY = /^\/.*\/node_modules\/playwright-core\/?$/;
const NODE = /\/node(?:js)?(?:-?\d[\d.]*)?$/;

/**
 * The folder where Playwright lists shared browsers, or null on a platform the viewer does not run on.
 * @param {string|undefined} platform
 * @param {string} home
 * @returns {string|null}
 */
export function registryDir(platform, home) {
  if (platform === "macos" || platform === "darwin") return `${home}/Library/Caches/ms-playwright/b`;
  if (platform === "linux") return `${home}/.cache/ms-playwright/b`;
  return null;
}

/** Whether a file name in the registry folder names a browser. */
export function isGuid(name) {
  return typeof name === "string" && GUID.test(name);
}

/**
 * The registry file `name`: a Chromium browser on a local socket. `"partial"` when the
 * text is not JSON, because a read can meet a half-written file, and null for
 * a browser the viewer cannot show.
 * @param {string|null} text
 * @param {string} name
 * @returns {{guid: string, endpoint: string, lib: string} | "partial" | null}
 */
export function parseDescriptor(text, name) {
  let value;
  try {
    value = JSON.parse(text ?? "");
  } catch {
    return "partial";
  }
  const guid = value?.browser?.guid;
  const { endpoint, playwrightLib: lib } = value ?? {};
  if (!isGuid(guid) || guid !== name || value.browser.browserName !== "chromium") return null;
  if (typeof endpoint !== "string" || !endpoint.startsWith("/") || typeof lib !== "string" || !LIBRARY.test(lib)) return null;
  return { guid, endpoint, lib };
}

/** The `lsof` arguments that list the processes with one of these sockets open. */
export function ownerArgs(endpoints) {
  return ["-Fpn", "--", ...endpoints];
}

/**
 * Socket path to pid, from the output of `lsof` with `ownerArgs`.
 * @param {string} text
 * @returns {Map<string, number>}
 */
export function parseOwners(text) {
  const owners = new Map();
  let pid = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    if (line[0] !== "n" || !Number.isInteger(pid)) continue;
    // Linux adds the socket type after the path.
    const path = line.slice(1).replace(/ type=\w+.*$/, "");
    if (path.startsWith("/") && !owners.has(path)) owners.set(path, pid);
  }
  return owners;
}

/** The program file of a process, from `lsof -a -p <pid> -d txt -Fn`: its first name line. */
export function parseProgram(text) {
  const line = String(text ?? "").split("\n").find((entry) => entry.startsWith("n/"));
  return line ? line.slice(1) : null;
}

/** Whether a program file is Node, by its name. */
export function isNode(path) {
  return typeof path === "string" && NODE.test(path);
}

/**
 * The programs on this computer that have a pane and can be an agent. `program.agent` is true
 * only once a program reports a status, so every program but a shell counts; `agentOf` then
 * keeps the one that runs the browser.
 * @param {any[]} terminals `terminals()`
 * @param {any[]} panes `panes()`
 * @returns {{address: string, pid: number, pane: string, tab: string}[]}
 */
export function agentPanes(terminals, panes) {
  const out = [];
  for (const terminal of terminals ?? []) {
    const { address, state, program, foreground } = terminal ?? {};
    if (state !== "live" || program?.shell || !Number.isInteger(foreground?.pid)) continue;
    // An address with a slash names a terminal on another machine.
    if (typeof address !== "string" || address.includes("/")) continue;
    const pane = panes.find((candidate) => candidate.terminal === address);
    if (pane) out.push({ address, pid: foreground.pid, pane: pane.pane, tab: pane.tab });
  }
  return out;
}

/** The agent among `agents` that runs the process `pid`, itself or through its children. */
export function agentOf(psText, pid, agents) {
  return agents.find((agent) => agent.pid === pid || descendantPids(psText, agent.pid).includes(pid)) ?? null;
}

/** The command of the viewer for one agent and its browser. */
export function viewerArgv(node, folder, agent, guid) {
  return [node, `${folder}${VIEWER}`, "--agent", agent.address, "--pid", String(agent.pid), "--browser", guid];
}

/**
 * The panes that run a viewer, each with the agent and process it was opened for.
 * Herdr starts a pane's command through a shell, so the viewer can stand anywhere
 * in argv, and a pane whose viewer ended shows that shell and is left out.
 * @returns {{agent: string, pid: number, pane: string}[]}
 */
export function viewerPanes(terminals, panes) {
  const isViewer = (arg) => typeof arg === "string" && arg.endsWith(VIEWER);
  const out = [];
  for (const terminal of terminals ?? []) {
    const argv = Array.isArray(terminal?.argv) ? terminal.argv : [];
    const at = argv.findIndex(isViewer);
    if (at < 0 || terminal.state !== "live") continue;
    const running = terminal.foreground?.argv;
    // Right after the start the shell is still in the foreground with the viewer in its argv.
    if (Array.isArray(running) && !running.some(isViewer)) continue;
    const pane = panes.find((candidate) => candidate.terminal === terminal.address);
    const option = (name) => argv[argv.indexOf(name, at) + 1];
    if (pane) out.push({ agent: option("--agent"), pid: Number(option("--pid")), pane: pane.pane });
  }
  return out;
}
