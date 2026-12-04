// Whether an Argus mod is turned off in `argus.json` (`mods.disabled`), and a
// follower that watches the file so a mod stops and starts again while it runs.
// No Herdr imports: a mod passes the Herdr functions in, so Node can test it.

import { SWITCHABLE_MODS, modSwitches } from "./argus-file.js";

/** Shared state: the turned-off mods, as the last follower read them. Sidebar hooks read it in render. */
export const DISABLED_KEY = "argus.mods.disabled";
/** How long to wait for a burst of changes to end before reading the file. */
export const SETTLE_MS = 300;
/** How long to wait between reads when the folder watch is not available. */
export const POLL_MS = 5000;
/** How long to wait before a second read of a missing or blank file. */
export const MISSING_MS = 1000;

const FILE = "argus.json";

/**
 * The turned-off mods in a shared-state value: the names of `SWITCHABLE_MODS` it lists.
 * @param {unknown} value
 * @returns {string[]}
 */
export function disabledList(value) {
  if (!Array.isArray(value)) return [];
  return SWITCHABLE_MODS.filter((name) => value.includes(name));
}

/**
 * Whether mod `name` is off in a shared-state value, for code that runs in render.
 * @param {unknown} value `shared(DISABLED_KEY)`.
 * @param {string} name
 */
export function isModOff(value, name) {
  return disabledList(value).includes(name);
}

/**
 * Whether a batch from `watchFolder` calls for reading `file` in `dir`: it
 * names the file or the folder itself, or it is empty (the watch was given up).
 *
 * @param {string[]} paths
 * @param {string} dir
 * @param {string} file
 */
export function touchesFile(paths, dir, file) {
  if (paths.length === 0) return true;
  const root = dir.replace(/\/+$/, "");
  return paths.some((path) => {
    const clean = path.replace(/\/+$/, "");
    return clean === root || clean === `${root}/${file}`;
  });
}

/**
 * How long to wait after a batch from `watchFolder` before the next watch
 * starts: a burst of changes to `file` settles first, an empty batch (the
 * watch was given up) waits for the poll, and a batch about other files does
 * not wait. The file is read when each new watch starts, so a save made during
 * the wait is never missed.
 *
 * @param {string[]} paths
 * @param {string} dir
 * @param {string} file
 * @returns {number} Milliseconds.
 */
export function waitAfter(paths, dir, file) {
  if (paths.length === 0) return POLL_MS;
  return touchesFile(paths, dir, file) ? SETTLE_MS : 0;
}

/**
 * The text of `argus.json` with mod `name` turned on or off in `mods.disabled`.
 * The list keeps the order of `SWITCHABLE_MODS` and drops names that are not
 * Argus mods. An empty list and then an empty `mods` are removed. The text
 * comes back as 2-space JSON with a final newline.
 *
 * @param {string|null} text The file text; null or blank for no file.
 * @param {string} name
 * @param {boolean} on
 * @returns {{text: string, error?: undefined} | {error: string}}
 */
export function withModSwitch(text, name, on) {
  let data = {};
  if (text !== null && text.trim() !== "") {
    try {
      data = JSON.parse(text);
    } catch (error) {
      return { error: `argus.json is not valid JSON (${error instanceof Error ? error.message : String(error)})` };
    }
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return { error: "the file is not an object" };
  const mods = data.mods ?? {};
  if (typeof mods !== "object" || Array.isArray(mods)) return { error: "mods is not an object" };
  const now = modSwitches(text).disabled;
  const next = SWITCHABLE_MODS.filter((mod) => (mod === name ? !on : now.includes(mod)));
  const out = { ...data, mods: { ...mods, disabled: next } };
  if (next.length === 0) delete out.mods.disabled;
  if (Object.keys(out.mods).length === 0) delete out.mods;
  return { text: `${JSON.stringify(out, null, 2)}\n` };
}

/**
 * The toast for a mod that was opened while it is off, for example from the command palette.
 * @param {string} title The mod's title.
 */
export function offToast(title) {
  return { title: `${title} is turned off`, body: "Turn it on in Argus settings, under Mods.", level: "info" };
}

/**
 * The width or height to give layout block `id` now, or null when the live
 * layout has no such block or the block already has that size.
 *
 * @param {unknown} tree The shown layout, from `layout()`.
 * @param {string} id
 * @param {number} px
 * @returns {number | null}
 */
export function blockResize(tree, id, px) {
  const node = findBlock(tree, id);
  if (!node) return null;
  return node.size?.px === px ? null : px;
}

function findBlock(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = findBlock(child, id);
    if (hit) return hit;
  }
  return null;
}

/**
 * @typedef {{
 *   appHome: () => string,
 *   readTextFile: (path: string) => Promise<string|null>,
 *   watchFolder: (path: string) => Promise<string[]> & { cancel(): void },
 *   shared: (key: string) => unknown,
 *   setShared: (key: string, value: unknown) => unknown,
 *   checking: () => boolean,
 * }} SwitchHost
 *
 * @typedef {{
 *   off?: (cx: any, off: boolean) => void,
 *   list?: (cx: any, disabled: string[]) => void,
 * }} SwitchHandlers
 */

/**
 * The on and off state of mod `name` for one copy of a mod. It starts from the
 * shared state, so a copy knows the last state before it reads the file.
 * `follow` reads `argus.json` and watches Herdr's app folder. When the list
 * changes it writes the shared state (only when it differs), calls `list`, then
 * calls `off` when this mod turned off or on, then re-renders the copy. The
 * first read of the file also calls `list` when the list did not change. Text that
 * gives no list keeps the last one, and a missing or blank file turns every mod on
 * only when a second read a moment later finds it missing too.
 *
 * @param {string} name The mod folder name.
 * @param {SwitchHost} host The Herdr functions.
 */
export function createModSwitch(name, host) {
  let disabled = disabledList(host.shared(DISABLED_KEY));
  /** @type {string|null|undefined} */
  let text;
  /** @type {(Promise<string[]> & { cancel(): void }) | null} */
  let watch = null;
  let stopped = false;
  // True once a read gave a list, so the next read is not the first.
  let applied = false;
  // True after one read found no file or a blank one; a second such read turns every mod on.
  let missing = false;

  // The first read calls `list` even when the list did not change, because the list from shared state
  // may already hold a mod whose panel is open from before.
  const apply = (cx, next, handlers, first) => {
    if (next.length === disabled.length && next.every((mod, i) => mod === disabled[i])) {
      if (first) handlers.list?.(cx, disabled);
      return;
    }
    const was = disabled.includes(name);
    disabled = next;
    if (!isSame(host.shared(DISABLED_KEY), next)) host.setShared(DISABLED_KEY, next);
    handlers.list?.(cx, next);
    const off = next.includes(name);
    if (off !== was) handlers.off?.(cx, off);
    cx.notify();
  };

  /**
   * Reads the file and applies its list. Returns true when the file was missing or blank for
   * the first time: the follower reads again after `MISSING_MS`, because a save can leave the
   * file empty for a moment. A file that cannot be read, or text that gives no list
   * (`readable` false), keeps the last list.
   */
  const read = async (cx, dir, handlers) => {
    let now;
    try {
      now = await host.readTextFile(`${dir}/${FILE}`);
    } catch {
      return false;
    }
    if (stopped) return false;
    const blank = now === null || now.trim() === "";
    if (!blank) missing = false;
    if (now === text) return false;
    if (blank && !missing) {
      missing = true;
      return true;
    }
    missing = false;
    text = now;
    const first = !applied;
    applied = true;
    const parsed = modSwitches(now);
    apply(cx, parsed.readable ? parsed.disabled : disabled, handlers, first);
    return false;
  };

  return {
    /** True when this mod is turned off. */
    get off() {
      return disabled.includes(name);
    },
    /** The turned-off mods, as the file or the shared state lists them. */
    get disabled() {
      return disabled;
    },
    /**
     * Starts the follower in a task. It reads the file each time a new watch
     * starts, so a save made between two watches is never missed.
     * @param {any} cx
     * @param {SwitchHandlers} [handlers]
     */
    follow(cx, handlers = {}) {
      if (host.checking()) return;
      cx.spawn(async (cx) => {
        await cx.sleep(0);
        const dir = host.appHome();
        while (!stopped) {
          try {
            watch = host.watchFolder(dir);
          } catch {
            watch = null;
          }
          if (await read(cx, dir, handlers)) {
            watch?.cancel();
            watch = null;
            await cx.sleep(MISSING_MS);
            continue;
          }
          let wait = POLL_MS;
          try {
            if (watch) wait = waitAfter(await watch, dir, FILE);
          } catch {
            wait = POLL_MS;
          }
          watch = null;
          if (stopped) return;
          await cx.sleep(wait);
        }
      });
    },
    /** Stops the follower. Call it from the mod's `close`. */
    stop() {
      stopped = true;
      watch?.cancel();
    },
  };
}

function isSame(value, list) {
  return Array.isArray(value) && value.length === list.length && value.every((mod, i) => mod === list[i]);
}
