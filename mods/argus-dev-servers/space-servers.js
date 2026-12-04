// Which spaces run a dev server, and the state of the worst one. `argus-dev-servers`
// writes this summary to shared state; the Argus sidebar reads it and draws a dot at
// the end of each space row that has a live server. No Herdr imports, so Node can test it.

import { isObject } from "./values.js";

/** Shared: space id -> the state of its worst live dev server. Spaces with none have no entry. */
export const SERVERS_KEY = "argus-dev-servers.spaces";

/** The states a dot shows, worst first. A stopped server shows no dot. */
const ORDER = ["error", "down", "starting", "ok"];

/**
 * The worst state in `healths`, or null when none of them shows a dot.
 * @param {unknown[]} healths
 * @returns {string | null}
 */
export function worstHealth(healths) {
  let worst = ORDER.length;
  for (const health of healths) {
    const at = ORDER.indexOf(/** @type {string} */ (health));
    if (at >= 0 && at < worst) worst = at;
  }
  return worst < ORDER.length ? ORDER[worst] : null;
}

/**
 * The summary of the live servers: space id -> the worst state of the servers in its tabs.
 * @param {{ id: string, tabs?: { id: string }[] }[] | null} spaces
 * @param {{ terminal: string, tab: string }[]} watchers The watcher panes.
 * @param {Record<string, { health?: string }> | null} live Terminal -> its last read state.
 * @returns {Record<string, string>}
 */
export function spaceHealth(spaces, watchers, live) {
  const spaceOfTab = new Map();
  for (const space of spaces ?? []) for (const tab of space.tabs ?? []) spaceOfTab.set(tab.id, space.id);
  const states = new Map();
  for (const w of watchers ?? []) {
    const space = spaceOfTab.get(w.tab);
    const health = live?.[w.terminal]?.health;
    if (space === undefined || health === undefined) continue;
    states.set(space, [...(states.get(space) ?? []), health]);
  }
  const out = {};
  for (const [space, list] of states) {
    const worst = worstHealth(list);
    if (worst !== null) out[space] = worst;
  }
  return out;
}

/**
 * The stored summary with only the entries a dot can show.
 * @param {unknown} value
 * @returns {Record<string, string>}
 */
export function readSummary(value) {
  if (!isObject(value)) return {};
  const out = {};
  for (const [id, health] of Object.entries(value)) if (ORDER.includes(/** @type {string} */ (health))) out[id] = health;
  return out;
}

/**
 * True when two summaries hold the same entries. A missing summary is an empty one.
 * @param {unknown} a
 * @param {unknown} b
 */
export function sameSummary(a, b) {
  const x = readSummary(a);
  const y = readSummary(b);
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((id) => x[id] === y[id]);
}

/**
 * The dot color of a state, the same as the dev servers block: green when the port
 * answers, amber when it does not, red on an error, dim while the server starts.
 * @param {Record<string, string>} t The theme.
 * @param {string} health
 */
export function healthColor(t, health) {
  if (health === "ok") return t.ansi2;
  if (health === "down") return t.ansi3;
  if (health === "error") return t.ansi1;
  return t.dim;
}
