// The files that Claude Code agents write, found in their session transcripts, and
// their review state. No Herdr imports, so Node can test it.

import { isObject } from "./values.js";
import { tildePath } from "./paths.js";

export const MOD = "argus-artifacts";
export const BOARD_KEY = `${MOD}.board`;
export const REVIEWS_KEY = `${MOD}.reviews`;
export const SELECTED_KEY = `${MOD}.selected`;
export const SETTINGS_KEY = `${MOD}.settings`;
export const SCOPE_KEY = `${MOD}.scope`;
export const LOCK_KEY = `${MOD}.lock`;
export const TITLE_KEY = `${MOD}.paneTitle`;

/** How often the reader looks at the transcripts of the live agents. */
export const READ_MS = 5_000;
/** How often the reader checks every listed file, even when no transcript grew. */
export const STAT_MS = 30_000;
/** Reviews older than this whose file is no longer listed are dropped. */
export const REVIEW_KEEP_MS = 90 * 24 * 60 * 60 * 1000;
/** Where the pane copies pictures, relative to Herdr's app folder, because `image()` loads from there. */
export const IMAGE_CACHE = "argus-cache/artifacts";

export const KEEP_DAYS = [1, 7, 30];
const DEFAULT_SETTINGS = { files: "documents", keepDays: 7 };

/**
 * The grep pattern (POSIX ERE) of a successful Write in a transcript: the tool result
 * names the file and says whether the file was new (`create`) or written over (`update`).
 * An Edit result has no `type`, so edits of existing files do not match.
 */
export const WRITES_PATTERN = '"toolUseResult":\\{"type":"(create|update)","filePath":"([^"\\\\]|\\\\.)*"';

/** Extensions of the files that count as documents. */
const DOCUMENTS = new Set(["md", "markdown", "mdx", "txt", "text", "rst", "adoc", "org", "html", "htm", "svg", "csv", "tsv", "log"]);
const MARKDOWN = new Set(["md", "markdown", "mdx"]);
const HTML = new Set(["html", "htm"]);

/**
 * The shell script that prints, for each path argument, `ok<TAB><mtime in s><TAB><cksum>`
 * or `missing`. `date -r <file>` works with BSD and GNU date; `cksum` is POSIX.
 */
export const STAT_SCRIPT = 'for f do if [ -f "$f" ]; then m=$(date -r "$f" +%s 2>/dev/null) || m=0; c=$(cksum < "$f" 2>/dev/null) || c=""; printf \'ok\\t%s\\t%s\\n\' "$m" "$c"; else echo missing; fi; done';

/**
 * The shell script that prints, for each transcript argument, the bytes of the transcript
 * and of its subagent transcripts together, or 0 when there are none.
 */
export const SIZE_SCRIPT = 'for f do s=0; for g in "$f" "${f%.jsonl}"/subagents/*.jsonl; do if [ -f "$g" ]; then n=$(wc -c < "$g" 2>/dev/null) || n=0; s=$((s + n)); fi; done; echo "$s"; done';

/**
 * The shell script that reads the new writes in transcripts. Run it as
 * `/bin/sh -c GREP_SCRIPT sh <pattern> <file> <offset> [<file> <offset> ...]`. For each file
 * that exists it prints `F<TAB><file><TAB><new offset><TAB><mtime in s><TAB><reset>`, then
 * `M<TAB><n>:<text>` lines for the bytes from the offset to the end of the last complete
 * line. `n` numbers the lines that match the pattern, and `<text>` is either the match or
 * the `"timestamp":"<ISO 8601>"` of that line. Only bytes before the measured size are
 * used, and the end of the last complete line is looked up in the last 1 MiB of them. A
 * file whose last 1 MiB holds no newline keeps its offset and is read again later. A file
 * shorter than its offset is read from 0 and has reset 1. A grep failure ends the script
 * with status 2 before it prints the header of that file. Only POSIX tools are used.
 */
export const GREP_SCRIPT = [
  "p=$1; shift",
  "t=$(printf '\\t')",
  // The window is the last w bytes before the measured size. `head` alone reads from the start of a file.
  'win() { if [ "$s" -eq 0 ]; then head -c "$w" "$f"; else tail -c +$((s + 1)) "$f" | head -c "$w"; fi; }',
  'while [ $# -ge 2 ]; do',
  '  f=$1; o=$2; shift 2',
  '  [ -f "$f" ] || continue',
  '  size=$(wc -c < "$f" 2>/dev/null) || continue',
  "  size=$((size + 0)); o=$((o + 0)); r=0",
  '  if [ "$size" -lt "$o" ]; then o=0; r=1; fi',
  "  e=$o",
  '  if [ "$size" -gt "$o" ]; then',
  "    w=$((size - o)); if [ \"$w\" -gt 1048576 ]; then w=1048576; fi",
  "    s=$((size - w))",
  '    if [ "$(win | tail -c 1 | od -An -tx1 | tr -d \' \\n\')" = 0a ]; then',
  "      e=$size",
  "    else",
  '      part=$(win | tail -n 1 | wc -c); part=$((part + 0))',
  '      if [ "$part" -lt "$w" ]; then e=$((size - part)); fi',
  "    fi",
  "  fi",
  '  m=$(date -r "$f" +%s 2>/dev/null) || m=0',
  '  out=""',
  '  if [ "$e" -gt "$o" ]; then',
  // `tail -c +1` on macOS is four times slower than `head -c`, so a read from 0 uses `head` alone.
  '    lines=$(if [ "$o" -eq 0 ]; then head -c "$e" "$f"; else tail -c +$((o + 1)) "$f" | head -c $((e - o)); fi | grep -E -e "$p"); g=$?',
  '    if [ "$g" -gt 1 ]; then exit 2; fi',
  '    if [ -n "$lines" ]; then',
  '      out=$(printf \'%s\\n\' "$lines" | grep -noE -e \'"timestamp":"[^"]*"\' -e "$p"); g=$?',
  '      if [ "$g" -gt 1 ]; then exit 2; fi',
  "    fi",
  "  fi",
  "  printf 'F\\t%s\\t%s\\t%s\\t%s\\n' \"$f\" \"$e\" \"$m\" \"$r\"",
  '  if [ -n "$out" ]; then printf \'%s\\n\' "$out" | sed "s/^/M$t/"; fi',
  "done",
  "exit 0",
].join("\n");

/** @param {unknown} v @returns {v is number} */
const isTime = (v) => typeof v === "number" && Number.isFinite(v);
const isText = (v) => typeof v === "string";
const isAbsolute = (path) => typeof path === "string" && path.startsWith("/");

/**
 * The live Claude Code terminals on this computer with the pid of their foreground process.
 * A terminal on another machine has an address with a slash; its pid is not on this computer.
 * @param {unknown} terminals from `terminals()`
 * @returns {{address: string, pid: number}[]}
 */
export function claudeTerminals(terminals) {
  if (!Array.isArray(terminals)) return [];
  const out = [];
  for (const terminal of terminals) {
    if (!isObject(terminal) || terminal.state !== "live" || terminal.program?.key !== "claude") continue;
    const pid = terminal.foreground?.pid;
    if (!Number.isInteger(pid) || !isText(terminal.address) || terminal.address.includes("/")) continue;
    out.push({ address: terminal.address, pid });
  }
  return out;
}

/**
 * A Claude Code `sessions/<pid>.json` file: the process, its current session and its folder.
 * @param {string|null} text
 * @returns {{pid: number, sessionId: string, cwd: string} | null}
 */
export function parseSession(text) {
  if (!isText(text)) return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value) || !Number.isInteger(value.pid)) return null;
  const { sessionId, cwd } = value;
  if (!isText(sessionId) || sessionId === "" || /[/\\]/.test(sessionId) || !isAbsolute(cwd)) return null;
  return { pid: value.pid, sessionId, cwd };
}

/** The folder under `projects/` where Claude Code keeps the transcripts of `cwd`. */
export function projectDir(cwd) {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/** The transcript of a session that started in `cwd`. */
export function transcriptPath(account, cwd, sessionId) {
  return `${account}/projects/${projectDir(cwd)}/${sessionId}.jsonl`;
}

/** The board key of a session: its account folder and its id. */
export function sessionKey(account, sessionId) {
  return `${account}|${sessionId}`;
}

/**
 * The pids under `root` in a `ps -A -o pid=,ppid=` listing.
 * @param {string} psText
 * @param {number} root
 * @returns {number[]}
 */
export function descendantPids(psText, root) {
  const children = new Map();
  for (const line of String(psText ?? "").split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!Number.isInteger(pid) || !Number.isInteger(ppid)) continue;
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  const out = [];
  const queue = [...(children.get(root) ?? [])];
  const seen = new Set([root]);
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
    queue.push(...(children.get(pid) ?? []));
  }
  return out;
}

/**
 * The session of the process `pid`: its own sessions file, else the file of a process under
 * it, for a terminal whose foreground process is a wrapper that started Claude Code.
 * @template S
 * @param {Map<number, S>} sessions by pid
 * @param {number} pid
 * @param {() => number[]} below the pids under `pid`, asked only when needed
 * @returns {S | null}
 */
export function sessionForPid(sessions, pid, below) {
  if (sessions.has(pid)) return sessions.get(pid);
  for (const child of below()) {
    if (sessions.has(child)) return sessions.get(child);
  }
  return null;
}

/** The folder of a session's subagent transcripts, beside its own transcript. */
export function subagentsDir(transcript) {
  return `${transcript.replace(/\.jsonl$/, "")}/subagents`;
}

/**
 * The files in grep's output, each once in the order of its first write. `created` is true
 * when one of the writes made the file. `writtenAt` is the newest time, in ms, of a line
 * that wrote it, or 0 when no such line has a timestamp. Each line is `<n>:<text>`, where
 * `<text>` is a write match or a `"timestamp":"<ISO 8601>"` match, and lines with one `n`
 * come from one transcript line. A write takes the last timestamp before it on its line,
 * else the first one after it. A line with no `<n>:` stands alone.
 * @param {string} stdout
 * @returns {{path: string, created: boolean, writtenAt: number}[]}
 */
export function parseWrites(stdout) {
  const files = new Map();
  let group = [];
  let groupId = null;
  const flush = () => {
    const stamps = group.map((item) => item.time);
    for (const [i, item] of group.entries()) {
      if (!item.write) continue;
      let time = 0;
      for (let j = i - 1; j >= 0 && time === 0; j--) time = stamps[j] ?? 0;
      for (let j = i + 1; j < group.length && time === 0; j++) time = stamps[j] ?? 0;
      const { path, created } = item.write;
      const known = files.get(path);
      if (known) {
        known.created ||= created;
        known.writtenAt = Math.max(known.writtenAt, time);
      } else {
        files.set(path, { path, created, writtenAt: time });
      }
    }
    group = [];
  };
  let alone = 0;
  for (const raw of String(stdout ?? "").split("\n")) {
    const prefix = /^(\d+):/.exec(raw);
    const text = prefix ? raw.slice(prefix[0].length) : raw;
    const id = prefix ? prefix[1] : `alone${alone++}`;
    if (id !== groupId) {
      flush();
      groupId = id;
    }
    const stamp = /^"timestamp":"([^"]*)"$/.exec(text);
    if (stamp) {
      const time = Date.parse(stamp[1]);
      group.push({ time: Number.isFinite(time) ? time : 0 });
      continue;
    }
    const at = text.indexOf("{");
    if (at < 0) continue;
    let value;
    try {
      value = JSON.parse(`${text.slice(at)}}`);
    } catch {
      continue;
    }
    if (!isObject(value) || !isAbsolute(value.filePath)) continue;
    group.push({ write: { path: value.filePath, created: value.type === "create" } });
  }
  flush();
  return [...files.values()];
}

/**
 * What GREP_SCRIPT printed, one entry for each file it read.
 * @param {string} stdout
 * @returns {{file: string, offset: number, mtime: number, reset: boolean, matches: string[]}[]}
 */
export function parseGrepScript(stdout) {
  const out = [];
  for (const line of String(stdout ?? "").split("\n")) {
    if (line.startsWith("F\t")) {
      const parts = line.split("\t");
      if (parts.length < 5) continue;
      const [offset, mtime, reset] = parts.slice(-3);
      if (!/^\d+$/.test(offset) || !/^\d+$/.test(mtime)) continue;
      out.push({ file: parts.slice(1, -3).join("\t"), offset: Number(offset), mtime: Number(mtime), reset: reset === "1", matches: [] });
    } else if (line.startsWith("M\t") && out.length > 0) {
      out.at(-1).matches.push(line.slice(2));
    }
  }
  return out;
}

/**
 * The files of a session after a read: `base` with the writes in `results` added. A path
 * keeps its place, `created` stays true once any write made the file, and `writtenAt` is
 * the newest write time seen for it. A write line with no timestamp counts at the mtime of
 * its transcript.
 * @param {{path: string, created: boolean, writtenAt: number}[]} base
 * @param {ReturnType<typeof parseGrepScript>} results
 * @returns {{path: string, created: boolean, writtenAt: number}[]}
 */
export function mergeGrepResults(base, results) {
  const files = base.map((file) => ({ ...file }));
  const index = new Map(files.map((file) => [file.path, file]));
  for (const result of results) {
    for (const { path, created, writtenAt } of parseWrites(result.matches.join("\n"))) {
      const time = writtenAt > 0 ? writtenAt : result.mtime * 1000;
      const known = index.get(path);
      if (known) {
        known.created ||= created;
        known.writtenAt = Math.max(known.writtenAt, time);
      } else {
        const file = { path, created, writtenAt: time };
        files.push(file);
        index.set(path, file);
      }
    }
  }
  return files;
}

/** The lower-case extension of a path, or "". */
function extension(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * How the pane shows a file.
 * @param {string} path
 * @returns {"markdown"|"html"|"svg"|"text"}
 */
export function fileKind(path) {
  const ext = extension(path);
  if (MARKDOWN.has(ext)) return "markdown";
  if (HTML.has(ext)) return "html";
  if (ext === "svg") return "svg";
  return "text";
}

/** True when the file is one of the document kinds that the panel lists by default. */
export function isDocumentPath(path) {
  return DOCUMENTS.has(extension(path));
}

/**
 * True when the board lists a written file. Claude Code's own files (memory, settings,
 * transcripts) in an account folder never count, except its plans. An account folder
 * is `~/.claude`, `~/.claude-*`, or any folder in `accounts`. With `documents`, only
 * documents count.
 * @param {string} path
 * @param {"documents"|"all"} mode
 * @param {string} home
 * @param {string[]} [accounts] Absolute paths of the account folders of the sessions.
 */
export function isArtifactPath(path, mode, home, accounts = []) {
  if (!isAbsolute(path)) return false;
  for (const folder of accounts) {
    const base = String(folder ?? "").replace(/\/+$/, "");
    if (base !== "" && path.startsWith(`${base}/`) && !path.slice(base.length + 1).startsWith("plans/")) return false;
  }
  const root = String(home ?? "").replace(/\/+$/, "");
  if (root !== "" && path.startsWith(`${root}/`)) {
    const inner = path.slice(root.length + 1);
    const account = /^\.claude(?:-[^/]+)?\/(.*)$/.exec(inner);
    if (account && !account[1].startsWith("plans/")) return false;
  }
  return mode === "all" || isDocumentPath(path);
}

/**
 * The sizes that SIZE_SCRIPT printed, one per transcript; -1 for a line that is not a number.
 * Null when the count is wrong.
 * @param {string} stdout
 * @param {number} count
 */
export function parseSizes(stdout, count) {
  const lines = String(stdout ?? "").split("\n").filter((line) => line !== "");
  if (lines.length !== count) return null;
  return lines.map((line) => (/^\d+$/.test(line.trim()) ? Number(line.trim()) : -1));
}

/**
 * The stats that STAT_SCRIPT printed for `paths`, by path. Null when the line count is wrong.
 * @param {string} stdout
 * @param {string[]} paths
 * @returns {Record<string, {exists: boolean, mtime: number, crc: string, size: number}> | null}
 */
export function parseStats(stdout, paths) {
  const lines = String(stdout ?? "").split("\n").filter((line) => line !== "");
  if (lines.length !== paths.length) return null;
  const out = {};
  paths.forEach((path, i) => {
    const [state, mtime = "", crc = ""] = lines[i].split("\t");
    if (state !== "ok") {
      out[path] = { exists: false, mtime: 0, crc: "", size: 0 };
      return;
    }
    const seconds = /^\d+$/.test(mtime) ? Number(mtime) : 0;
    const size = Number(crc.trim().split(/\s+/)[1]);
    out[path] = { exists: true, mtime: seconds * 1000, crc: crc.trim(), size: Number.isFinite(size) ? size : 0 };
  });
  return out;
}

function normalizeAgent(value) {
  if (!isObject(value)) return null;
  const text = (v) => (isText(v) ? v : "");
  return { space: text(value.space), spaceName: text(value.spaceName), tabName: text(value.tabName), title: text(value.title) };
}

function normalizeSession(value) {
  if (!isObject(value)) return null;
  const { account, sessionId, cwd, transcript } = value;
  if (!isAbsolute(account) || !isText(sessionId) || !isAbsolute(cwd) || !isAbsolute(transcript)) return null;
  const files = Array.isArray(value.files) ? value.files.filter((file) => isObject(file) && isAbsolute(file.path)).map((file) => ({ path: file.path, created: file.created === true, writtenAt: isTime(file.writtenAt) ? file.writtenAt : 0 })) : [];
  return {
    account,
    sessionId,
    cwd,
    transcript,
    terminal: isText(value.terminal) ? value.terminal : null,
    live: value.live === true,
    agent: normalizeAgent(value.agent),
    lastSeen: isTime(value.lastSeen) ? value.lastSeen : 0,
    files,
  };
}

function normalizeStat(value) {
  if (!isObject(value) || typeof value.exists !== "boolean") return null;
  return { exists: value.exists, mtime: isTime(value.mtime) ? value.mtime : 0, crc: isText(value.crc) ? value.crc : "", size: isTime(value.size) ? value.size : 0 };
}

/**
 * The board in shared state with bad entries dropped. Shared state can hold anything.
 * @param {unknown} value
 */
export function normalizeBoard(value) {
  const board = { readAt: 0, sessions: {}, files: {}, notes: [] };
  if (!isObject(value)) return board;
  if (isTime(value.readAt)) board.readAt = value.readAt;
  if (isObject(value.sessions)) {
    for (const [key, raw] of Object.entries(value.sessions)) {
      const session = normalizeSession(raw);
      if (session) board.sessions[key] = session;
    }
  }
  if (isObject(value.files)) {
    for (const [path, raw] of Object.entries(value.files)) {
      const stat = normalizeStat(raw);
      if (stat && isAbsolute(path)) board.files[path] = stat;
    }
  }
  if (Array.isArray(value.notes)) board.notes = value.notes.filter(isText);
  return board;
}

/**
 * The next board: the live sessions as read now, the sessions of the last board that are no
 * longer live (kept for `keepMs` after they were last seen), and the stats of every file a
 * kept session wrote. A file with no new stat keeps its last one. A session that was live and
 * is not now was last seen now: the board in shared state is not written on every read, so its
 * `lastSeen` of a live session can be old.
 * @param {ReturnType<typeof normalizeBoard>} prev
 * @param {{live: Record<string, object>, stats: Record<string, object>, notes: string[], now: number, keepMs: number}} read
 */
export function mergeBoard(prev, { live, stats, notes, now, keepMs }) {
  const sessions = {};
  for (const [key, session] of Object.entries(prev.sessions)) {
    if (Object.hasOwn(live, key)) continue;
    const lastSeen = session.live ? now : session.lastSeen;
    if (now - lastSeen > keepMs) continue;
    sessions[key] = { ...session, live: false, lastSeen };
  }
  for (const [key, session] of Object.entries(live)) sessions[key] = { ...session, live: true };
  const files = {};
  for (const session of Object.values(sessions)) {
    for (const { path } of session.files) {
      const stat = stats[path] ?? prev.files[path];
      if (stat) files[path] = stat;
    }
  }
  return { readAt: now, sessions, files, notes: [...notes] };
}

/**
 * A review of a file: the file's checksum when it was reviewed, when, and how: marked as
 * reviewed, or feedback sent to its agent.
 * @typedef {{crc: string, at: number, kind: "reviewed"|"feedback"}} Review
 */

/**
 * The reviews in shared state with bad entries dropped.
 * @param {unknown} value
 * @returns {Record<string, Review>}
 */
export function normalizeReviews(value) {
  const out = {};
  if (!isObject(value)) return out;
  for (const [path, review] of Object.entries(value)) {
    if (!isObject(review) || !isText(review.crc) || !isTime(review.at)) continue;
    if (review.kind !== "reviewed" && review.kind !== "feedback") continue;
    out[path] = { crc: review.crc, at: review.at, kind: review.kind };
  }
  return out;
}

/**
 * The reviews without those older than `before` whose file the board no longer lists, or null
 * when there is none to drop.
 * @param {Record<string, Review>} reviews
 * @param {number} before
 * @param {Set<string>} listed the paths the board lists
 */
export function pruneReviews(reviews, before, listed) {
  const kept = Object.fromEntries(Object.entries(reviews).filter(([path, review]) => review.at >= before || listed.has(path)));
  return Object.keys(kept).length === Object.keys(reviews).length ? null : kept;
}

/**
 * The reviews with the file at `path` marked as feedback sent at `at`.
 * @param {Record<string, Review>} reviews
 * @param {string} path
 * @param {string} crc the file's checksum when the feedback was sent
 * @param {number} at
 * @returns {Record<string, Review>}
 */
export function recordFeedback(reviews, path, crc, at) {
  return { ...reviews, [path]: { crc, at, kind: "feedback" } };
}

/**
 * The reviews without the feedback record that `recordFeedback` made at `at`, for a send that
 * failed after the pane recorded it. Null when that record is no longer there, for example
 * after a later review of the file.
 * @param {Record<string, Review>} reviews
 * @param {string} path
 * @param {number} at
 * @returns {Record<string, Review> | null}
 */
export function withdrawFeedback(reviews, path, at) {
  const review = reviews[path];
  if (review?.kind !== "feedback" || review.at !== at) return null;
  const { [path]: _dropped, ...rest } = reviews;
  return rest;
}

/**
 * Where a file stands: never reviewed (`new`), written again since its review (`changed`),
 * waiting for its agent after feedback (`feedback`), or `reviewed`.
 * @param {{crc: string}} file
 * @param {Review|undefined} review
 */
export function reviewStatus(file, review) {
  if (!review) return "new";
  if (review.crc !== file.crc) return "changed";
  return review.kind;
}

/**
 * The name of an agent for people: the title Claude Code gives its terminal (as the tab bar
 * shows it), else the tab's name, then the space.
 * @param {{spaceName: string, tabName: string, title: string}|null} agent
 */
export function agentLabel(agent) {
  if (!agent) return "Ended agent";
  const name = agent.title || agent.tabName;
  return [name, agent.spaceName].filter((part) => part !== "").join(" · ") || "Agent";
}

/**
 * A terminal title without the status mark that Claude Code puts before it (a spinner or a
 * star), so the stored board does not change each time the mark turns.
 * @param {string} title
 */
export function cleanTitle(title) {
  return String(title ?? "").replace(/^(?:[\u2800-\u28FF\u2700-\u27BF·*]\s*)+/u, "").trim();
}

/**
 * The board's rows in three sections, each newest first. A file that no longer exists is
 * left out. A file that several sessions wrote belongs to the live session, then to the one
 * whose transcript has the latest write of it (`writtenAt`), then to the one seen last. With scope `space`, only files of agents in `space` show.
 * @param {ReturnType<typeof normalizeBoard>} board
 * @param {Record<string, Review>} reviews
 * @param {{mode: "documents"|"all", scope: "space"|"all", space: string|null, home: string}} options
 */
export function artifactSections(board, reviews, { mode, scope, space, home }) {
  const accounts = [...new Set(Object.values(board.sessions).map((session) => session.account).filter((account) => typeof account === "string" && account !== ""))];
  const owners = new Map();
  for (const [key, session] of Object.entries(board.sessions)) {
    for (const { path, writtenAt } of session.files) {
      const owner = owners.get(path);
      const current = owner ? board.sessions[owner.key] : null;
      const wins = !current || (session.live !== current.live ? session.live : writtenAt !== owner.writtenAt ? writtenAt > owner.writtenAt : session.lastSeen > current.lastSeen);
      if (wins) owners.set(path, { key, writtenAt });
    }
  }
  const rows = [];
  for (const [path, { key }] of owners) {
    const file = board.files[path];
    if (!file?.exists || !isArtifactPath(path, mode, home, accounts)) continue;
    const session = board.sessions[key];
    if (scope === "space" && session.agent?.space !== space) continue;
    const slash = path.lastIndexOf("/");
    rows.push({
      path,
      name: path.slice(slash + 1),
      folder: tildePath(path.slice(0, slash) || "/", home),
      mtime: file.mtime,
      crc: file.crc,
      status: reviewStatus(file, reviews[path]),
      review: reviews[path] ?? null,
      session: key,
      terminal: session.terminal,
      live: session.live,
      agent: agentLabel(session.agent),
    });
  }
  rows.sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : 1));
  return {
    toReview: rows.filter((row) => row.status === "new" || row.status === "changed"),
    feedback: rows.filter((row) => row.status === "feedback"),
    reviewed: rows.filter((row) => row.status === "reviewed"),
  };
}

/**
 * A path's place in an order, with the paths before and after it; null when it is not there.
 * @param {string[]} order
 * @param {string} path
 */
export function positionOf(order, path) {
  const at = order.indexOf(path);
  if (at < 0) return null;
  return { index: at + 1, total: order.length, prev: order[at - 1] ?? null, next: order[at + 1] ?? null };
}

/**
 * The terminal that feedback on a file goes to: the terminal of the session that wrote it,
 * while that session is live and the terminal still runs. Null otherwise.
 * @param {ReturnType<typeof normalizeBoard>} board
 * @param {string} key the session's board key
 * @param {Set<string>} liveTerminals addresses of the live Claude Code terminals
 */
export function sendTarget(board, key, liveTerminals) {
  const session = board.sessions[key];
  if (!session?.live || session.terminal === null || !liveTerminals.has(session.terminal)) return null;
  return { terminal: session.terminal, label: agentLabel(session.agent) };
}

/**
 * The prompt that carries a person's feedback on a file to its agent. It starts with a line
 * break: `hc send` pastes it after any text that the person typed in the terminal and did not
 * send, so that text stays on a line of its own.
 */
export function feedbackMessage(path, text) {
  return `\nReview of ${path}:\n\n${String(text).trim()}`;
}

/** Text as a fenced code block, with a fence longer than any run of backticks in it. */
export function codeBlock(text, language) {
  const longest = Math.max(0, ...(String(text).match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${text}\n${fence}`;
}

/** The code block language of a text file, from its extension. */
export function languageOf(path) {
  const ext = extension(path);
  return /^[a-z0-9]+$/.test(ext) ? ext : "";
}

/**
 * The cache file, relative to Herdr's app folder, that holds the copy of a picture with this
 * checksum, so a changed picture gets a new name and is not drawn from an old copy.
 * @param {string} path
 * @param {string} crc
 */
export function imageCacheFile(path, crc) {
  // FNV-1a, 32 bits, twice with different seeds for fewer clashes.
  const hash = (seed) => {
    let h = seed >>> 0;
    const text = `${path}\0${crc}`;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return `${IMAGE_CACHE}/${hash(0x811c9dc5)}${hash(0x50c5d1f)}.svg`;
}

/**
 * The panel's own settings: which files show, and how many days the files of an ended agent stay.
 * @param {unknown} value
 * @returns {{files: "documents"|"all", keepDays: number}}
 */
export function normalizeSettings(value) {
  if (!isObject(value)) return { ...DEFAULT_SETTINGS };
  return {
    files: value.files === "all" ? "all" : "documents",
    keepDays: KEEP_DAYS.includes(value.keepDays) ? value.keepDays : DEFAULT_SETTINGS.keepDays,
  };
}

/** @returns {"space"|"all"} */
export function normalizeScope(value) {
  return value === "all" ? "all" : "space";
}

/** The selected file's path, or null. */
export function normalizeSelected(value) {
  return isObject(value) && isAbsolute(value.path) ? value.path : null;
}
