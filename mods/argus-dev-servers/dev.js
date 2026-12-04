// What the dev servers block knows without Herdr: which dev scripts a project has,
// the command that starts each one, the pane names, and what a watcher's output
// says (its local URL and whether it failed). No Herdr imports, so Node can test it.

import { isObject } from "./values.js";

/** At most this many script rows. */
export const MAX_ROWS = 4;
/** One row's pitch: a 28 px row and a 2 px gap. */
export const ROW = 30;

/** The block height for `rows` rows: 6 px above and 4 px below them, or 0 with none. */
export const rowsHeight = (rows) => (rows > 0 ? 10 + ROW * rows : 0);

/** Script names that start a dev server or a watcher, most likely first. */
const NAMES = ["dev", "watch", "start", "serve", "api"];
const NAME_RE = new RegExp(`^(${NAMES.join("|")})(:|$)`);

/**
 * The place of a script name in `NAMES` (a `dev:web` script ranks as `dev`), or -1.
 * @param {string} name
 */
export function scriptRank(name) {
  const m = typeof name === "string" ? name.match(NAME_RE) : null;
  return m ? NAMES.indexOf(m[1]) : -1;
}

const devNames = (obj) => (isObject(obj) ? Object.keys(obj).filter((k) => scriptRank(k) >= 0) : []);

/** Parsed JSON, or null. */
export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * JSON with comments and trailing commas made plain JSON. Strings are kept as they are.
 * @param {string} text
 */
function plainJson(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

/** The dev-like script names in a package.json, in file order. */
export const packageScripts = (text) => devNames(parseJson(text)?.scripts);

/** The dev-like task names in a deno.json or deno.jsonc. */
export const denoTasks = (text) => devNames(parseJson(plainJson(text))?.tasks);

/** The dev-like script names in a composer.json. */
export const composerScripts = (text) => devNames(parseJson(text)?.scripts);

/**
 * The dev-like targets of a Makefile: rule lines, not variables (`:=`, `::=`) or recipe lines.
 * @param {string} text
 */
export function makeTargets(text) {
  const found = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^([^\s:=#][^:=#]*?)\s*::?(?![:=])/);
    if (!m) continue;
    for (const name of m[1].split(/\s+/)) if (scriptRank(name) >= 0 && !found.includes(name)) found.push(name);
  }
  return found;
}

/**
 * The dev-like recipes of a justfile: `name params…:` lines, not settings, aliases or exports.
 * @param {string} text
 */
export function justRecipes(text) {
  const found = [];
  for (const line of text.split("\n")) {
    if (/^(set|alias|export|import|mod)\s/.test(line)) continue;
    const m = line.match(/^@?([A-Za-z_][A-Za-z0-9_-]*)(?:\s[^:]*?)?\s*:(?!=)/);
    if (m && scriptRank(m[1]) >= 0 && !found.includes(m[1])) found.push(m[1]);
  }
  return found;
}

/** Lockfiles that name the package manager, checked in this order. */
export const LOCKFILES = [
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["package-lock.json", "npm"],
];
const RUNNERS = ["npm", "pnpm", "yarn", "bun"];

/**
 * The package manager: the `packageManager` field when it names a known one, else the first lockfile, else npm.
 * @param {{ packageManager: ?string, lockfiles: string[] }} found
 */
export function nodeRunner({ packageManager, lockfiles }) {
  const named = typeof packageManager === "string" ? packageManager.split("@")[0] : "";
  if (RUNNERS.includes(named)) return named;
  for (const [file, runner] of LOCKFILES) if (lockfiles.includes(file)) return runner;
  return "npm";
}

/** The Python that runs manage.py: through uv or Poetry when the folder has their lockfile. */
export function pythonRunner(files) {
  if (typeof files["uv.lock"] === "string") return "uv run python";
  if (typeof files["poetry.lock"] === "string") return "poetry run python";
  return "python3";
}

/** The files `entriesAt` reads in one folder. */
export const PROJECT_FILES = ["package.json", "deno.json", "deno.jsonc", "composer.json", "GNUmakefile", "makefile", "Makefile", "justfile", "Justfile", ".justfile", "bin/dev", "manage.py"];
/** In the order GNU make reads them. */
const MAKEFILES = ["GNUmakefile", "makefile", "Makefile"];
const JUSTFILES = ["justfile", "Justfile", ".justfile"];

/** @typedef {{ tool: string, name: string, command: string }} Entry */

/**
 * Every dev entry of one folder, by tool: package.json, deno, composer, make, just,
 * Rails' `bin/dev` (beside a `Gemfile` or a `Procfile.dev`) and Django's `manage.py runserver`.
 * A script name that is not a plain word is quoted for the shell.
 *
 * @param {Record<string, string | null | undefined>} files Text of the folder's files; missing ones absent or null.
 * @param {string} runner The package manager for package.json scripts.
 * @returns {Entry[]}
 */
export function entriesAt(files, runner) {
  const has = (name) => typeof files[name] === "string";
  const out = [];
  const add = (tool, names, command) => names.forEach((name) => out.push({ tool, name, command: command(shellWord(name)) }));
  if (has("package.json")) add(runner, packageScripts(files["package.json"]), (n) => `${runner} run ${n}`);
  const deno = has("deno.json") ? files["deno.json"] : has("deno.jsonc") ? files["deno.jsonc"] : null;
  if (deno !== null) add("deno", denoTasks(deno), (n) => `deno task ${n}`);
  if (has("composer.json")) add("composer", composerScripts(files["composer.json"]), (n) => `composer run ${n}`);
  const make = MAKEFILES.find(has);
  if (make) add("make", makeTargets(files[make]), (n) => `make ${n}`);
  const just = JUSTFILES.find(has);
  if (just) add("just", justRecipes(files[just]), (n) => `just ${n}`);
  if (has("bin/dev") && (has("Gemfile") || has("Procfile.dev"))) out.push({ tool: "bin", name: "dev", command: "bin/dev" });
  if (has("manage.py")) out.push({ tool: "django", name: "runserver", command: `${pythonRunner(files)} manage.py runserver` });
  return out;
}

/** Rank of an entry; Django's `runserver` ranks as `serve`. */
const entryRank = (e) => (e.tool === "django" ? NAMES.indexOf("serve") : scriptRank(e.name));

/**
 * The rows to show: sorted by name rank, with the source order kept for ties, at most `MAX_ROWS`.
 * @param {Entry[]} entries
 */
export function pickEntries(entries) {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => entryRank(a.e) - entryRank(b.e) || a.i - b.i)
    .slice(0, MAX_ROWS)
    .map(({ e }) => e);
}

/**
 * Gives each entry its pane name: `watch: <base>` for the
 * first `dev`, `watch: <base> <name>` for the others, and `watch: <base> <tool> <name>`
 * when an earlier row has the same name.
 *
 * @param {string} base
 * @param {Entry[]} entries
 * @returns {(Entry & { label: string })[]}
 */
export function labelEntries(base, entries) {
  return entries.map((e, i) => {
    const clash = entries.slice(0, i).some((o) => o.name === e.name);
    const label = clash ? `watch: ${base} ${e.tool} ${e.name}` : e.name === "dev" ? `watch: ${base}` : `watch: ${base} ${e.name}`;
    return { ...e, label };
  });
}

const trimSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
const basename = (p) => trimSlash(p).split("/").pop() || p;
const parent = (p) => {
  const t = trimSlash(p);
  const i = t.lastIndexOf("/");
  return i <= 0 ? "/" : t.slice(0, i);
};

/**
 * The base of the pane names: the folder name, or `<repo>@<folder>` in a linked git worktree.
 * @param {string} dir
 * @param {?string} commonDir `git rev-parse --path-format=absolute --git-common-dir`, or null outside git.
 * @param {?string} gitDir `git rev-parse --path-format=absolute --git-dir`, or null outside git.
 */
export function baseLabel(dir, commonDir, gitDir) {
  if (commonDir && gitDir && trimSlash(commonDir) !== trimSlash(gitDir)) return `${basename(parent(commonDir))}@${basename(dir)}`;
  return basename(dir);
}

/** A word quoted for sh, bash, zsh and fish. */
export const shellQuote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** A word as is when it holds only safe characters, else quoted. */
const shellWord = (s) => (/^[A-Za-z0-9_:.@\/+-]+$/.test(s) ? s : shellQuote(s));

/**
 * The nearest folder at or above `start` with dev entries, below `home`. The package
 * manager comes from the nearest `packageManager` field or lockfile at or above that folder.
 *
 * @param {string} start
 * @param {(path: string) => Promise<string | null>} read Herdr's `readTextFile`.
 * @param {string} home Climbing stops before this folder, and before `/`.
 * @returns {Promise<{ dir: string, entries: Entry[] } | null>}
 */
export async function findProject(start, read, home) {
  const stop = (d) => d === "/" || d === trimSlash(home);
  // A file that is missing, or cannot be read (a folder), counts as absent.
  const text = async (path) => {
    try {
      const t = await read(path);
      return typeof t === "string" ? t : null;
    } catch {
      return null;
    }
  };
  // A lockfile counts when present, even when it cannot be read as text.
  const present = async (path) => {
    try {
      return (await read(path)) !== null;
    } catch {
      return true;
    }
  };

  for (let dir = trimSlash(start); !stop(dir); dir = parent(dir)) {
    const files = {};
    await Promise.all(PROJECT_FILES.map(async (f) => (files[f] = await text(`${dir}/${f}`))));
    if (PROJECT_FILES.every((f) => files[f] === null)) continue;
    const extra = [...(files["manage.py"] !== null ? ["uv.lock", "poetry.lock"] : []), ...(files["bin/dev"] !== null ? ["Gemfile", "Procfile.dev"] : [])];
    if (extra.length > 0) {
      await Promise.all(extra.map(async (f) => (files[f] = await text(`${dir}/${f}`))));
    }
    let runner = "npm";
    if (files["package.json"] !== null && packageScripts(files["package.json"]).length > 0) {
      runner = await findRunner(dir, files["package.json"], text, present, stop);
    }
    const entries = entriesAt(files, runner);
    if (entries.length > 0) return { dir, entries: pickEntries(entries) };
  }
  return null;
}

/** The nearest known `packageManager` field at or above `dir` wins; else the nearest lockfile; else npm. */
async function findRunner(dir, pkgText, text, present, stop) {
  let lockRunner = null;
  for (let d = dir; !stop(d); d = parent(d)) {
    const pkg = d === dir ? pkgText : await text(`${d}/package.json`);
    const field = parseJson(pkg ?? "")?.packageManager;
    const named = typeof field === "string" ? field.split("@")[0] : "";
    if (RUNNERS.includes(named)) return named;
    if (lockRunner === null) {
      const lockfiles = [];
      await Promise.all(LOCKFILES.map(async ([f]) => (await present(`${d}/${f}`)) && lockfiles.push(f)));
      if (lockfiles.length > 0) lockRunner = nodeRunner({ packageManager: null, lockfiles });
    }
  }
  return lockRunner ?? "npm";
}

/** Text without terminal color and cursor codes. */
export const stripAnsi = (s) => s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s'"`<>)\]]*/g;

/**
 * The last local URL a server printed, with a listen-all host made `localhost`, or null.
 * The last one wins, so a server that restarts on another port shows its new URL.
 * @param {string} text
 */
export function findUrl(text) {
  const all = text.match(URL_RE);
  if (!all) return null;
  return all[all.length - 1].replace(/\/\/(?:0\.0\.0\.0|\[::\])/, "//localhost").replace(/[.,;:]+$/, "");
}

/**
 * The host and port a port check connects to, or null without a port.
 * @param {?string} url
 * @returns {?{ host: string, port: string }}
 */
export function portTarget(url) {
  const m = typeof url === "string" ? url.match(/^https?:\/\/(\[[^\]]+\]|[^/:]+):(\d+)/) : null;
  return m ? { host: m[1].replace(/^\[|\]$/g, ""), port: m[2] } : null;
}

/**
 * The stored URL of each watcher terminal after `updates`, without closed terminals,
 * or null when nothing changed. A null URL in `updates` keeps the stored one.
 * @param {unknown} stored the shared value
 * @param {string[]} terminals the terminals that are still open
 * @param {Record<string, ?string>} updates
 * @returns {?Record<string, string>}
 */
export function mergeUrls(stored, terminals, updates) {
  const base = isObject(stored) ? stored : {};
  const open = new Set(terminals);
  const next = {};
  for (const [id, url] of Object.entries(base)) if (open.has(id) && typeof url === "string") next[id] = url;
  for (const [id, url] of Object.entries(updates)) if (open.has(id) && typeof url === "string") next[id] = url;
  const same = isObject(stored) && Object.keys(next).length === Object.keys(base).length
    && Object.entries(next).every(([id, url]) => base[id] === url);
  return same ? null : next;
}

const ERROR_RE = /EADDRINUSE|npm ERR!|ERR_PNPM|\berror\b|failed/i;

/**
 * True when the shell is back at its prompt: the terminal's foreground process is the
 * shell itself, as `hc get <terminal> --json` reports it. A running server is its own process.
 * @param {unknown} info
 */
export function shellIdle(info) {
  if (!isObject(info) || !isObject(info.foreground)) return false;
  return Number.isInteger(info.pid) && info.foreground.pid === info.pid;
}

/** A server with no URL and no error this long after it started runs with no web page, such as `tsc --watch`. */
export const GRACE_MS = 20_000;

/**
 * When a watcher's server started, as far as the polls know: none while its shell is
 * idle, else the earlier start time, else `now` for the first running read.
 * @param {number | undefined} since The start time stored before.
 * @param {boolean} idle The shell is back at its prompt.
 * @param {number} now
 * @returns {number | undefined}
 */
export function runningSince(since, idle, now) {
  if (idle) return undefined;
  return since ?? now;
}

/**
 * The health: `stopped` when the shell is idle, `ok` when the URL answers, `down` when
 * it does not, `error` when the last 15 lines show an error before any URL. Else
 * `starting`, which becomes `nopage` once the server has run for `GRACE_MS`.
 * @param {{ text: string, url: ?string, answered: boolean, idle?: boolean, age?: number }} look `age`: ms since the server started.
 * @returns {"stopped" | "ok" | "down" | "error" | "starting" | "nopage"}
 */
export function healthOf({ text, url, answered, idle = false, age = 0 }) {
  if (idle) return "stopped";
  if (url) return answered ? "ok" : "down";
  if (ERROR_RE.test(text.split("\n").slice(-15).join("\n"))) return "error";
  return age >= GRACE_MS ? "nopage" : "starting";
}

/**
 * True when a watcher pane runs in `dir` or a folder inside it, so two projects
 * with the same folder name do not share a row.
 * @param {string} dir
 * @param {{ cwd?: ?string }} pane
 */
export function ownsPane(dir, pane) {
  const cwd = typeof pane?.cwd === "string" ? trimSlash(pane.cwd) : null;
  const root = trimSlash(dir);
  return cwd !== null && (cwd === root || cwd.startsWith(root === "/" ? "/" : `${root}/`));
}

/** True for a terminal pane named `watch: …`. */
export const isWatchPane = (p) => typeof p?.terminal === "string" && typeof p?.name === "string" && p.name.startsWith("watch: ");

/**
 * The watcher panes on this computer. A space on another machine is left out,
 * because its server answers on that machine's localhost.
 * @param {{ terminal: string | null, tab: string, name: string | null }[]} panes
 * @param {{ machine?: string | null, tabs?: { id: string }[] }[]} spaces
 */
export function localWatchPanes(panes, spaces) {
  const away = new Set();
  for (const space of spaces ?? []) if (space.machine) for (const tab of space.tabs ?? []) away.add(tab.id);
  return (panes ?? []).filter((p) => isWatchPane(p) && !away.has(p.tab));
}

/** The watchers of other projects are read at most this often. */
export const OTHERS_MS = 15_000;
/** At most this many watchers of other projects are read in one poll. */
export const MAX_OTHERS = 8;

/**
 * The watchers one poll reads: the focused project's on every poll and, when `due`,
 * up to `MAX_OTHERS` others from `cursor` on. `cursor` is the next one to read. The
 * caller stores the returned cursor only when it reads the batch, so a poll that does
 * not run never skips a watcher. `others` says whether the batch holds other watchers.
 * @template T
 * @param {{ mine: T[], others: T[], due: boolean, cursor: number }} plan
 * @returns {{ watchers: T[], cursor: number, others: boolean }}
 */
export function pollPlan({ mine, others, due, cursor }) {
  if (!due || others.length === 0) return { watchers: [...mine], cursor, others: false };
  if (others.length <= MAX_OTHERS) return { watchers: [...mine, ...others], cursor: 0, others: true };
  const start = cursor % others.length;
  const batch = Array.from({ length: MAX_OTHERS }, (_, i) => others[(start + i) % others.length]);
  return { watchers: [...mine, ...batch], cursor: (start + MAX_OTHERS) % others.length, others: true };
}

/** Below this width the sidebar is a rail of icons. */
export const EXPANDED_MIN = 160;

/**
 * True when the layout's `sidebar` column is narrower than `EXPANDED_MIN`.
 * @param {unknown} tree Herdr's `layout()`.
 */
export function sidebarNarrow(tree) {
  const find = (node) => {
    if (!isObject(node)) return null;
    if (node.id === "sidebar") return node;
    for (const child of Array.isArray(node.children) ? node.children : []) {
      const hit = find(child);
      if (hit) return hit;
    }
    return null;
  };
  const px = find(tree)?.size?.px;
  return typeof px === "number" && px < EXPANDED_MIN;
}

/**
 * Resolves with `promise`, or rejects when `sleep(ms)` ends first. The call itself
 * keeps running; only the wait ends.
 * @template T
 * @param {Promise<T>} promise
 * @param {(ms: number) => Promise<unknown>} sleep
 * @param {number} ms
 * @returns {Promise<T>}
 */
export function withTimeout(promise, sleep, ms) {
  return Promise.race([
    promise,
    Promise.resolve(sleep(ms)).then(() => {
      throw new TimeoutError(ms);
    }),
  ]);
}

/** What `withTimeout` rejects with, so a caller can tell a timeout from a failed call. */
export class TimeoutError extends Error {
  constructor(ms) {
    super(`The call timed out after ${ms} ms.`);
    this.name = "TimeoutError";
  }
}

/** True for the error `withTimeout` rejects with. */
export const isTimeout = (error) => error instanceof TimeoutError;

/** How long a send that timed out may still type its command before the row gives up. */
export const PENDING_MS = 120_000;

/**
 * Where a send that timed out stands: `cleared` when the command runs (the shell is
 * not idle, or `url` shows), `expired` when `until` has passed, else `pending`.
 * `idle` is null when the shell state is unknown.
 * @param {{ pending: { until: number }, now: number, idle: ?boolean, url: ?string }} look
 * @returns {"cleared" | "expired" | "pending"}
 */
export function pendingState({ pending, now, idle, url }) {
  if (idle === false || url) return "cleared";
  return now >= pending.until ? "expired" : "pending";
}
