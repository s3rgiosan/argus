// Copied from lib/gh-pause.js by scripts/sync-lib.mjs: edit lib/gh-pause.js, then run it.
//
// Keeps the GitHub calls of the forge boards under GitHub's rate limits.
// GitHub's secondary rate limit counts searches that run at the same time, so
// a board runs its searches one after the other. When GitHub still answers
// with a rate limit, every board stops its GitHub calls for a while. The pause
// lives in shared state, so all copies of all forge mods see it.

import { isObject } from "./values.js";

/** The shared-state key of the GitHub pause, read and written by every forge mod. */
export const GH_PAUSE_KEY = "argus.ghPause";

const MINUTE = 60 * 1000;

/** How long the first pause lasts, in ms. */
export const PAUSE_FIRST_MS = 5 * MINUTE;

/** The longest pause, in ms. */
export const PAUSE_MAX_MS = 60 * MINUTE;

/**
 * @typedef {{until: number, waitMs: number}} Pause
 * `until` is the time the GitHub calls may run again; `waitMs` is how long this pause lasts.
 */

/**
 * True when a gh note says that GitHub refused the call for a rate limit.
 * @param {string} note
 * @returns {boolean}
 */
export function rateLimited(note) {
  return /secondary rate limit|API rate limit (?:already )?exceeded|HTTP 429/i.test(String(note));
}

/**
 * The pause in shared state, or null when there is none or it is not valid. With `now`, a pause
 * that ends more than PAUSE_MAX_MS later (a bad value, or a clock that moved back) is not valid.
 * @param {unknown} value
 * @param {number} [now]
 * @returns {Pause|null}
 */
export function normalizePause(value, now) {
  if (!isObject(value)) return null;
  const { until, waitMs } = /** @type {{until: unknown, waitMs: unknown}} */ (value);
  if (typeof until !== "number" || !Number.isFinite(until)) return null;
  if (typeof waitMs !== "number" || !Number.isFinite(waitMs) || waitMs <= 0) return null;
  if (now !== undefined && until - now > PAUSE_MAX_MS) return null;
  return { until, waitMs };
}

/**
 * The pause to start after a rate limit at `now`. A pause that still runs is kept, so two boards
 * that hit the limit together do not make it longer. A rate limit within one wait after the last
 * pause ended doubles the wait, up to PAUSE_MAX_MS; a later one starts again at PAUSE_FIRST_MS.
 * @param {unknown} previous The pause in shared state.
 * @param {number} now
 * @returns {Pause}
 */
export function nextPause(previous, now) {
  const last = normalizePause(previous, now);
  if (last !== null && now < last.until) return last;
  const soon = last !== null && now < last.until + last.waitMs;
  const waitMs = soon ? Math.min(last.waitMs * 2, PAUSE_MAX_MS) : PAUSE_FIRST_MS;
  return { until: now + waitMs, waitMs };
}

/**
 * The local time of `at` as HH:MM.
 * @param {number} at
 * @returns {string}
 */
export function clockText(at) {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * The board note for a pause that ends at `until`.
 * @param {number} until
 * @returns {string}
 */
export function pauseNote(until) {
  return `gh: GitHub asked Argus to slow down. GitHub reads start again at ${clockText(until)}.`;
}

/**
 * @typedef {{call<T>(run: (notes: string[]) => Promise<T|null>, notes: string[]): Promise<T|null>, note(): string|null}} GhGate
 */

/**
 * The gate that every GitHub call of a board read goes through. `call` does not start the call
 * while the pause runs and gives null with no note. A call that GitHub refuses for a rate limit
 * gives null, starts a pause from the pause in shared state at that moment (`nextPause`) and
 * leaves no raw note; it writes the pause only when it changes, so calls that hit the limit
 * together write it once. Other notes of the call go to `notes`. `note` gives the `pauseNote`
 * of the pause that runs now, or null; the read adds it once.
 * @param {{readPause: () => unknown, writePause: (pause: Pause) => void, now: () => number}} options
 * @returns {GhGate}
 */
export function createGhGate({ readPause, writePause, now }) {
  const running = () => {
    const at = now();
    const pause = normalizePause(readPause(), at);
    return pause !== null && at < pause.until ? pause : null;
  };
  return {
    async call(run, notes) {
      if (running() !== null) return null;
      const own = [];
      const found = await run(own);
      if (found === null && own.some(rateLimited)) {
        const at = now();
        const next = nextPause(readPause(), at);
        const last = normalizePause(readPause(), at);
        if (last === null || last.until !== next.until || last.waitMs !== next.waitMs) writePause(next);
        return null;
      }
      notes.push(...own);
      return found;
    },
    note() {
      const pause = running();
      return pause === null ? null : pauseNote(pause.until);
    },
  };
}

/**
 * Runs the GitHub searches one after the other through `gate`, never together, because GitHub's
 * secondary rate limit counts searches that run at the same time. Once the pause runs (this run
 * or another board started it), the searches left do not start.
 * @template T
 * @param {string[]} kinds
 * @param {(kind: string, notes: string[]) => Promise<T|null>} search One search; it adds its failure note to `notes`.
 * @param {GhGate} gate
 * @param {string[]} notes
 * @returns {Promise<Array<T|null>>} One result per kind; null when the search failed or did not run.
 */
export async function runSearches(kinds, search, gate, notes) {
  /** @type {Array<T|null>} */
  const results = kinds.map(() => null);
  for (const [index, kind] of kinds.entries()) {
    if (gate.note() !== null) break;
    results[index] = await gate.call((own) => search(kind, own), notes);
  }
  return results;
}
