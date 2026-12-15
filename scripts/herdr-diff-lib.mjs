// The helpers of herdr-diff.mjs and build-layout.mjs: version order, the changelog
// sections of a version range, the Argus code that follows each Herdr file, the
// clone folder, and the parse check of a patched source.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The Herdr files that Argus follows, with the Argus code to check when one changes.
 * `herdr` is a path in the herdrdev/herdr-app repo.
 */
export const TRACKED = [
  { herdr: "defaults/herdr.d.ts", argus: "mods/, lib/", why: "The mod API. A removed or changed signature breaks a mod; a new one can improve one." },
  { herdr: "defaults/AGENTS.md", argus: "mods/, lib/, .claude/skills/argus-mod/SKILL.md", why: "The mod rules and limits, and the version notes in SKILL.md." },
  { herdr: "docs/commands.md", argus: "mods/, lib/", why: "The commands that mods run with run()." },
  { herdr: "defaults/layouts/main.json", argus: "scripts/layout-build.mjs, scripts/sheet-copies.mjs", why: "The Argus layout is built from it: the tabs, work-body, sheet and panel ids, the mods each block shows, and the options that restyle the panel." },
  { herdr: "defaults/mods/sheet-side/spaces.js", argus: "scripts/sidebar.mjs, scripts/space-style.mjs, scripts/space-servers.mjs, lib/space-emoji.js", why: "argus-sheet-side is a patched copy; the branch switch, the group hooks, the space emoji hooks and the dev server dots must still find their anchors, and space-emoji.js keeps Herdr's leading-emoji rule." },
  { herdr: "defaults/mods/sheet-side/menus.js", argus: "scripts/space-style.mjs, lib/space-style-view.js", why: "argus-sheet-side puts \"Color and emoji…\" in the place of the space menu's Color item; that hook must still find its anchors." },
  { herdr: "defaults/mods/sheet-side/main.js", argus: "scripts/sidebar.mjs, lib/space-groups-view.js", why: "argus-sheet-side is a patched copy; the New group button and the size-change hook must still find their anchors." },
  { herdr: "defaults/mods/sheet-side/agents.js", argus: "mods/argus-agents/model.js, scripts/agent-list.mjs", why: "cleanTitle follows the title rule (clean) of Herdr's agents list; the account hooks of argus-sheet-side must still find their anchors." },
  { herdr: "defaults/mods/sheet-tabs/main.js", argus: "scripts/tab-row.mjs", why: "argus-sheet-tabs is a patched copy; the account hooks must still find their anchors." },
  { herdr: "defaults/mods/sheet-pane/main.js", argus: "scripts/pane-header.mjs", why: "argus-sheet-pane is a patched copy; the name line, the name element and the folder element must still match." },
  { herdr: "defaults/mods/files/main.js", argus: "scripts/files-markdown.mjs", why: "argus-files is a patched copy; the herdr import, the under helper, the line in show() that reads this.root and this.on, and the file row's click must still match." },
];

/**
 * A version without a leading "v", a program name, a suffix or spaces: "herdr-app 0.1.17" gives "0.1.17".
 *
 * @param {string} text
 * @returns {string}
 */
export function plainVersion(text) {
  // The last version-like word, without a prerelease or build suffix: "herdr-app 0.1.17-rc1" gives "0.1.17".
  const found = String(text).trim().match(/(?:^|\s)v?(\d+(?:\.\d+)*)[^\s]*$/);
  return found ? found[1] : String(text).trim();
}

/**
 * Below 0 when `a` is older than `b`, 0 when equal, above 0 when newer.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareVersions(a, b) {
  const left = plainVersion(a).split(".").map(Number);
  const right = plainVersion(b).split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The sections of a Keep a Changelog file for the versions after `from`, up to and with `to`, newest first.
 *
 * @param {string} text
 * @param {string} from
 * @param {string} to
 * @returns {{ version: string, text: string }[]}
 */
export function changelogSections(text, from, to) {
  const heading = /^## \[([^\]]+)\][^\n]*$/gm;
  const starts = [...text.matchAll(heading)].map((m) => ({ version: m[1], at: m.index }));
  return starts
    .map((start, i) => ({ version: start.version, text: text.slice(start.at, starts[i + 1]?.at ?? text.length).trimEnd() }))
    .filter((section) => compareVersions(section.version, from) > 0 && compareVersions(section.version, to) <= 0);
}

/**
 * The tracked Herdr files among `changed`, in `TRACKED` order.
 *
 * @param {string[]} changed Paths from `git diff --name-only`.
 * @returns {typeof TRACKED}
 */
export function trackedChanges(changed) {
  const set = new Set(changed);
  return TRACKED.filter((entry) => set.has(entry.herdr));
}

/**
 * The per-user folder that keeps the herdr-app clone.
 * @param {Record<string, string | undefined>} env
 * @param {string} home
 * @param {string} platform
 * @returns {string}
 */
export function cacheFolder(env, home, platform) {
  const base = env.XDG_CACHE_HOME || (platform === "darwin" ? join(home, "Library", "Caches") : join(home, ".cache"));
  return join(base, "argus-herdr-app");
}

/**
 * The first error line of `node --check` for an ES module source, or null when it parses.
 * @param {string} source
 * @returns {string | null}
 */
export function syntaxError(source) {
  const dir = mkdtempSync(join(tmpdir(), "argus-syntax-"));
  try {
    const file = join(dir, "main.mjs");
    writeFileSync(file, source);
    const check = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    if (check.status === 0) return null;
    return (check.stderr.split("\n").find((line) => /Error/.test(line)) ?? "node --check failed").trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
