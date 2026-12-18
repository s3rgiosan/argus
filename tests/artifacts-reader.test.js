import { test } from "node:test";
import assert from "node:assert/strict";
import { createReader, boardChanged } from "../mods/argus-artifacts/reader.js";
import { GREP_SCRIPT, SIZE_SCRIPT, STAT_MS, STAT_SCRIPT, WRITES_PATTERN, artifactSections, normalizeBoard } from "../mods/argus-artifacts/artifacts.js";

const HOME = "/home/test";
const ACCOUNT = `${HOME}/.claude-work`;
const REPO = `${HOME}/repo`;
const TRANSCRIPT = `${ACCOUNT}/projects/-home-test-repo/s-1.jsonl`;
const write = (type, path) => `"toolUseResult":{"type":"${type}","filePath":"${path}"`;

/** A made-up computer: one Claude Code agent in t1, run from the `.claude-work` account. */
function fakeIO() {
  const io = {
    pid: 101,
    sessionPid: 101,
    sessionId: "s-1",
    size: 100,
    grepOut: `${write("create", `${REPO}/plan.md`)}\n`,
    tree: "  1 0\n100 1\n101 100\n",
    projects: { "-home-test-repo": ["s-1.jsonl"] },
    files: { [`${REPO}/plan.md`]: "ok\t1700000000\t11 5" },
    psFails: false,
    // The CLAUDE_CONFIG_DIR that `ps eww` shows for a pid; a pid not listed shows ACCOUNT.
    // null shows none, which means the default ~/.claude.
    envOf: {},
    // The account whose sessions folder holds the session file.
    sessionAccount: ACCOUNT,
    // Folders that fail to list for the next read only.
    failOnce: new Set(),
    readdirs: [],
    // The session folders that hold a subagents folder.
    subagents: new Set(),
    calls: [],
    // Text of the transcripts by path; the main transcript holds grepOut. One line is one match.
    texts: {},
    mtimes: {},
    grepArgs: [],
    home: () => HOME,
    terminals: () => [{ address: "t1", state: "live", program: { key: "claude" }, foreground: { pid: io.pid } }],
    agents: () => [{ address: "t1", space: "s1", space_name: "Example space", tab_name: "Example tab", title: "✳ Example title" }],
    readdir: async (path) => {
      io.readdirs.push(path);
      if (io.failOnce.delete(path)) throw new Error("EIO");
      if (path === `${io.sessionAccount}/sessions`) return [`${io.sessionPid}.json`, "notes.txt"];
      if (path.endsWith("/sessions")) return [];
      if (path === `${ACCOUNT}/projects`) return Object.keys(io.projects);
      const dir = path.slice(`${ACCOUNT}/projects/`.length);
      if (path.startsWith(`${ACCOUNT}/projects/`) && io.projects[dir]) return io.projects[dir];
      if (path.endsWith("/subagents") && io.subagents.has(path)) return ["agent-a1.jsonl"];
      throw new Error("ENOENT");
    },
    readTextFile: async (path) => (path === `${io.sessionAccount}/sessions/${io.sessionPid}.json` ? JSON.stringify({ pid: io.sessionPid, sessionId: io.sessionId, cwd: REPO }) : null),
    exec: async (command, args) => {
      io.calls.push([command, args[0] === "-c" ? args[1] : args[0]]);
      if (command === "ps" && args[0] === "eww") {
        if (io.psFails) return { code: 1, stdout: "", stderr: "no such process" };
        const pid = Number(args.at(-1));
        const account = Object.hasOwn(io.envOf, pid) ? io.envOf[pid] : ACCOUNT;
        return { code: 0, stdout: account === null ? "sh TERM=xterm\n" : `claude CLAUDE_CONFIG_DIR=${account} TERM=xterm\n`, stderr: "" };
      }
      if (command === "ps") return { code: 0, stdout: io.tree, stderr: "" };
      if (command === "/bin/sh" && args[1] === GREP_SCRIPT) {
        io.grepArgs.push(args.slice(3));
        const pairs = args.slice(4);
        let out = "";
        for (let i = 0; i < pairs.length; i += 2) {
          const file = pairs[i];
          const text = file === TRANSCRIPT ? io.grepOut : io.texts[file];
          if (text === undefined) continue;
          const bytes = Buffer.from(text);
          let offset = Number(pairs[i + 1]);
          const reset = offset > bytes.length;
          if (reset) offset = 0;
          const end = bytes.lastIndexOf(10) + 1;
          const chunk = end > offset ? bytes.subarray(offset, end).toString() : "";
          out += `F\t${file}\t${Math.max(end, offset)}\t${io.mtimes[file] ?? 1_700_000_000}\t${reset ? 1 : 0}\n`;
          // Like the script: for each line with a write, the timestamp and the write match, numbered by line.
          let n = 0;
          for (const line of chunk.split("\n")) {
            if (!new RegExp(WRITES_PATTERN).test(line)) continue;
            n += 1;
            for (const match of line.match(new RegExp(`"timestamp":"[^"]*"|${WRITES_PATTERN}`, "g"))) out += `M\t${n}:${match}\n`;
          }
        }
        return { code: 0, stdout: out, stderr: "" };
      }
      if (command === "/bin/sh" && args[1] === SIZE_SCRIPT) return { code: 0, stdout: args.slice(3).map(() => `${io.size}\n`).join(""), stderr: "" };
      if (command === "/bin/sh" && args[1] === STAT_SCRIPT) return { code: 0, stdout: args.slice(3).map((path) => `${io.files[path] ?? "missing"}\n`).join(""), stderr: "" };
      throw new Error(`unexpected ${command}`);
    },
  };
  return io;
}

const count = (io, command, what) => io.calls.filter(([c, a]) => c === command && (what === undefined || a === what)).length;
const grepRuns = (io) => count(io, "/bin/sh", GREP_SCRIPT);
const OPTIONS = { now: 1_000_000, keepMs: 7 * 86_400_000 };

test("a read finds the agent's session, the files it wrote and their checksums", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const board = await reader.read(normalizeBoard(null), OPTIONS);
  const session = board.sessions[`${ACCOUNT}|s-1`];
  assert.equal(session.transcript, TRANSCRIPT);
  assert.equal(session.terminal, "t1");
  assert.equal(session.live, true);
  assert.deepEqual(session.agent, { space: "s1", spaceName: "Example space", tabName: "Example tab", title: "Example title" });
  assert.deepEqual(session.files, [{ path: `${REPO}/plan.md`, created: true, writtenAt: 1_700_000_000_000 }]);
  assert.deepEqual(board.files[`${REPO}/plan.md`], { exists: true, mtime: 1_700_000_000_000, crc: "11 5", size: 5 });
  assert.deepEqual(board.notes, []);
});

test("a transcript that did not grow is not read again, and ps runs once per pid", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  const second = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(grepRuns(io), 1);
  assert.equal(count(io, "ps", "eww"), 1);
  // No transcript grew and the stat interval has not passed: no stat run.
  assert.equal(count(io, "/bin/sh", STAT_SCRIPT), 1);
  assert.equal(boardChanged(first, second), false);

  io.size = 200;
  io.grepOut += `${write("create", `${REPO}/report.html`)}\n`;
  io.files[`${REPO}/report.html`] = "ok\t1700000100\t22 7";
  const third = await reader.read(second, { ...OPTIONS, now: OPTIONS.now + 10_000 });
  assert.equal(grepRuns(io), 2);
  assert.deepEqual(third.sessions[`${ACCOUNT}|s-1`].files.map((file) => file.path), [`${REPO}/plan.md`, `${REPO}/report.html`]);
  assert.equal(third.files[`${REPO}/report.html`].crc, "22 7");
  assert.equal(boardChanged(second, third), true);
});

test("the stats run again after STAT_MS even when no transcript grew", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  io.files[`${REPO}/plan.md`] = "ok\t1700000200\t33 9";
  const later = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + STAT_MS });
  assert.equal(later.files[`${REPO}/plan.md`].crc, "33 9");
});

test("a wrapper in the foreground finds the session of the Claude Code process under it", async () => {
  const io = fakeIO();
  io.pid = 100;
  const board = await createReader(io).read(normalizeBoard(null), OPTIONS);
  assert.ok(board.sessions[`${ACCOUNT}|s-1`]);
  assert.equal(count(io, "ps", "-A"), 1);
});

test("a transcript in a shortened folder is found by its file name", async () => {
  const io = fakeIO();
  io.projects = { "-home-test-re-1a2b": ["s-1.jsonl"] };
  const board = await createReader(io).read(normalizeBoard(null), OPTIONS);
  assert.equal(board.sessions[`${ACCOUNT}|s-1`].transcript, `${ACCOUNT}/projects/-home-test-re-1a2b/s-1.jsonl`);
});

test("a project folder without the transcript yet is not a reason to scan every folder", async () => {
  const io = fakeIO();
  io.projects = { "-home-test-repo": [], "-home-test-other": ["s-9.jsonl"] };
  const reader = createReader(io);
  await reader.read(normalizeBoard(null), OPTIONS);
  await reader.read(normalizeBoard(null), { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(io.readdirs.filter((path) => path === `${ACCOUNT}/projects`).length, 0);
});

test("a missing project folder is looked for in every folder at most once a minute", async () => {
  const io = fakeIO();
  io.projects = {};
  const reader = createReader(io);
  const scans = () => io.readdirs.filter((path) => path === `${ACCOUNT}/projects`).length;
  await reader.read(normalizeBoard(null), OPTIONS);
  await reader.read(normalizeBoard(null), { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(scans(), 1);
  await reader.read(normalizeBoard(null), { ...OPTIONS, now: OPTIONS.now + 61_000 });
  assert.equal(scans(), 2);
});

test("a wrapper that sets the account only for its child finds the child's account", async () => {
  const io = fakeIO();
  io.pid = 100;
  io.envOf = { 100: null };
  const board = await createReader(io).read(normalizeBoard(null), OPTIONS);
  assert.ok(board.sessions[`${ACCOUNT}|s-1`]);
});

test("a live agent that one read cannot resolve stays live with its files", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  io.failOnce.add(`${ACCOUNT}/sessions`);
  const second = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(second.sessions[`${ACCOUNT}|s-1`].live, true);
  assert.deepEqual(second.sessions[`${ACCOUNT}|s-1`].files, first.sessions[`${ACCOUNT}|s-1`].files);
  assert.equal(second.sessions[`${ACCOUNT}|s-1`].terminal, "t1");
});

test("a read that is not committed greps again next time", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  // The caller threw the result away: no commit.
  await reader.read(first, OPTIONS);
  assert.equal(grepRuns(io), 2);
  reader.commit();
  await reader.read(first, OPTIONS);
  assert.equal(grepRuns(io), 2);
});

test("a session with no transcript yet is left out until it has one", async () => {
  const io = fakeIO();
  io.projects = {};
  const reader = createReader(io);
  const board = await reader.read(normalizeBoard(null), OPTIONS);
  assert.deepEqual(board.sessions, {});
  io.projects = { "-home-test-repo": ["s-1.jsonl"] };
  const later = await reader.read(board, OPTIONS);
  assert.ok(later.sessions[`${ACCOUNT}|s-1`]);
});

test("an agent that ends keeps its files as an ended session; a new session in the same terminal is added", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  // /clear starts a new session in the same process.
  io.sessionId = "s-2";
  io.projects["-home-test-repo"].push("s-2.jsonl");
  const second = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(second.sessions[`${ACCOUNT}|s-1`].live, false);
  assert.equal(second.sessions[`${ACCOUNT}|s-1`].lastSeen, OPTIONS.now + 5000);
  assert.equal(second.sessions[`${ACCOUNT}|s-2`].live, true);
  // Past the keep time, the ended session goes.
  const third = await reader.read(second, { ...OPTIONS, now: OPTIONS.now + 5000 + OPTIONS.keepMs + 1 });
  assert.equal(third.sessions[`${ACCOUNT}|s-1`], undefined);
});

test("a pid that no read sees is forgotten, so a new process with that pid is looked up again", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const terminals = io.terminals;
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  io.terminals = () => [];
  const second = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  io.terminals = terminals;
  await reader.read(second, { ...OPTIONS, now: OPTIONS.now + 10_000 });
  assert.equal(count(io, "ps", "eww"), 2);
});

test("a ps that fails leaves the agent out without a note, and a later read tries again", async () => {
  const io = fakeIO();
  io.psFails = true;
  const reader = createReader(io);
  const board = await reader.read(normalizeBoard(null), OPTIONS);
  assert.deepEqual(board.sessions, {});
  io.psFails = false;
  const later = await reader.read(board, OPTIONS);
  assert.ok(later.sessions[`${ACCOUNT}|s-1`]);
});

test("a session with no writes and no subagents folder has no files and no note", async () => {
  const io = fakeIO();
  io.grepOut = "";
  const reader = createReader(io);
  const board = await reader.read(normalizeBoard(null), OPTIONS);
  assert.deepEqual(board.notes, []);
  assert.deepEqual(board.sessions[`${ACCOUNT}|s-1`].files, []);
  assert.deepEqual(io.grepArgs[0].slice(1), [TRANSCRIPT, "0"]);
  // The size is kept once committed, so the next read does not grep again.
  reader.commit();
  await reader.read(board, OPTIONS);
  assert.equal(grepRuns(io), 1);
});

test("a session with a subagents folder greps it too", async () => {
  const io = fakeIO();
  io.subagents.add(`${ACCOUNT}/projects/-home-test-repo/s-1/subagents`);
  await createReader(io).read(normalizeBoard(null), OPTIONS);
  const sub = `${ACCOUNT}/projects/-home-test-repo/s-1/subagents/agent-a1.jsonl`;
  assert.deepEqual(io.grepArgs[0].slice(1), [TRANSCRIPT, "0", sub, "0"]);
});

test("a failed grep leaves a note and keeps the files it had", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  io.size = 300;
  const exec = io.exec;
  io.exec = async (command, args, options) => (command === "/bin/sh" && args[1] === GREP_SCRIPT ? { code: 2, stdout: "", stderr: "denied" } : exec(command, args, options));
  const second = await reader.read(first, OPTIONS);
  assert.deepEqual(second.notes, ["Could not read an agent transcript."]);
  assert.deepEqual(second.sessions[`${ACCOUNT}|s-1`].files, first.sessions[`${ACCOUNT}|s-1`].files);
});

test("boardChanged ignores when a live session was last seen", () => {
  const board = normalizeBoard({
    sessions: { a: { account: ACCOUNT, sessionId: "a", cwd: REPO, transcript: TRANSCRIPT, terminal: "t1", live: true, agent: null, lastSeen: 1, files: [] } },
  });
  const later = normalizeBoard({ ...board, sessions: { a: { ...board.sessions.a, lastSeen: 2 } } });
  assert.equal(boardChanged(board, later), false);
  const ended = normalizeBoard({ ...board, sessions: { a: { ...board.sessions.a, live: false } } });
  assert.equal(boardChanged(board, ended), true);
});

/** Two agents: s-1 in t1 and s-2 in t2, each with its own written file and transcript size. */
function twoAgents() {
  const io = fakeIO();
  const other = `${REPO}/other.md`;
  io.files[other] = "ok\t1700000050\t44 6";
  io.sizes = { "s-1": 100, "s-2": 100 };
  io.texts[`${ACCOUNT}/projects/-home-test-repo/s-2.jsonl`] = `${write("create", other)}\n`;
  io.terminals = () => [
    { address: "t1", state: "live", program: { key: "claude" }, foreground: { pid: 101 } },
    { address: "t2", state: "live", program: { key: "claude" }, foreground: { pid: 102 } },
  ];
  const readdir = io.readdir;
  io.readdir = async (path) => (path === `${ACCOUNT}/sessions` ? ["101.json", "102.json"] : readdir(path));
  io.projects = { "-home-test-repo": ["s-1.jsonl", "s-2.jsonl"] };
  io.readTextFile = async (path) => {
    const pid = /sessions\/(\d+)\.json$/.exec(path)?.[1];
    return pid ? JSON.stringify({ pid: Number(pid), sessionId: pid === "101" ? "s-1" : "s-2", cwd: REPO }) : null;
  };
  const exec = io.exec;
  io.exec = async (command, args) => {
    if (command === "/bin/sh" && args[1] === SIZE_SCRIPT) {
      return { code: 0, stdout: args.slice(3).map((path) => `${io.sizes[path.includes("s-2") ? "s-2" : "s-1"]}\n`).join(""), stderr: "" };
    }
    return exec(command, args);
  };
  io.statArgs = () => io.statRuns;
  io.statRuns = [];
  const base = io.exec;
  io.exec = async (command, args) => {
    if (command === "/bin/sh" && args[1] === STAT_SCRIPT) io.statRuns.push(args.slice(3));
    return base(command, args);
  };
  return io;
}

test("a session that is not on the previous board is read again even when its transcript size is unchanged", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  assert.equal(grepRuns(io), 1);
  const second = await reader.read(normalizeBoard(null), { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(grepRuns(io), 2);
  assert.deepEqual(second.sessions[`${ACCOUNT}|s-1`].files, first.sessions[`${ACCOUNT}|s-1`].files);
  assert.equal(second.sessions[`${ACCOUNT}|s-1`].files.length, 1);
});

test("a session that leaves the board is forgotten, so its transcript is read again when it returns", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  io.terminals = () => [];
  const gone = await reader.read(normalizeBoard(null), { ...OPTIONS, now: OPTIONS.now + 5000 });
  reader.commit();
  assert.deepEqual(gone.sessions, {});
  io.terminals = () => [{ address: "t1", state: "live", program: { key: "claude" }, foreground: { pid: io.pid } }];
  const back = await reader.read(gone, { ...OPTIONS, now: OPTIONS.now + 9 * 86_400_000 });
  assert.equal(grepRuns(io), 2);
  assert.equal(back.sessions[`${ACCOUNT}|s-1`].files.length, 1);
});

test("between full stat passes only the files of a session that was read again are checked", async () => {
  const io = twoAgents();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  assert.deepEqual(io.statRuns.length, 1);
  assert.deepEqual([...io.statRuns[0]].sort(), [`${REPO}/other.md`, `${REPO}/plan.md`]);
  io.statRuns.length = 0;
  io.sizes["s-1"] = 200;
  await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.equal(io.statRuns.length, 1);
  assert.deepEqual(io.statRuns[0], [`${REPO}/plan.md`]);
});

const SUB = `${ACCOUNT}/projects/-home-test-repo/s-1/subagents/agent-a1.jsonl`;

test("a second read passes the offsets it reached and reads only the new lines, merging the files", async () => {
  const io = fakeIO();
  io.subagents.add(`${ACCOUNT}/projects/-home-test-repo/s-1/subagents`);
  io.texts[SUB] = `${write("update", `${REPO}/sub.md`)}\n`;
  io.mtimes[SUB] = 1_700_000_500;
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  const mainEnd = String(io.grepOut.length);
  assert.deepEqual(io.grepArgs[0].slice(1), [TRANSCRIPT, "0", SUB, "0"]);
  io.size = 200;
  io.grepOut += `${write("update", `${REPO}/plan.md`)}\n${write("create", `${REPO}/report.html`)}\n`;
  io.mtimes[TRANSCRIPT] = 1_700_000_900;
  const second = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.deepEqual(io.grepArgs[1].slice(1), [TRANSCRIPT, mainEnd, SUB, String(io.texts[SUB].length)]);
  const files = second.sessions[`${ACCOUNT}|s-1`].files;
  assert.deepEqual(files.map((file) => file.path), [`${REPO}/plan.md`, `${REPO}/sub.md`, `${REPO}/report.html`]);
  assert.equal(files[0].created, true);
  assert.equal(files[0].writtenAt, 1_700_000_900_000);
  assert.equal(files[1].writtenAt, 1_700_000_500_000);
});

test("a file that shrank rebuilds the session's files from offset 0", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  io.size = 50;
  // The transcript was rewritten and is now shorter than the offset the reader kept.
  io.grepOut = `${write("create", "/h/n.md")}\n`;
  const second = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.deepEqual(second.sessions[`${ACCOUNT}|s-1`].files.map((file) => file.path), ["/h/n.md"]);
  assert.deepEqual(io.grepArgs.at(-1).slice(1), [TRANSCRIPT, "0"]);
});

test("offsets of a read that is not committed are not used, and a session off the board starts from 0", async () => {
  const io = fakeIO();
  const reader = createReader(io);
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  await reader.read(first, OPTIONS);
  assert.deepEqual(io.grepArgs[1].slice(1), [TRANSCRIPT, "0"]);
  reader.commit();
  io.size = 300;
  await reader.read(normalizeBoard(null), OPTIONS);
  assert.deepEqual(io.grepArgs[2].slice(1), [TRANSCRIPT, "0"]);
});

test("a Refresh that reads from 0 keeps the write times of the lines, so the last writer stays the owner", async () => {
  const io = twoAgents();
  const shared = `${REPO}/shared.md`;
  io.files[shared] = "ok\t1700000060\t5 5";
  const line = (iso, type) => `{"timestamp":"${iso}",${write(type, shared)},"content":"x"}`;
  const S1 = TRANSCRIPT;
  const S2 = `${ACCOUNT}/projects/-home-test-repo/s-2.jsonl`;
  io.grepOut = `${line("2026-01-01T10:00:00.000Z", "create")}\n`;
  io.texts[S2] = `${line("2026-01-01T12:00:00.000Z", "update")}\n`;
  // The first agent keeps working, so its transcript is the newest.
  io.mtimes[S1] = Math.floor(Date.parse("2026-01-01T15:00:00.000Z") / 1000);
  io.mtimes[S2] = Math.floor(Date.parse("2026-01-01T13:00:00.000Z") / 1000);
  const reader = createReader(io);
  const owner = (board) => artifactSections(board, {}, { mode: "documents", scope: "all", space: null, home: HOME }).toReview.find((row) => row.path === shared)?.session;
  const first = await reader.read(normalizeBoard(null), OPTIONS);
  reader.commit();
  assert.equal(first.sessions[`${ACCOUNT}|s-1`].files[0].writtenAt, Date.parse("2026-01-01T10:00:00.000Z"));
  assert.equal(owner(first), `${ACCOUNT}|s-2`);
  reader.clear();
  const again = await reader.read(first, { ...OPTIONS, now: OPTIONS.now + 5000 });
  assert.deepEqual(io.grepArgs.at(-1).filter((arg) => /^\d+$/.test(arg)), ["0"]);
  assert.equal(again.sessions[`${ACCOUNT}|s-1`].files[0].writtenAt, Date.parse("2026-01-01T10:00:00.000Z"));
  assert.equal(owner(again), `${ACCOUNT}|s-2`);
});
