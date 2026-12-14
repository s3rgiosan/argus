// The installed Argus version, as `scripts/install.sh` records it in each mod
// folder it copies, and the text of the Version group in the Settings window.
// No Herdr imports, so Node can test it.

import { tildePath } from "./paths.js";

/** The file in each installed mod folder that holds the record of its install. */
export const RECORD_FILE = ".installed-from-argus";

/** The time limit of the check for a newer release, in ms. */
export const CHECK_TIMEOUT = 15_000;

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * The record in an installed mod's `.installed-from-argus` file, or null when it
 * has none: a missing or empty file (an install made before Argus recorded
 * versions), or text that is not a record.
 *
 * @param {string | null} text
 * @returns {{version: string | null, commit: string | null, changes: boolean, repo: string | null} | null}
 */
export function parseRecord(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const field = (name) => (typeof value[name] === "string" && value[name] !== "" ? value[name] : null);
  const version = field("version");
  return {
    version: version !== null && VERSION.test(version) ? version : null,
    commit: field("commit"),
    changes: value.changes === true,
    repo: field("repo"),
  };
}

/** Compares two X.Y.Z versions: negative when `a` is older, 0 when equal, positive when newer. */
export function compareVersions(a, b) {
  const [, ...x] = VERSION.exec(a).map(Number);
  const [, ...y] = VERSION.exec(b).map(Number);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] - y[i];
  }
  return 0;
}

/**
 * The call that lists the release tags of the clone's `origin`. It runs git through `env` with
 * `GIT_TERMINAL_PROMPT=0`, so a remote that asks for a password fails at once.
 */
export function tagCommand(repo) {
  return { command: "env", args: ["GIT_TERMINAL_PROMPT=0", "git", "-C", repo, "ls-remote", "--tags", "--refs", "origin"] };
}

/** The result of the tag list: the latest tag, or the first line of git's error. */
export function checkResult(reply) {
  if (reply.code === 0) return { latest: latestTag(reply.stdout) };
  const line = String(reply.stderr ?? "").trim().split("\n")[0];
  if (line) return { error: line };
  return { error: typeof reply.code === "number" ? `git exited with ${reply.code}` : "git stopped without an exit code" };
}

/**
 * A command that runs `scripts/update.sh` in the clone at `repo`, with the home folder as `~`.
 * A path with characters that the shell reads is put in single quotes, after the `~/`.
 */
export function updateCommand(repo, home) {
  const path = tildePath(`${repo}/scripts/update.sh`, home);
  if (/^[\w@%+=:,./~-]+$/.test(path)) return `sh ${path}`;
  const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
  return path.startsWith("~/") ? `sh ~/${quote(path.slice(2))}` : `sh ${quote(path)}`;
}

/** The highest X.Y.Z tag in the output of `git ls-remote --tags --refs`, or null when there is none. */
export function latestTag(stdout) {
  let latest = null;
  for (const line of String(stdout).split("\n")) {
    const name = line.split("\t")[1]?.trim().replace(/^refs\/tags\//, "");
    if (!name || !VERSION.test(name)) continue;
    if (latest === null || compareVersions(name, latest) > 0) latest = name;
  }
  return latest;
}

/** The version of one record as people read it: "1.25.1 (1234f92)", with a note for local changes. */
export function versionLabel(record) {
  if (record === null) return "no record";
  const commit = record.commit ? ` (${record.commit})` : "";
  return `${record.version ?? "unknown version"}${commit}${record.changes ? ", with local changes" : ""}`;
}

/** True when two records name different installs: by commit when either has one, else by version. */
function differs(a, b) {
  if (a === null || b === null) return a !== b;
  if (a.commit !== null || b.commit !== null) return a.commit !== b.commit || a.changes !== b.changes;
  return a.version !== b.version;
}

/**
 * The rows of the Version group, each a title and a line of text.
 *
 * @param {object} state
 * @param {ReturnType<typeof parseRecord>} state.own The record of the Settings mod.
 * @param {Map<string, ReturnType<typeof parseRecord>>} state.mods The records of the other installed Argus mods, by name.
 * @param {{latest: string | null} | {error: string} | null} state.check The update check: its result, its failure, or null while it runs.
 * @param {string} home The home folder, to show the clone's path with `~`.
 * @returns {{title: string, about: string}[]}
 */
export function versionRows({ own, mods, check }, home) {
  const update = own?.repo ? updateCommand(own.repo, home) : "sh scripts/update.sh in your Argus clone";
  const rows = [];
  if (own === null) {
    rows.push({ title: "Argus", about: `Not recorded. Mods installed before Argus 1.26.0, or linked with --link, have no version record. To record it, run ${update}.` });
    return rows;
  }
  rows.push({ title: "Argus", about: versionLabel(own) });

  const others = [...mods].filter(([, record]) => differs(record, own)).sort(([a], [b]) => a.localeCompare(b));
  if (others.length > 0) {
    const list = others.map(([name, record]) => `${name}: ${versionLabel(record)}`).join(", ");
    rows.push({ title: "Mods on another version", about: `${list}. To install every mod from one version, run ${update}.` });
  }

  rows.push({ title: "Updates", about: updateText(own, check, update) });
  return rows;
}

function updateText(own, check, update) {
  if (own.repo === null) return `No clone is recorded, so the check cannot run. Run ${update}.`;
  if (own.version === null) return `No version is recorded, so the check cannot compare. To record it, run ${update}.`;
  if (check === null) return "Checking for a newer release…";
  if ("error" in check) return `Could not check for a newer release (${check.error}).`;
  if (check.latest === null) return "The clone's origin has no release tags.";
  const order = compareVersions(own.version, check.latest);
  if (order < 0) return `Argus ${check.latest} is available. To update, run ${update}.`;
  if (order > 0) return `This version is newer than the latest release, ${check.latest}.`;
  return `Up to date: ${check.latest} is the latest release.`;
}
