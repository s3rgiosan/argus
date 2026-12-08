// Decides which agent screens and git folders the Overview mod reads, and turns the replies into entries.
// This file has no Herdr imports, so Node can test it.

import { parseScreen } from "./screen.js";
import { checksText } from "./checks.js";
import { isObject } from "./values.js";

/** @typedef {import("./screen.js").Parsed} Parsed */
/** @typedef {Record<string, {at: number, kind: string, parsed: Parsed}>} Screens */

/** Interval between reads of a waiting or working screen. */
export const READ_MS = 5_000;
/** Interval between reads of a finished screen. */
export const FINISH_READ_MS = 30_000;
/** A finished agent is read again only for this long after it finished. */
export const FINISH_WINDOW_MS = 600_000;
/** Interval between diff reads of one folder. */
export const DIFF_MS = 30_000;

/** @param {unknown} value @returns {value is number} */
const isTime = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * Keeps the valid entries of the stored screens. Shared state can hold anything.
 * @param {unknown} value
 * @returns {Screens}
 */
export function normalizeScreens(value) {
  /** @type {Screens} */
  const out = {};
  if (!isObject(value)) return out;
  for (const [address, item] of Object.entries(value)) {
    if (!isObject(item)) continue;
    if (!isTime(item.at) || typeof item.kind !== "string" || !isObject(item.parsed)) continue;
    out[address] = { at: item.at, kind: item.kind, parsed: /** @type {Parsed} */ (item.parsed) };
  }
  return out;
}

/**
 * Lists the screens to read now. Only Claude Code screens are read, because
 * the parser gives nothing for another program. With no stored entry, or a
 * stored entry older than the row's state, a row is due unless this copy
 * tried a read of it in its current state less than `READ_MS` ago, so a read
 * that fails waits before it runs again. A finished or failed row waits
 * `FINISH_READ_MS` instead, and gets no new try once it is more than
 * `FINISH_WINDOW_MS` in its state.
 * @param {{waiting?: any[], working?: any[], failed?: any[], finished?: any[]}} sections
 * @param {Screens} screens
 * @param {Record<string, number>} readAt Last read time of this copy for each address.
 * @param {number} now
 * @returns {{address: string, kind: string, claude: boolean}[]}
 */
export function dueReads(sections, screens, readAt, now) {
  const due = [];
  const rows = [...(sections.waiting ?? []), ...(sections.working ?? []), ...(sections.failed ?? []), ...(sections.finished ?? [])];
  for (const row of rows) {
    if (row.claude !== true) continue;
    const entry = screens[row.read];
    const tried = readAt[row.read];
    const first = tried === undefined || tried < row.since;
    let isDue = first || now - tried >= READ_MS;
    // A finished or failed screen that could not be read is tried again every 30 s, and only in the first 10 minutes of the state.
    if (!first && (row.kind === "finished" || row.kind === "failed")) {
      isDue = now - row.since <= FINISH_WINDOW_MS && now - tried >= FINISH_READ_MS;
    }
    if (entry && entry.at >= row.since && entry.kind === row.kind) {
      const last = Math.max(entry.at, tried ?? 0);
      switch (row.kind) {
        case "waiting":
        case "working":
          isDue = now - last >= READ_MS;
          break;
        case "finished":
          isDue = now - row.since <= FINISH_WINDOW_MS && now - last >= FINISH_READ_MS;
          break;
        case "failed":
          isDue = false;
          break;
        default:
          break;
      }
    }
    if (isDue) due.push({ address: row.read, kind: row.kind, claude: true });
  }
  return due;
}

/**
 * Turns the reply of `hc read --json` into a stored entry.
 * @param {{code: number, stdout: string} | null} reply
 * @param {string} kind
 * @param {boolean} claude
 * @param {number} now
 * @returns {Screens[string] | null}
 */
export function screenEntry(reply, kind, claude, now) {
  if (!reply || reply.code !== 0) return null;
  let json;
  try {
    json = JSON.parse(reply.stdout);
  } catch {
    return null;
  }
  if (!isObject(json) || typeof json.text !== "string") return null;
  return { at: now, kind, parsed: parseScreen(json.text, kind, claude) };
}

/**
 * The key that answers option `index` of the prompt a card shows. It is the
 * option's number, and only when a fresh read shows the same question,
 * options, tool and block fingerprint, so a key never goes to a prompt that
 * changed. A prompt that is not an answerable permission prompt gives null.
 * @param {Parsed} shown The parsed screen the card shows.
 * @param {Parsed | null | undefined} fresh The parsed screen of a read made just now.
 * @param {number} index
 * @returns {string | null}
 */
export function answerKey(shown, fresh, index) {
  if (!fresh || shown.numbered !== true || fresh.numbered !== true) return null;
  if (typeof shown.block !== "string" || shown.block !== fresh.block || shown.tool !== fresh.tool) return null;
  const options = shown.options ?? [];
  if (!Number.isInteger(index) || index < 0 || index >= options.length) return null;
  if (shown.question !== fresh.question || !sameParsed(options, fresh.options ?? [])) return null;
  return String(index + 1);
}

/** @typedef {{title: string, body: string, level: "warning" | "error"}} Notice */

/** The notices of an answer that does not reach the agent. */
/** @type {Record<string, Notice>} */
const ANSWER_NOTICES = {
  unread: { title: "Could not read the agent", body: "Overview did not answer. Open the agent and answer there.", level: "error" },
  changed: { title: "The prompt changed", body: "Overview did not answer. Look at the card again.", level: "warning" },
  unsent: { title: "Could not answer the agent", body: "Open the agent and answer there.", level: "error" },
};

/**
 * Decides the answer to option `index` from the reply of a fresh
 * `hc read --json`. It gives the key to send, or the notice to post when the
 * read failed or the prompt changed.
 * @param {Parsed} shown The parsed screen the card shows.
 * @param {{code: number, stdout: string} | null} reply
 * @param {number} index
 * @returns {{key: string, notice: null} | {key: null, notice: Notice}}
 */
export function answerPlan(shown, reply, index) {
  const entry = screenEntry(reply, "waiting", true, 0);
  if (entry === null) return { key: null, notice: ANSWER_NOTICES.unread };
  const key = answerKey(shown, entry.parsed, index);
  if (key === null) return { key: null, notice: ANSWER_NOTICES.changed };
  return { key, notice: null };
}

/**
 * Gives the notice to post after `hc keys`, or null when the key went out.
 * @param {{code: number} | null} sent
 * @returns {Notice | null}
 */
export function sentNotice(sent) {
  return sent?.code === 0 ? null : ANSWER_NOTICES.unsent;
}

/**
 * @param {Parsed} a
 * @param {Parsed} b
 * @returns {boolean}
 */
export function sameParsed(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Drops the screens of addresses that are gone.
 * @param {Screens} screens
 * @param {Set<string>} live
 * @returns {{screens: Screens, changed: boolean}}
 */
export function pruneScreens(screens, live) {
  /** @type {Screens} */
  const kept = {};
  let changed = false;
  for (const [address, entry] of Object.entries(screens)) {
    if (live.has(address)) kept[address] = entry;
    else changed = true;
  }
  return { screens: kept, changed };
}

/**
 * Maps each read address of the waiting, working, failed and finished rows to
 * its newest change, to tell a stored read that is too old.
 * @param {{waiting?: any[], working?: any[], failed?: any[], finished?: any[]}} sections
 * @returns {Map<string, number>}
 */
export function newestChange(sections) {
  const since = new Map();
  for (const key of ["waiting", "working", "failed", "finished"]) {
    for (const row of sections[key] ?? []) since.set(row.read, Math.max(since.get(row.read) ?? 0, row.since));
  }
  return since;
}

/**
 * Tells if a new read must be written: the stored entry is missing, older
 * than the row's last change (`changedAt`) or of another kind, or the parse changed.
 * @param {Screens[string] | undefined} stored
 * @param {Screens[string]} entry
 * @param {number} changedAt
 * @returns {boolean}
 */
export function screenChanged(stored, entry, changedAt) {
  if (!stored || stored.at < changedAt || stored.kind !== entry.kind) return true;
  return !sameParsed(stored.parsed, entry.parsed);
}

/**
 * Merges the new reads of this copy into the current shared screens, so a
 * write by another copy stays, and drops the screens of addresses that are
 * gone. A read older than the stored entry is dropped, so a copy that lost
 * the read lock never writes over a newer screen. `write` is true when a
 * screen is new or gone.
 * @param {Screens} current
 * @param {Screens} updates
 * @param {Set<string>} live
 * @returns {{screens: Screens, write: boolean}}
 */
export function mergeScreens(current, updates, live) {
  const newer = newerOnly(current, updates);
  const merged = pruneScreens({ ...current, ...newer }, live);
  return { screens: merged.screens, write: merged.changed || Object.keys(newer).length > 0 };
}

/**
 * The entries of `updates` that are not older than the entry of the same key in `current`.
 * @template {{at: number}} T
 * @param {Record<string, T>} current
 * @param {Record<string, T>} updates
 * @returns {Record<string, T>}
 */
function newerOnly(current, updates) {
  /** @type {Record<string, T>} */
  const out = {};
  for (const [key, entry] of Object.entries(updates)) {
    const stored = current[key];
    if (!stored || entry.at >= stored.at) out[key] = entry;
  }
  return out;
}

/**
 * Gives the parsed screen of a row, or nothing when the read is older than the row's state.
 * @param {{read: string, since: number, kind: string}} row
 * @param {Screens} screens
 * @returns {Parsed}
 */
export function shownParsed(row, screens) {
  const entry = screens[row.read];
  if (!entry || entry.at < row.since || entry.kind !== row.kind) return {};
  return entry.parsed;
}

/**
 * Sums the output of `git diff --numstat`. A binary file counts as a file with 0 lines.
 * @param {string} stdout
 * @returns {{added: number, deleted: number, files: number}}
 */
export function parseNumstat(stdout) {
  let added = 0;
  let deleted = 0;
  let files = 0;
  for (const line of String(stdout).split("\n")) {
    const match = /^(\d+|-)\t(\d+|-)\t.+/.exec(line);
    if (!match) continue;
    files += 1;
    if (match[1] !== "-") added += Number(match[1]);
    if (match[2] !== "-") deleted += Number(match[2]);
  }
  return { added, deleted, files };
}

/**
 * @param {{code: number, stdout: string} | null} reply
 * @param {number} now
 * @returns {{at: number, added: number, deleted: number, files: number} | {at: number, none: true}}
 */
export function diffEntry(reply, now) {
  if (!reply || reply.code !== 0) return { at: now, none: true };
  return { at: now, ...parseNumstat(reply.stdout) };
}

/**
 * Keeps the stored diffs that have a time. Shared state can hold anything.
 * @param {unknown} value
 * @returns {Record<string, {at: number}>}
 */
export function normalizeDiffs(value) {
  /** @type {Record<string, {at: number}>} */
  const out = {};
  if (!isObject(value)) return out;
  for (const [folder, entry] of Object.entries(value)) {
    if (isObject(entry) && isTime(entry.at)) out[folder] = /** @type {any} */ (entry);
  }
  return out;
}

/**
 * Merges the new diffs of this copy into the current shared diffs, so a write
 * by another copy stays, and drops the folders that no card uses. A diff older
 * than the stored one is dropped. `write` is true when a diff is new or gone.
 * @param {Record<string, {at: number}>} current
 * @param {Record<string, {at: number}>} updates
 * @param {Set<string>} used
 * @returns {{diffs: Record<string, {at: number}>, write: boolean}}
 */
export function mergeDiffs(current, updates, used) {
  /** @type {Record<string, {at: number}>} */
  const diffs = {};
  const newer = newerOnly(current, updates);
  for (const [folder, entry] of Object.entries({ ...current, ...newer })) {
    if (used.has(folder)) diffs[folder] = entry;
  }
  const dropped = Object.keys(current).some((folder) => !used.has(folder));
  return { diffs, write: dropped || Object.keys(newer).length > 0 };
}

/**
 * Tells if the read loop has work: a screen or a diff is due, or a stored
 * screen or diff belongs to an address or a folder that is gone.
 * @param {unknown[]} reads The due screens.
 * @param {string[]} folderList The due diffs.
 * @param {Screens} screens
 * @param {Record<string, {at: number}>} diffs
 * @param {Set<string>} live
 * @param {Set<string>} used
 * @returns {boolean}
 */
export function readsNeeded(reads, folderList, screens, diffs, live, used) {
  if (reads.length > 0 || folderList.length > 0) return true;
  return mergeScreens(screens, {}, live).write || mergeDiffs(diffs, {}, used).write;
}

/**
 * Tells if two diff entries show the same numbers, or if both show none.
 * @param {{none?: boolean, added?: number, deleted?: number, files?: number}} a
 * @param {{none?: boolean, added?: number, deleted?: number, files?: number}} b
 * @returns {boolean}
 */
export function sameDiff(a, b) {
  if (a.none === true || b.none === true) return a.none === b.none;
  return a.added === b.added && a.deleted === b.deleted && a.files === b.files;
}

/**
 * Makes a lookup of the pane of a board row. The lookup gives the branch, the
 * folder, and if the row's space is on this machine. A row without a known
 * pane gives null for the branch and the folder.
 * @param {{address: string, space: string}[]} list `agents()`
 * @param {{id: string, machine?: string | null}[]} spaceList `spaces()`
 * @param {{pane: string, cwd?: string, branch?: string}[]} paneList `panes()`
 * @returns {(row: {address: string, pane: string | null}) => {branch: string | null, folder: string | null, local: boolean}}
 */
export function placeOf(list, spaceList, paneList) {
  const machineOf = new Map(spaceList.map((space) => [space.id, space.machine]));
  const spaceOf = new Map(list.map((agent) => [agent.address, agent.space]));
  const paneOf = new Map(paneList.map((pane) => [pane.pane, pane]));
  return (row) => {
    const pane = paneOf.get(row.pane);
    const folder = typeof pane?.cwd === "string" && pane.cwd !== "" ? pane.cwd : null;
    const branch = typeof pane?.branch === "string" && pane.branch !== "" ? pane.branch : null;
    return { branch, folder, local: !machineOf.get(spaceOf.get(row.address)) };
  };
}

/**
 * Lists the folders of the open cards with the newest change of each. A card
 * whose space is on another machine is skipped, because its folder is not on
 * this machine.
 * @param {{waiting?: any[], failed?: any[], finished?: any[]}} sections
 * @param {ReturnType<typeof placeOf>} place
 * @returns {{folder: string, since: number}[]}
 */
export function diffFolders(sections, place) {
  const newest = new Map();
  for (const key of ["waiting", "failed", "finished"]) {
    for (const row of sections[key] ?? []) {
      const { folder, local } = place(row);
      if (!local || folder === null) continue;
      newest.set(folder, Math.max(newest.get(folder) ?? 0, row.since));
    }
  }
  return [...newest].map(([folder, since]) => ({ folder, since }));
}

/**
 * Lists the folders whose diff is due.
 * @param {{folder: string, since: number}[]} folders
 * @param {Record<string, {at: number}>} diffs
 * @param {Record<string, number>} readAt Last read time of this copy for each folder.
 * @param {number} now
 * @returns {string[]}
 */
export function dueDiffs(folders, diffs, readAt, now) {
  const due = [];
  for (const { folder, since } of folders) {
    const entry = diffs[folder];
    if (!entry) {
      due.push(folder);
      continue;
    }
    const last = Math.max(entry.at, readAt[folder] ?? 0);
    if (now - last >= DIFF_MS || since > last) due.push(folder);
  }
  return due;
}

/** @param {unknown} checks @returns {string} */
function checksFor(checks) {
  if (!isObject(checks)) return "";
  const { passed, failed, running, total } = checks;
  if (![passed, failed, running, total].every(isTime)) return "";
  return checksText(/** @type {any} */ (checks));
}

/**
 * Finds the open pull request of a branch in a folder on the pull request board.
 * @param {unknown} board
 * @param {string | null} branch
 * @param {string | null} folder
 * @returns {{number: number, checks: string} | null}
 */
export function prFor(board, branch, folder) {
  if (!isObject(board) || !Array.isArray(board.projects) || !Array.isArray(board.prs)) return null;
  if (typeof branch !== "string" || typeof folder !== "string" || branch === "" || folder === "") return null;
  const project = board.projects.find(
    (p) => isObject(p) && (p.localPath === folder || (Array.isArray(p.folders) && p.folders.includes(folder))),
  );
  if (!project) return null;
  const pr = board.prs.find(
    (p) => isObject(p) && p.state === "open" && p.host === project.host && p.repo === project.repo && p.headRef === branch && isTime(p.number),
  );
  if (!pr) return null;
  return { number: pr.number, checks: checksFor(pr.checks) };
}

/**
 * Finds the job step that an agent runs, in the jobs of the Jobs mod.
 * @param {unknown} jobs The `argus-jobs.jobs` shared value, read as it is.
 * @param {string} address The agent's terminal.
 * @returns {{job: string, step: string} | null}
 */
export function jobFor(jobs, address) {
  if (!isObject(jobs)) return null;
  for (const job of Object.values(jobs)) {
    if (!isObject(job) || typeof job.name !== "string" || !isObject(job.steps)) continue;
    for (const [step, run] of Object.entries(job.steps)) {
      if (isObject(run) && run.terminal === address) return { job: job.name, step };
    }
  }
  return null;
}
