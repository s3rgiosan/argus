// Which spaces run a dev server, and the state of the worst one. `argus-dev-servers`
// writes this summary to shared state; the Argus sidebar reads it and draws a dot at
// the end of each space row that has a live server. No Herdr imports, so Node can test it.

import { isObject } from "./values.js";
import { isModOff } from "./mod-switch.js";

/** The mod that writes the summary. */
const MOD = "argus-dev-servers";

/** Shared: space id -> the state of its worst live dev server. Spaces with none have no entry. */
export const SERVERS_KEY = "argus-dev-servers.spaces";

/**
 * True when the space rows show their dev server dots: not while `argus-dev-servers`
 * is off in `mods.disabled`. The one place that turns the dots on or off.
 * @param {unknown} disabled `shared(DISABLED_KEY)`.
 */
export function dotsShown(disabled) {
  return !isModOff(disabled, MOD);
}

/** The states a dot shows, worst first. `nopage`: running with no web page. A stopped server shows no dot. */
const ORDER = ["error", "down", "starting", "nopage", "ok"];

/** What each dot color means, for its tooltip. */
const TIPS = {
  ok: "Dev server answers",
  down: "Dev server does not answer",
  starting: "Dev server is starting",
  nopage: "Running, no web page",
  error: "Dev server shows an error",
};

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
 * The summary to store: `spaceHealth`, or an empty one while the mod is off.
 * @param {{ off: boolean, spaces: Parameters<typeof spaceHealth>[0], watchers: Parameters<typeof spaceHealth>[1], live: Parameters<typeof spaceHealth>[2] }} state
 * @returns {Record<string, string>}
 */
export function serversSummary({ off, spaces, watchers, live }) {
  return off ? {} : spaceHealth(spaces, watchers, live);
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
 * The tooltip of a state's dot, or null for a state with no dot.
 * @param {string} health
 * @returns {string | null}
 */
export function healthTip(health) {
  return Object.hasOwn(TIPS, health) ? TIPS[health] : null;
}

/**
 * The dot color of a state, the same in the dev servers block and on the space rows:
 * green when the port answers, amber when it does not, red on an error, blue when the
 * server runs with no web page, dim while the server starts.
 * @param {Record<string, string>} t The theme.
 * @param {string} health
 */
export function healthColor(t, health) {
  if (health === "ok") return t.ansi2;
  if (health === "down") return t.ansi3;
  if (health === "error") return t.ansi1;
  if (health === "nopage") return t.ansi4;
  return t.dim;
}
