// Reads the board of written files: the live Claude Code terminals, their sessions, the
// files their transcripts say they wrote, and a checksum of each file. Herdr's functions
// come in through `io`, so Node can test the flow.

import { descendantPids } from "./process-tree.js";
import { accountFolderOf } from "./agent-accounts.js";
import { tildePath } from "./paths.js";
import {
  GREP_SCRIPT,
  SIZE_SCRIPT,
  STAT_MS,
  STAT_SCRIPT,
  claudeTerminals,
  cleanTitle,
  isArtifactPath,
  mergeBoard,
  mergeGrepResults,
  parseGrepScript,
  parseSession,
  parseSizes,
  parseStats,
  projectDir,
  sessionForPid,
  sessionKey,
  transcriptPath,
  subagentsDir,
  WRITES_PATTERN,
} from "./artifacts.js";

const PS_MS = 5_000;
const SCRIPT_MS = 20_000;
const GREP_MS = 30_000;
/** How often a session whose project folder is missing looks for its transcript in every folder. */
const SCAN_MS = 60_000;
/** Paths per run of the stat script, to stay far below the argument limit. */
const STAT_CHUNK = 200;

/**
 * @typedef {{code: number, stdout: string, stderr: string}} ExecResult
 * @typedef {{
 *   exec: (command: string, args: string[], options?: {timeout?: number}) => Promise<ExecResult>,
 *   readTextFile: (path: string) => Promise<string|null>,
 *   readdir: (path: string) => Promise<string[]>,
 *   terminals: () => unknown,
 *   agents: () => Array<{address: string, space: string, space_name: string, tab_name: string, title: string}>,
 *   home: () => string,
 * }} ReaderIO
 */

/**
 * A reader that keeps what it learned between reads: the account folder of each pid and the
 * transcript of each session, so a read runs `ps` and looks for a transcript only once.
 * @param {ReaderIO} io
 */
export function createReader(io) {
  /** pid -> account folder, for the pids that the last read looked up */
  const accounts = new Map();
  /** The pids that the current read looked up. */
  let looked = new Set();
  /** session key -> transcript path */
  const transcripts = new Map();
  /** session key -> the transcript size at its last grep, once the caller kept that read */
  const sizes = new Map();
  /** session key -> transcript file -> the byte offset that its last kept grep reached */
  const offsets = new Map();
  /** session key -> when every project folder was last searched for its transcript */
  const scannedAt = new Map();
  let statAt = 0;
  /** What the last read learned, kept only when the caller commits it. */
  let pending = { sizes: new Map(), offsets: new Map(), statAt: null };

  async function accountOf(pid) {
    looked.add(pid);
    if (accounts.has(pid)) return accounts.get(pid);
    const folder = await accountFolderOf(io.exec, pid, io.home(), PS_MS);
    if (folder !== null) accounts.set(pid, folder);
    return folder;
  }

  /**
   * Runs GREP_SCRIPT on the transcript of a session and its subagent transcripts, each from
   * its offset. Null when the script failed.
   */
  async function grepFiles(transcript, known) {
    let names = [];
    try {
      names = (await io.readdir(subagentsDir(transcript))).filter((name) => name.endsWith(".jsonl")).sort();
    } catch {
      // Most sessions have no subagents folder.
    }
    const files = [transcript, ...names.map((name) => `${subagentsDir(transcript)}/${name}`)];
    const args = files.flatMap((file) => [file, String(known?.get(file) ?? 0)]);
    const reply = await io.exec("/bin/sh", ["-c", GREP_SCRIPT, "sh", WRITES_PATTERN, ...args], { timeout: GREP_MS });
    return reply.code === 0 ? parseGrepScript(reply.stdout) : null;
  }

  /** The sessions files of an account, by pid. */
  async function sessionsOf(account) {
    const out = new Map();
    const names = await io.readdir(`${account}/sessions`);
    await Promise.all(
      names
        .filter((name) => /^\d+\.json$/.test(name))
        .map(async (name) => {
          let text = null;
          try {
            text = await io.readTextFile(`${account}/sessions/${name}`);
          } catch {
            return;
          }
          const session = parseSession(text);
          if (session) out.set(session.pid, session);
        }),
    );
    return out;
  }

  /**
   * The transcript of a session: where Claude Code names it, else, when that folder does not
   * exist, the projects folder that holds it. That search lists every project folder, so it
   * runs at most once a minute per session.
   */
  async function transcriptOf(account, session, now) {
    const key = sessionKey(account, session.sessionId);
    if (transcripts.has(key)) return transcripts.get(key);
    const file = `${session.sessionId}.jsonl`;
    let names = null;
    try {
      names = await io.readdir(`${account}/projects/${projectDir(session.cwd)}`);
    } catch {
      // Claude Code shortens a long folder name; look in every folder below.
    }
    let found = null;
    if (names !== null) {
      // The folder exists: a brand-new session has no transcript in it yet.
      if (names.includes(file)) found = transcriptPath(account, session.cwd, session.sessionId);
    } else if (now - (scannedAt.get(key) ?? -Infinity) >= SCAN_MS) {
      scannedAt.set(key, now);
      let dirs = [];
      try {
        dirs = await io.readdir(`${account}/projects`);
      } catch {
        dirs = [];
      }
      for (const dir of dirs) {
        try {
          if ((await io.readdir(`${account}/projects/${dir}`)).includes(file)) {
            found = `${account}/projects/${dir}/${file}`;
            break;
          }
        } catch {
          // Not a folder.
        }
      }
    }
    // Ask again on a later read until the transcript is found.
    if (found !== null) {
      transcripts.set(key, found);
      scannedAt.delete(key);
    }
    return found;
  }

  /**
   * One read. Returns the next board from `prev`.
   * @param {ReturnType<typeof import("./artifacts.js").normalizeBoard>} prev
   * @param {{now: number, keepMs: number}} options
   */
  async function read(prev, { now, keepMs }) {
    const notes = [];
    const home = io.home();
    pending = { sizes: new Map(), offsets: new Map(), statAt: null };
    looked = new Set();
    const info = new Map((io.agents() ?? []).map((agent) => [agent.address, agent]));
    const running = claudeTerminals(io.terminals());

    // The sessions files of each account, read once per read; null when the folder could not be read.
    const sessionsByAccount = new Map();
    const sessionsIn = async (account) => {
      if (!sessionsByAccount.has(account)) {
        let sessions = null;
        try {
          sessions = await sessionsOf(account);
        } catch {
          notes.push(`Could not read the Claude Code sessions in ${tildePath(account, home)}.`);
        }
        sessionsByAccount.set(account, sessions);
      }
      return sessionsByAccount.get(account);
    };

    // The process tree, read once and only when a terminal's own pid has no sessions file.
    let tree = null;
    const below = (pid) => () => (tree === null ? [] : descendantPids(tree, pid));
    const readTree = async () => {
      if (tree !== null) return;
      try {
        const reply = await io.exec("ps", ["-A", "-o", "pid=,ppid="], { timeout: PS_MS });
        tree = reply.code === 0 ? reply.stdout : "";
      } catch {
        tree = "";
      }
    };

    /** The account and session of a terminal, or null. */
    const resolve = async (terminal) => {
      const account = await accountOf(terminal.pid).catch(() => null);
      if (account === null) return null;
      const sessions = await sessionsIn(account);
      if (sessions?.has(terminal.pid)) return { account, session: sessions.get(terminal.pid) };
      await readTree();
      const session = sessions ? sessionForPid(sessions, terminal.pid, below(terminal.pid)) : null;
      if (session) return { account, session };
      // A wrapper can set CLAUDE_CONFIG_DIR only for the Claude Code process it starts.
      for (const pid of below(terminal.pid)()) {
        const other = await accountOf(pid).catch(() => null);
        if (other === null || other === account) continue;
        const found = (await sessionsIn(other))?.get(pid);
        if (found) return { account: other, session: found };
      }
      return null;
    };

    const live = {};
    const tried = new Set();
    for (const terminal of running) {
      const resolved = await resolve(terminal);
      if (!resolved) continue;
      const { account, session } = resolved;
      const key = sessionKey(account, session.sessionId);
      tried.add(key);
      const transcript = await transcriptOf(account, session, now);
      if (transcript === null) continue;
      const agent = info.get(terminal.address);
      const before = prev.sessions[key];
      live[key] = {
        account,
        sessionId: session.sessionId,
        cwd: session.cwd,
        transcript,
        terminal: terminal.address,
        live: true,
        agent: agent ? { space: agent.space ?? "", spaceName: agent.space_name ?? "", tabName: agent.tab_name ?? "", title: cleanTitle(agent.title ?? "") } : (before?.agent ?? null),
        lastSeen: now,
        files: before?.files ?? [],
      };
    }

    // A session that was live in a terminal that still runs Claude Code, and that this read
    // could not find again, stays live: a failed ps or folder read must not end it.
    const addresses = new Set(running.map((terminal) => terminal.address));
    const taken = new Set(Object.values(live).map((session) => session.terminal));
    const kept = {};
    for (const [key, before] of Object.entries(prev.sessions)) {
      if (!before.live || live[key] || !addresses.has(before.terminal) || taken.has(before.terminal)) continue;
      kept[key] = { ...before, lastSeen: now };
    }

    // Transcript sizes; a session is read again only when its transcripts grew or changed.
    const keys = Object.keys(live);
    const grepped = new Set();
    if (keys.length > 0) {
      let measured = null;
      try {
        const reply = await io.exec("/bin/sh", ["-c", SIZE_SCRIPT, "sh", ...keys.map((key) => live[key].transcript)], { timeout: SCRIPT_MS });
        measured = reply.code === 0 ? parseSizes(reply.stdout, keys.length) : null;
      } catch {
        measured = null;
      }
      if (measured === null) notes.push("Could not read the size of the agent transcripts.");
      for (const [i, key] of keys.entries()) {
        const size = measured?.[i] ?? -1;
        const session = live[key];
        if (size >= 0 && size === sizes.get(key) && prev.sessions[key]) continue;
        try {
          // Offsets count only for a session that is on the previous board and whose offsets a caller kept.
          const known = prev.sessions[key] ? offsets.get(key) : undefined;
          let results = await grepFiles(session.transcript, known);
          let fresh = false;
          let base = known ? (prev.sessions[key].files ?? []) : [];
          if (results?.some((result) => result.reset)) {
            results = await grepFiles(session.transcript, undefined);
            base = [];
            fresh = true;
          }
          if (results !== null) {
            // A grown transcript can mean a file was written again with the same list, so the stats run too.
            session.files = mergeGrepResults(base, results);
            const next = new Map(known && !fresh ? known : []);
            for (const result of results) next.set(result.file, result.offset);
            pending.sizes.set(key, size);
            pending.offsets.set(key, next);
            grepped.add(key);
          } else {
            notes.push("Could not read an agent transcript.");
          }
        } catch {
          notes.push("Could not read an agent transcript.");
        }
      }
    }

    // Checksums: of every listed file every STAT_MS, else of the files of the sessions read in this read.
    let stats = {};
    const fullPass = now - statAt >= STAT_MS;
    const listed = mergeBoard(prev, { live: { ...kept, ...live }, stats: {}, notes: [], now, keepMs });
    if (fullPass || grepped.size > 0) {
      const accountFolders = [...new Set(Object.values(listed.sessions).map((session) => session.account))];
      const sessions = Object.entries(listed.sessions).filter(([key]) => fullPass || grepped.has(key));
      const paths = [...new Set(sessions.flatMap(([, session]) => session.files.map((file) => file.path)))].filter((path) => !path.includes("\n") && isArtifactPath(path, "all", home, accountFolders));
      let failed = false;
      for (let i = 0; i < paths.length; i += STAT_CHUNK) {
        const chunk = paths.slice(i, i + STAT_CHUNK);
        try {
          const reply = await io.exec("/bin/sh", ["-c", STAT_SCRIPT, "sh", ...chunk], { timeout: SCRIPT_MS });
          const parsed = reply.code === 0 ? parseStats(reply.stdout, chunk) : null;
          if (parsed === null) failed = true;
          else Object.assign(stats, parsed);
        } catch {
          failed = true;
        }
      }
      if (failed) notes.push("Could not check some written files.");
      else if (fullPass) pending.statAt = now;
    }

    // A pid that this read did not look up belongs to a process that ended. The system can give
    // that pid to a new process, so the next lookup runs ps again.
    for (const pid of accounts.keys()) if (!looked.has(pid)) accounts.delete(pid);

    const board = mergeBoard(prev, { live: { ...kept, ...live }, stats, notes, now, keepMs });

    // Keep the caches to the sessions of the board and to the sessions this read looked for.
    for (const key of [...sizes.keys(), ...offsets.keys(), ...transcripts.keys()]) {
      if (board.sessions[key]) continue;
      sizes.delete(key);
      offsets.delete(key);
      transcripts.delete(key);
    }
    for (const key of scannedAt.keys()) if (!tried.has(key)) scannedAt.delete(key);
    return board;
  }

  return {
    read,
    /**
     * Keeps what the last read learned: the transcript sizes it grepped and when it checked
     * the files. Call it once the read's board is in shared state, so a read whose board was
     * thrown away greps those transcripts again.
     */
    commit() {
      for (const [key, size] of pending.sizes) sizes.set(key, size);
      for (const [key, files] of pending.offsets) offsets.set(key, files);
      if (pending.statAt !== null) statAt = pending.statAt;
      pending = { sizes: new Map(), offsets: new Map(), statAt: null };
    },
    /** Forgets the cached lookups, so the next read finds everything again. */
    clear() {
      accounts.clear();
      transcripts.clear();
      sizes.clear();
      offsets.clear();
      scannedAt.clear();
      statAt = 0;
      pending = { sizes: new Map(), offsets: new Map(), statAt: null };
    },
  };
}

/**
 * True when two boards differ in what the panel shows, so a read that found nothing new
 * does not write shared state. The time a live session was last seen does not count.
 */
export function boardChanged(a, b) {
  const strip = (board) =>
    JSON.stringify({
      sessions: Object.fromEntries(Object.entries(board.sessions).map(([key, session]) => [key, session.live ? { ...session, lastSeen: 0 } : session])),
      files: board.files,
      notes: board.notes,
    });
  return strip(a) !== strip(b);
}
