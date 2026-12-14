// Draws Mermaid diagrams with the person's own `mmdc` (@mermaid-js/mermaid-cli)
// into Herdr's app folder, one at a time, and reuses a drawing already on disk.
// It takes Herdr's functions as arguments, so Node can test it.

import { commandCandidates } from "./forge-cli.js";
import { CACHE_DIR, diagramFile, svgSize } from "./preview.js";

const PROBE_TIMEOUT = 10000;
// Herdr draws SVG with resvg, which skips <foreignObject>. Mermaid puts HTML
// labels there by default, so the labels are drawn as SVG text.
const CONFIG = `${JSON.stringify({ htmlLabels: false, flowchart: { htmlLabels: false } }, null, 2)}\n`;
const DRAW_TIMEOUT = 60000;
/** Drawings not used for this many days are deleted. */
const PRUNE_DAYS = 30;
/** How much of an SVG's start holds its root element. */
const HEAD_BYTES = 65536;
/** How long a "not found" answer stands before `find` looks again. */
const MISSING_TTL = 60000;
/** The folders after a found `mmdc`'s own on its PATH. */
const BASE_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
// Node version managers keep each version's global programs in their own folder,
// outside the PATH that Herdr's exec gets when the manager loads lazily in the
// shell. This prints every executable `mmdc` in those folders, one per line, in
// the order the managers are listed. The asdf, mise and nodenv `shims/` folders
// are left out: a shim calls its manager by name and needs a version for the
// folder it runs in, which `exec` does not give.
const MANAGER_LINES = [
  'found() { for f in "$@"; do [ -f "$f" ] && [ -x "$f" ] && printf "%s\\n" "$f"; done; }',
  'found "${VOLTA_HOME:-$HOME/.volta}/bin/mmdc"',
  'found "${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/mmdc',
  'found "${FNM_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/fnm}"/node-versions/*/installation/bin/mmdc',
  'found "$HOME/Library/Application Support/fnm"/node-versions/*/installation/bin/mmdc',
  'found "$HOME/.fnm"/node-versions/*/installation/bin/mmdc',
  'found "${ASDF_DATA_DIR:-$HOME/.asdf}"/installs/nodejs/*/bin/mmdc',
  'found "${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}"/installs/node/*/bin/mmdc',
  'found "${NODENV_ROOT:-$HOME/.nodenv}"/versions/*/bin/mmdc',
  'if [ -n "$PNPM_HOME" ]; then',
  '  found "$PNPM_HOME/bin/mmdc" "$PNPM_HOME/mmdc"',
  'else',
  '  found "$HOME/Library/pnpm/bin/mmdc" "$HOME/Library/pnpm/mmdc"',
  '  found "${XDG_DATA_HOME:-$HOME/.local/share}/pnpm/bin/mmdc" "${XDG_DATA_HOME:-$HOME/.local/share}/pnpm/mmdc"',
  'fi',
  'found "${BUN_INSTALL:-$HOME/.bun}/bin/mmdc"',
  'found "$HOME/.npm-global/bin/mmdc" "$HOME/.npm-packages/bin/mmdc" "$HOME/n/bin/mmdc"',
  'exit 0',
];
export const MANAGER_LIST = MANAGER_LINES.join("\n");

// The folder before the version, and the Node version, in a manager's path:
// `/node/v24.1.0/` (nvm), `/node-versions/v24.1.0/` (fnm), `/nodejs/24.1.0/` (asdf),
// `/node/24.1.0/` (mise) and `/versions/24.1.0/` (nodenv).
const VERSION_FOLDER = /^(.*\/(?:node|node-versions|nodejs|versions)\/)v?(\d+)(?:\.(\d+))?(?:\.(\d+))?\//;

/** The Node version in a manager's path, for sorting; [] when it has none. */
function nodeVersion(path) {
  const match = VERSION_FOLDER.exec(path);
  return match ? match.slice(2).filter((part) => part !== undefined).map(Number) : [];
}

/**
 * `mmdc` paths from one manager's versions folder, newest Node version first.
 *
 * @param {string[]} paths
 * @returns {string[]}
 */
export function newestFirst(paths) {
  return [...paths].sort((a, b) => {
    const [x, y] = [nodeVersion(a), nodeVersion(b)];
    for (let i = 0; i < 3; i += 1) {
      if ((x[i] ?? -1) !== (y[i] ?? -1)) return (y[i] ?? -1) - (x[i] ?? -1);
    }
    return 0;
  });
}

/**
 * Sorts each run of paths that share a versions folder newest first, keeps the
 * order of the folders, and drops a path seen before.
 *
 * @param {string[]} paths
 * @returns {string[]}
 */
export function newestPerFolder(paths) {
  const runs = [];
  for (const path of paths) {
    const folder = VERSION_FOLDER.exec(path)?.[1] ?? null;
    const last = runs.at(-1);
    if (folder !== null && last && last.folder === folder) last.paths.push(path);
    else runs.push({ folder, paths: [path] });
  }
  return [...new Set(runs.flatMap((run) => newestFirst(run.paths)))];
}

/**
 * The command and args that run `command`. A path runs with its own folder
 * first on the PATH, so `#!/usr/bin/env node` finds the Node it was installed with.
 *
 * @param {string} command
 * @param {string[]} args
 * @returns {[string, string[]]}
 */
export function withOwnPath(command, args) {
  const at = command.lastIndexOf("/");
  if (at <= 0) return [command, args];
  return ["env", [`PATH=${command.slice(0, at)}:${BASE_PATH}`, command, ...args]];
}

/**
 * @param {{
 *   exec: (command: string, args: string[], options: object) => Promise<{ code: number }>,
 *   readTextFile: (path: string) => Promise<string | null>,
 *   writeTextFile: (path: string, text: string, expected: string | null) => Promise<null>,
 *   appHome: () => string,
 *   home: () => string,
 *   now?: () => number,
 * }} host
 */
export function createDiagrams(host) {
  /** @type {Promise<string | null> | null} */
  let found = null;
  /** When `find` last found nothing, or null. */
  let missingAt = null;
  const now = host.now ?? Date.now;
  // Whether this copy has pruned old drawings yet.
  let pruned = false;
  // Each draw waits for the one before it: every mmdc run starts a browser.
  let queue = Promise.resolve();
  // Names this copy's files, so another pane's draw of the same diagram never shares them.
  const id = Math.random().toString(36).slice(2, 10);
  let drawCount = 0;

  /** The `mmdc` paths in the Node version managers' folders, newest version first in each. */
  async function managerCandidates() {
    try {
      const reply = await host.exec("/bin/sh", ["-c", MANAGER_LIST], { timeout: PROBE_TIMEOUT });
      return newestPerFolder(String(reply.stdout ?? "").split("\n").filter((line) => line.startsWith("/")));
    } catch {
      return [];
    }
  }

  async function answers(command) {
    try {
      const reply = await host.exec(...withOwnPath(command, ["--version"]), { timeout: PROBE_TIMEOUT });
      return reply.code === 0;
    } catch {
      return false;
    }
  }

  /**
   * The first `mmdc` that answers `--version`, or null: on the PATH, in the
   * usual install folders, then in the Node version managers' folders. A found one is kept; a
   * "not found" answer is asked again after a minute.
   */
  function find() {
    if (found !== null && missingAt !== null && now() - missingAt >= MISSING_TTL) {
      found = null;
      missingAt = null;
    }
    found ??= (async () => {
      for (const command of commandCandidates("", "mmdc", host.home())) {
        if (await answers(command)) return command;
      }
      for (const command of await managerCandidates()) {
        if (await answers(command)) return command;
      }
      return null;
    })().then((command) => {
      missingAt = command === null ? now() : null;
      return command;
    });
    return found;
  }

  /** The size from the start of a file, where an SVG keeps its root element. */
  async function headSize(path) {
    try {
      const reply = await host.exec("head", ["-c", String(HEAD_BYTES), path], { timeout: PROBE_TIMEOUT });
      return reply.code === 0 ? svgSize(String(reply.stdout ?? "")) : null;
    } catch {
      return null;
    }
  }

  /** The size of a drawn SVG, or null. A file over 1 MiB makes `readTextFile` throw, so its start is read. */
  async function readSize(path) {
    try {
      const svg = await host.readTextFile(path);
      return svg === null ? null : svgSize(svg);
    } catch {
      return headSize(path);
    }
  }

  /** Runs a housekeeping command; a failure changes nothing. */
  async function quietly(command, args) {
    try {
      await host.exec(command, args, { timeout: PROBE_TIMEOUT });
    } catch {
      // The cache is only tidied; the drawing does not depend on it.
    }
  }

  async function writeIfChanged(path, text) {
    const before = await host.readTextFile(path);
    if (before === text) return;
    try {
      await host.writeTextFile(path, text, before);
    } catch (error) {
      // Another pane may have written the same file first; its text is enough.
      const after = await host.readTextFile(path);
      if (after !== text) throw error;
    }
  }

  async function drawNow(source, dark) {
    const name = diagramFile(source, dark);
    const dir = `${host.appHome()}/${CACHE_DIR}`;
    const out = `${dir}/${name}`;
    const ready = (size) => ({ kind: "ready", path: `${CACHE_DIR}/${name}`, size });
    if (!pruned) {
      pruned = true;
      await quietly("find", [dir, "-type", "f", "-mtime", `+${PRUNE_DAYS}`, "-delete"]);
    }
    const cached = await readSize(out);
    if (cached) {
      // A newer time keeps a drawing in use from being pruned.
      await quietly("touch", [out]);
      return ready(cached);
    }

    const command = await find();
    if (command === null) return { kind: "failed" };
    drawCount += 1;
    const own = `${dir}/${name.replace(/\.svg$/, "")}.${id}-${drawCount}`;
    const input = `${own}.mmd`;
    const temp = `${own}.svg`;
    try {
      await host.exec("mkdir", ["-p", dir], { timeout: PROBE_TIMEOUT });
      await host.writeTextFile(input, source, null);
      const config = `${dir}/mermaid-config.json`;
      await writeIfChanged(config, CONFIG);
      const args = ["-i", input, "-o", temp, "-t", dark ? "dark" : "default", "-b", "transparent", "-c", config];
      const reply = await host.exec(...withOwnPath(command, args), { timeout: DRAW_TIMEOUT });
      if (reply.code !== 0) return { kind: "failed" };
      const size = await readSize(temp);
      if (!size) return { kind: "failed" };
      // A move inside one folder is atomic, so a reader never sees a half-written drawing.
      const moved = await host.exec("mv", ["-f", temp, out], { timeout: PROBE_TIMEOUT });
      return moved.code === 0 ? ready(size) : { kind: "failed" };
    } catch {
      return { kind: "failed" };
    } finally {
      await quietly("rm", ["-f", input, temp]);
    }
  }

  /**
   * Draws `source` with Mermaid's dark or default theme.
   *
   * @param {string} source
   * @param {boolean} dark
   * @returns {Promise<{ kind: "ready", path: string, size: { w: number, h: number } } | { kind: "failed" }>}
   */
  function draw(source, dark) {
    const result = queue.then(() => drawNow(source, dark));
    queue = result.then(() => undefined);
    return result;
  }

  return { find, draw };
}
