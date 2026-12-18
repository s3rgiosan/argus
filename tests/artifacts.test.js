import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GREP_SCRIPT,
  READ_MS,
  STAT_MS,
  WRITES_PATTERN,
  agentLabel,
  cleanTitle,
  artifactSections,
  claudeTerminals,
  codeBlock,
  descendantPids,
  feedbackMessage,
  fileKind,
  imageCacheFile,
  isArtifactPath,
  isDocumentPath,
  mergeBoard,
  normalizeBoard,
  normalizeReviews,
  normalizeScope,
  normalizeSelected,
  normalizeSettings,
  parseSession,
  parseSizes,
  parseStats,
  parseWrites,
  positionOf,
  projectDir,
  pruneReviews,
  recordFeedback,
  reviewStatus,
  sendTarget,
  sessionForPid,
  sessionKey,
  transcriptPath,
  mergeGrepResults,
  parseGrepScript,
  subagentsDir,
  withdrawFeedback,
} from "../mods/argus-artifacts/artifacts.js";

const HOME = "/home/test";
const ACCOUNT = `${HOME}/.claude`;

test("claudeTerminals keeps live local Claude Code terminals with a foreground pid", () => {
  const terminals = [
    { address: "t1", state: "live", program: { key: "claude" }, foreground: { pid: 101 } },
    { address: "t2", state: "live", program: { key: "shell" }, foreground: { pid: 102 } },
    { address: "t3", state: "exited", program: { key: "claude" }, foreground: { pid: 103 } },
    { address: "box/t4", state: "live", program: { key: "claude" }, foreground: { pid: 104 } },
    { address: "t5", state: "live", program: { key: "claude" }, foreground: null },
    { address: "t6", state: "live", program: { key: "claude" }, foreground: { pid: 1.5 } },
    null,
  ];
  assert.deepEqual(claudeTerminals(terminals), [{ address: "t1", pid: 101 }]);
  assert.deepEqual(claudeTerminals(null), []);
});

test("parseSession reads the pid, session id and folder of a sessions file", () => {
  const text = JSON.stringify({ pid: 101, sessionId: "s-1", cwd: "/home/test/repo", kind: "interactive", status: "busy" });
  assert.deepEqual(parseSession(text), { pid: 101, sessionId: "s-1", cwd: "/home/test/repo" });
  assert.equal(parseSession("{"), null);
  assert.equal(parseSession(null), null);
  assert.equal(parseSession(JSON.stringify({ pid: 101, sessionId: "", cwd: "/x" })), null);
  assert.equal(parseSession(JSON.stringify({ pid: "101", sessionId: "s", cwd: "/x" })), null);
  assert.equal(parseSession(JSON.stringify({ pid: 101, sessionId: "s", cwd: "relative" })), null);
  // A session id with a slash could leave the projects folder.
  assert.equal(parseSession(JSON.stringify({ pid: 101, sessionId: "../s", cwd: "/x" })), null);
});

test("projectDir names the transcript folder as Claude Code does", () => {
  assert.equal(projectDir("/home/test/dev/repo"), "-home-test-dev-repo");
  assert.equal(projectDir("/home/test/.claude/worktrees/a_b"), "-home-test--claude-worktrees-a-b");
});

test("transcriptPath and sessionKey", () => {
  assert.equal(transcriptPath(ACCOUNT, "/home/test/repo", "s-1"), `${ACCOUNT}/projects/-home-test-repo/s-1.jsonl`);
  assert.equal(sessionKey(ACCOUNT, "s-1"), `${ACCOUNT}|s-1`);
});

test("descendantPids walks the process tree under a pid", () => {
  const ps = "  1     0\n 10     1\n 11    10\n 12    11\n 13    10\n 20     1\nbad line\n";
  assert.deepEqual(descendantPids(ps, 10).sort((a, b) => a - b), [11, 12, 13]);
  assert.deepEqual(descendantPids(ps, 99), []);
  assert.deepEqual(descendantPids("", 10), []);
});

test("sessionForPid takes the pid's own session, else the one of a process under it", () => {
  const sessions = new Map([[12, { pid: 12, sessionId: "s-12", cwd: "/x" }]]);
  assert.equal(sessionForPid(sessions, 12, () => []).sessionId, "s-12");
  assert.equal(sessionForPid(sessions, 10, () => [11, 12]).sessionId, "s-12");
  assert.equal(sessionForPid(sessions, 10, () => [11]), null);
});

const wr = (type, path) => `"toolUseResult":{"type":"${type}","filePath":"${path}"`;

/** Runs GREP_SCRIPT with /bin/sh on real files; `pairs` is [file, offset, ...]. */
function runGrep(...pairs) {
  return execFileSync("/bin/sh", ["-c", GREP_SCRIPT, "sh", WRITES_PATTERN, ...pairs.map(String)], { encoding: "utf8" });
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "argus-grep-"));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("GREP_SCRIPT prints a header and the matches of the complete lines, with the offset after the last newline", () => {
  const { dir, done } = scratch();
  try {
    const file = join(dir, "s-1.jsonl");
    const line1 = `{"a":1,${wr("create", "/home/test/a.md")},"b":2}\n`;
    const line2 = `{"x":"no write here"}\n`;
    writeFileSync(file, line1 + line2);
    const lines = runGrep(file, 0).split("\n");
    const [tag, name, offset, mtime, reset] = lines[0].split("\t");
    assert.deepEqual([tag, name, offset, reset], ["F", file, String(line1.length + line2.length), "0"]);
    assert.match(mtime, /^\d+$/);
    assert.equal(lines[1], `M\t${wr("create", "/home/test/a.md")}`);
    assert.equal(lines[2], "");
    // From the new offset there is nothing more.
    const again = runGrep(file, line1.length + line2.length).split("\n");
    assert.equal(again[0].split("\t")[2], String(line1.length + line2.length));
    assert.equal(again[1], "");
    // From the middle, only the later lines are read.
    assert.equal(runGrep(file, line1.length).includes("M\t"), false);
  } finally {
    done();
  }
});

test("GREP_SCRIPT leaves a last line without a newline for the next read, and reports its match once", () => {
  const { dir, done } = scratch();
  try {
    const file = join(dir, "s-1.jsonl");
    const done1 = `{${wr("create", "/home/test/a.md")}}\n`;
    const partial = `{${wr("update", "/home/test/b.md")}}`;
    writeFileSync(file, done1 + partial);
    const first = runGrep(file, 0).split("\n");
    assert.equal(first[0].split("\t")[2], String(done1.length));
    assert.deepEqual(first.filter((line) => line.startsWith("M\t")), [`M\t${wr("create", "/home/test/a.md")}`]);
    // Still unfinished: nothing new, same offset.
    const waiting = runGrep(file, done1.length).split("\n");
    assert.equal(waiting[0].split("\t")[2], String(done1.length));
    assert.equal(waiting.some((line) => line.startsWith("M\t")), false);
    // The newline arrives.
    appendFileSync(file, "\n");
    const next = runGrep(file, done1.length).split("\n");
    assert.equal(next[0].split("\t")[2], String(done1.length + partial.length + 1));
    assert.deepEqual(next.filter((line) => line.startsWith("M\t")), [`M\t${wr("update", "/home/test/b.md")}`]);
  } finally {
    done();
  }
});

test("GREP_SCRIPT starts from 0 and says reset when the file is shorter than the offset", () => {
  const { dir, done } = scratch();
  try {
    const file = join(dir, "s-1.jsonl");
    const text = `{${wr("create", "/home/test/a.md")}}\n`;
    writeFileSync(file, text);
    const lines = runGrep(file, 99_999).split("\n");
    assert.deepEqual(lines[0].split("\t").slice(2, 3).concat(lines[0].split("\t")[4]), [String(text.length), "1"]);
    assert.equal(lines[1], `M\t${wr("create", "/home/test/a.md")}`);
  } finally {
    done();
  }
});

test("GREP_SCRIPT keeps a path with a space and an escaped quote in one match, and reads several files", () => {
  const { dir, done } = scratch();
  try {
    mkdirSync(join(dir, "sub dir"));
    const one = join(dir, "sub dir", "s 1.jsonl");
    const two = join(dir, "s-2.jsonl");
    writeFileSync(one, `{${wr("create", String.raw`/home/test/my \"quoted\" file.md`)}}\n`);
    writeFileSync(two, `{${wr("update", "/home/test/b.md")}}\n`);
    const results = parseGrepScript(runGrep(one, 0, join(dir, "missing.jsonl"), 0, two, 0));
    assert.deepEqual(results.map((result) => result.file), [one, two]);
    assert.deepEqual(parseWrites(results[0].matches.join("\n")), [{ path: '/home/test/my "quoted" file.md', created: true }]);
    assert.deepEqual(parseWrites(results[1].matches.join("\n")), [{ path: "/home/test/b.md", created: false }]);
  } finally {
    done();
  }
});

test("parseGrepScript reads each file's offset, mtime, reset flag and matches", () => {
  const out = ["F\t/a/s-1.jsonl\t120\t1700000000\t0", "M\tone", "M\ttwo", "F\t/a/b\tc.jsonl\t0\t5\t1", "garbage", ""].join("\n");
  assert.deepEqual(parseGrepScript(out), [
    { file: "/a/s-1.jsonl", offset: 120, mtime: 1_700_000_000, reset: false, matches: ["one", "two"] },
    { file: "/a/b\tc.jsonl", offset: 0, mtime: 5, reset: true, matches: [] },
  ]);
  assert.deepEqual(parseGrepScript(""), []);
});

test("mergeGrepResults adds new writes to the files it has, keeps their order, ORs created and stamps writtenAt", () => {
  const base = [{ path: "/home/test/a.md", created: false, writtenAt: 1000 }, { path: "/home/test/b.md", created: true, writtenAt: 1000 }];
  const results = [
    { file: "/t/s-1.jsonl", offset: 1, mtime: 5, reset: false, matches: [wr("create", "/home/test/a.md"), wr("update", "/home/test/c.md")] },
    { file: "/t/s-1/subagents/x.jsonl", offset: 1, mtime: 9, reset: false, matches: [wr("update", "/home/test/c.md")] },
  ];
  assert.deepEqual(mergeGrepResults(base, results), [
    { path: "/home/test/a.md", created: true, writtenAt: 5000 },
    { path: "/home/test/b.md", created: true, writtenAt: 1000 },
    { path: "/home/test/c.md", created: false, writtenAt: 9000 },
  ]);
  assert.deepEqual(mergeGrepResults([], []), []);
});

test("subagentsDir is the folder beside the transcript", () => {
  assert.equal(subagentsDir(`${ACCOUNT}/projects/-r/s-1.jsonl`), `${ACCOUNT}/projects/-r/s-1/subagents`);
});

test("WRITES_PATTERN matches a Write result, escapes included, and not an Edit or a tool call", () => {
  // The ERE that grep runs reads the same in JavaScript.
  const re = new RegExp(WRITES_PATTERN);
  const line = String.raw`{"type":"user","toolUseResult":{"type":"create","filePath":"/home/test/a \"b\".md","content":"x"}}`;
  const match = re.exec(line)?.[0];
  assert.equal(match, String.raw`"toolUseResult":{"type":"create","filePath":"/home/test/a \"b\".md"`);
  assert.equal(re.test(String.raw`"toolUseResult":{"filePath":"/home/test/a.md","oldString":"x"}`), false);
  assert.equal(re.test(String.raw`"name":"Write","input":{"file_path":"/home/test/a.md"}`), false);
});

test("parseWrites gives each written path once, in first-write order, and remembers a create", () => {
  const out = [
    String.raw`"toolUseResult":{"type":"create","filePath":"/home/test/repo/plan.md"`,
    String.raw`"toolUseResult":{"type":"update","filePath":"/home/test/repo/report.md"`,
    String.raw`"toolUseResult":{"type":"update","filePath":"/home/test/repo/plan.md"`,
    String.raw`"toolUseResult":{"type":"create","filePath":"/home/test/a \"b\".md"`,
    String.raw`"toolUseResult":{"type":"create","filePath":"relative.md"`,
    "garbage",
    "",
  ].join("\n");
  assert.deepEqual(parseWrites(out), [
    { path: "/home/test/repo/plan.md", created: true },
    { path: "/home/test/repo/report.md", created: false },
    { path: '/home/test/a "b".md', created: true },
  ]);
  assert.deepEqual(parseWrites(""), []);
});

test("fileKind sorts files by how the pane shows them", () => {
  assert.equal(fileKind("/x/plan.md"), "markdown");
  assert.equal(fileKind("/x/PLAN.MARKDOWN"), "markdown");
  assert.equal(fileKind("/x/notes.mdx"), "markdown");
  assert.equal(fileKind("/x/page.html"), "html");
  assert.equal(fileKind("/x/page.HTM"), "html");
  assert.equal(fileKind("/x/chart.svg"), "svg");
  assert.equal(fileKind("/x/data.csv"), "text");
  assert.equal(fileKind("/x/Makefile"), "text");
});

test("isDocumentPath is true for the document kinds only", () => {
  assert.equal(isDocumentPath("/home/test/repo/plan.md"), true);
  assert.equal(isDocumentPath("/home/test/repo/chart.SVG"), true);
  assert.equal(isDocumentPath("/home/test/repo/run.sh"), false);
  assert.equal(isDocumentPath("/home/test/repo/Makefile"), false);
});

test("isArtifactPath keeps documents, and every file in all mode, but never Claude Code's own files", () => {
  const docs = (path) => isArtifactPath(path, "documents", HOME);
  const all = (path) => isArtifactPath(path, "all", HOME);
  for (const path of ["/home/test/repo/plan.md", "/tmp/report.html", "/home/test/repo/diagram.svg", "/home/test/repo/out.csv", "/home/test/repo/notes.txt"]) {
    assert.equal(docs(path), true, path);
  }
  assert.equal(docs("/home/test/repo/src/main.js"), false);
  assert.equal(all("/home/test/repo/src/main.js"), true);
  // Memory, settings and transcripts of any account stay out; its plans stay in.
  assert.equal(all("/home/test/.claude/projects/-r/memory/user.md"), false);
  assert.equal(all("/home/test/.claude-work/settings.json"), false);
  assert.equal(docs("/home/test/.claude/plans/quiet-plan.md"), true);
  assert.equal(docs("/home/test/.claude-work/plans/quiet-plan.md"), true);
  // A repo's own .claude folder is not an account folder.
  assert.equal(docs("/home/test/repo/.claude/notes.md"), true);
  assert.equal(docs("relative.md"), false);
});

test("isArtifactPath drops the files of an account folder outside the home, but keeps its plans", () => {
  const accounts = ["/home/test/work/claude-account"];
  const all = (path, list = accounts) => isArtifactPath(path, "all", HOME, list);
  assert.equal(all("/home/test/work/claude-account/projects/-r/memory/user.md"), false);
  assert.equal(all("/home/test/work/claude-account/plans/quiet-plan.md"), true);
  assert.equal(all("/home/test/work/claude-account/projects/-r/memory/user.md", []), true);
  assert.equal(all("/home/test/work/claude-accounts/notes.md"), true);
});

test("parseSizes reads one size per transcript; a bad line gives -1", () => {
  assert.deepEqual(parseSizes("120\n0\nx\n", 3), [120, 0, -1]);
  assert.equal(parseSizes("1\n", 2), null);
});

test("parseStats reads one line per path", () => {
  const out = "ok\t1700000000\t12345 678\nmissing\nok\tbad\t99 1\n";
  assert.deepEqual(parseStats(out, ["/a", "/b", "/c"]), {
    "/a": { exists: true, mtime: 1_700_000_000_000, crc: "12345 678", size: 678 },
    "/b": { exists: false, mtime: 0, crc: "", size: 0 },
    "/c": { exists: true, mtime: 0, crc: "99 1", size: 1 },
  });
  assert.equal(parseStats("ok\t1\t2 3\n", ["/a", "/b"]), null);
});

const agent = { space: "s1", spaceName: "Example space", tabName: "Example tab", title: "Example title" };

function session(over = {}) {
  return { account: ACCOUNT, sessionId: "s-1", cwd: "/home/test/repo", transcript: `${ACCOUNT}/projects/-home-test-repo/s-1.jsonl`, size: 10, terminal: "t1", live: true, agent, lastSeen: 1000, files: [], ...over };
}

test("mergeBoard keeps ended sessions until they are older than keepMs, and only the stats of listed files", () => {
  const prev = normalizeBoard({
    readAt: 1,
    sessions: {
      [`${ACCOUNT}|old`]: session({ sessionId: "old", live: true, lastSeen: 1, files: [{ path: "/home/test/repo/old.md", created: true }] }),
      [`${ACCOUNT}|gone`]: session({ sessionId: "gone", live: false, lastSeen: 1, files: [{ path: "/home/test/repo/gone.md", created: true }] }),
    },
    files: { "/home/test/repo/old.md": { exists: true, mtime: 5, crc: "1 1", size: 1 }, "/home/test/repo/gone.md": { exists: true, mtime: 5, crc: "1 1", size: 1 } },
    notes: [],
  });
  const live = { [`${ACCOUNT}|s-1`]: session({ files: [{ path: "/home/test/repo/plan.md", created: true }] }) };
  const next = mergeBoard(prev, { live, stats: { "/home/test/repo/plan.md": { exists: true, mtime: 9, crc: "2 2", size: 2 } }, notes: ["n"], now: 2000, keepMs: 1500 });
  assert.deepEqual(Object.keys(next.sessions).sort(), [`${ACCOUNT}|old`, `${ACCOUNT}|s-1`]);
  assert.equal(next.sessions[`${ACCOUNT}|old`].live, false);
  // It was live at the last read, so it was last seen now, whatever the stored time says.
  assert.equal(next.sessions[`${ACCOUNT}|old`].lastSeen, 2000);
  assert.equal(next.sessions[`${ACCOUNT}|s-1`].live, true);
  assert.deepEqual(Object.keys(next.files).sort(), ["/home/test/repo/old.md", "/home/test/repo/plan.md"]);
  assert.deepEqual(next.notes, ["n"]);
  assert.equal(next.readAt, 2000);
});

test("normalizeBoard drops bad entries", () => {
  const board = normalizeBoard({ readAt: "x", sessions: { a: { sessionId: 1 }, b: session() }, files: { "/a": { exists: "yes" }, "/b": { exists: true, mtime: 1, crc: "1 1", size: 1 } }, notes: ["ok", 3] });
  assert.equal(board.readAt, 0);
  assert.deepEqual(Object.keys(board.sessions), ["b"]);
  assert.deepEqual(Object.keys(board.files), ["/b"]);
  assert.deepEqual(board.notes, ["ok"]);
  assert.deepEqual(normalizeBoard(null), { readAt: 0, sessions: {}, files: {}, notes: [] });
});

test("reviewStatus: new, changed, feedback sent or reviewed", () => {
  const file = { exists: true, mtime: 1, crc: "1 1", size: 1 };
  assert.equal(reviewStatus(file, undefined), "new");
  assert.equal(reviewStatus(file, { crc: "2 2", at: 1, kind: "reviewed" }), "changed");
  assert.equal(reviewStatus(file, { crc: "1 1", at: 1, kind: "feedback" }), "feedback");
  assert.equal(reviewStatus(file, { crc: "1 1", at: 1, kind: "reviewed" }), "reviewed");
});

test("normalizeReviews and pruneReviews", () => {
  const reviews = normalizeReviews({ "/a": { crc: "1 1", at: 5, kind: "reviewed" }, "/b": { crc: 1 }, "/c": { crc: "1", at: 1, kind: "other" } });
  assert.deepEqual(reviews, { "/a": { crc: "1 1", at: 5, kind: "reviewed" } });
  const old = { "/a": { crc: "1", at: 5, kind: "reviewed" }, "/b": { crc: "1", at: 100, kind: "reviewed" }, "/c": { crc: "1", at: 5, kind: "reviewed" } };
  // An old review of a file the board still lists stays.
  assert.deepEqual(pruneReviews(old, 50, new Set(["/c"])), { "/b": old["/b"], "/c": old["/c"] });
  assert.equal(pruneReviews({ "/b": { crc: "1", at: 100, kind: "reviewed" } }, 50, new Set()), null);
});

function board() {
  return normalizeBoard({
    readAt: 10,
    sessions: {
      [`${ACCOUNT}|s-1`]: session({ files: [{ path: "/home/test/repo/plan.md", created: true }, { path: "/home/test/repo/src/a.js", created: true }, { path: "/home/test/repo/deleted.md", created: true }] }),
      [`${ACCOUNT}|s-2`]: session({ sessionId: "s-2", terminal: "t2", live: false, lastSeen: 500, agent: { ...agent, space: "s2", tabName: "Other tab" }, files: [{ path: "/home/test/other/report.md", created: true }, { path: "/home/test/repo/plan.md", created: false }] }),
    },
    files: {
      "/home/test/repo/plan.md": { exists: true, mtime: 3000, crc: "1 1", size: 1 },
      "/home/test/repo/src/a.js": { exists: true, mtime: 2000, crc: "2 2", size: 1 },
      "/home/test/repo/deleted.md": { exists: false, mtime: 0, crc: "", size: 0 },
      "/home/test/other/report.md": { exists: true, mtime: 4000, crc: "3 3", size: 1 },
    },
    notes: [],
  });
}

test("artifactSections sorts files into To review, Feedback sent and Reviewed, newest first", () => {
  const reviews = { "/home/test/other/report.md": { crc: "3 3", at: 1, kind: "reviewed" } };
  const sections = artifactSections(board(), reviews, { mode: "documents", scope: "all", space: null, home: HOME });
  assert.deepEqual(sections.toReview.map((row) => row.path), ["/home/test/repo/plan.md"]);
  assert.deepEqual(sections.feedback, []);
  assert.deepEqual(sections.reviewed.map((row) => row.path), ["/home/test/other/report.md"]);
  const plan = sections.toReview[0];
  // Two sessions wrote plan.md: the live one owns it.
  assert.equal(plan.session, `${ACCOUNT}|s-1`);
  assert.equal(plan.name, "plan.md");
  assert.equal(plan.folder, "~/repo");
  assert.equal(plan.status, "new");
  assert.equal(plan.live, true);
  assert.equal(plan.terminal, "t1");

  const all = artifactSections(board(), {}, { mode: "all", scope: "all", space: null, home: HOME });
  assert.deepEqual(all.toReview.map((row) => row.path), ["/home/test/other/report.md", "/home/test/repo/plan.md", "/home/test/repo/src/a.js"]);

  const space = artifactSections(board(), {}, { mode: "documents", scope: "space", space: "s2", home: HOME });
  assert.deepEqual(space.toReview.map((row) => row.path), ["/home/test/other/report.md"]);
  assert.equal(space.toReview[0].live, false);
});

test("the live agent that wrote a file last owns it, in either board order", () => {
  const path = "/home/test/repo/shared.md";
  const make = (older, newer) =>
    normalizeBoard({
      readAt: 10,
      sessions: {
        [`${ACCOUNT}|${older}`]: session({ sessionId: older, terminal: "t1", lastSeen: 2000, files: [{ path, created: true, writtenAt: 1000 }] }),
        [`${ACCOUNT}|${newer}`]: session({ sessionId: newer, terminal: "t2", lastSeen: 2000, files: [{ path, created: false, writtenAt: 5000 }] }),
      },
      files: { [path]: { exists: true, mtime: 3000, crc: "1 1", size: 1 } },
      notes: [],
    });
  const opts = { mode: "documents", scope: "all", space: null, home: HOME };
  assert.equal(artifactSections(make("a", "b"), {}, opts).toReview[0].session, `${ACCOUNT}|b`);
  assert.equal(artifactSections(make("b", "a"), {}, opts).toReview[0].session, `${ACCOUNT}|a`);
});

test("a live agent owns a file before an ended one, then writtenAt, then lastSeen, then key order", () => {
  const path = "/home/test/repo/shared.md";
  const build = (a, b) =>
    normalizeBoard({
      sessions: { [`${ACCOUNT}|a`]: session({ sessionId: "a", terminal: "t1", ...a, files: [{ path, created: true, writtenAt: a.at ?? 0 }] }), [`${ACCOUNT}|b`]: session({ sessionId: "b", terminal: "t2", ...b, files: [{ path, created: true, writtenAt: b.at ?? 0 }] }) },
      files: { [path]: { exists: true, mtime: 1, crc: "1 1", size: 1 } },
    });
  const owner = (board) => artifactSections(board, {}, { mode: "documents", scope: "all", space: null, home: HOME }).toReview[0].session;
  assert.equal(owner(build({ live: false, at: 9000 }, { live: true, at: 1 })), `${ACCOUNT}|b`);
  assert.equal(owner(build({ live: true, at: 5, lastSeen: 1 }, { live: true, at: 5, lastSeen: 2 })), `${ACCOUNT}|b`);
  assert.equal(owner(build({ live: true, at: 5, lastSeen: 2 }, { live: true, at: 5, lastSeen: 2 })), `${ACCOUNT}|a`);
});

test("normalizeBoard keeps writtenAt of a file when it is a number, else 0", () => {
  const raw = (writtenAt) => ({ sessions: { k: session({ files: [{ path: "/home/test/a.md", created: true, writtenAt }] }) } });
  assert.equal(normalizeBoard(raw(7000)).sessions.k.files[0].writtenAt, 7000);
  assert.equal(normalizeBoard(raw("x")).sessions.k.files[0].writtenAt, 0);
  assert.equal(normalizeBoard(raw(undefined)).sessions.k.files[0].writtenAt, 0);
});

test("positionOf gives the place in the order with neighbours", () => {
  assert.deepEqual(positionOf(["/a", "/b", "/c"], "/b"), { index: 2, total: 3, prev: "/a", next: "/c" });
  assert.deepEqual(positionOf(["/a"], "/a"), { index: 1, total: 1, prev: null, next: null });
  assert.equal(positionOf(["/a"], "/z"), null);
});

test("sendTarget: the live terminal of the session that wrote the file", () => {
  const b = board();
  assert.deepEqual(sendTarget(b, `${ACCOUNT}|s-1`, new Set(["t1"])), { terminal: "t1", label: "Example title · Example space" });
  assert.equal(sendTarget(b, `${ACCOUNT}|s-1`, new Set()), null);
  assert.equal(sendTarget(b, `${ACCOUNT}|s-2`, new Set(["t2"])), null);
  assert.equal(sendTarget(b, "missing", new Set(["t1"])), null);
});

test("agentLabel names the terminal title, else the tab, and the space", () => {
  assert.equal(agentLabel(agent), "Example title · Example space");
  assert.equal(agentLabel({ ...agent, title: "" }), "Example tab · Example space");
  assert.equal(agentLabel(null), "Ended agent");
});

test("cleanTitle drops Claude Code's status mark", () => {
  assert.equal(cleanTitle("✳ Example title"), "Example title");
  assert.equal(cleanTitle("⠂ Example title"), "Example title");
  assert.equal(cleanTitle("Example title"), "Example title");
  assert.equal(cleanTitle(null), "");
});

test("cleanTitle keeps brackets, parentheses and a leading path", () => {
  assert.equal(cleanTitle("[WIP] fix login"), "[WIP] fix login");
  assert.equal(cleanTitle("(draft) plan"), "(draft) plan");
  assert.equal(cleanTitle("~/repo notes"), "~/repo notes");
  assert.equal(cleanTitle("· * ✻  Example title"), "Example title");
});

test("feedbackMessage names the file and keeps the notes, on a line of its own", () => {
  assert.equal(feedbackMessage("/home/test/repo/plan.md", "  Fix step 2.\nAdd tests.  "), "\nReview of /home/test/repo/plan.md:\n\nFix step 2.\nAdd tests.");
});

test("codeBlock fences text with a fence longer than any inside it", () => {
  assert.equal(codeBlock("a", "csv"), "```csv\na\n```");
  assert.equal(codeBlock("x ```` y", ""), "`````\nx ```` y\n`````");
});

test("imageCacheFile is stable for one path and checksum and changes with either", () => {
  const a = imageCacheFile("/home/test/a.svg", "1 1");
  assert.match(a, /^argus-cache\/artifacts\/[0-9a-f]{8,}\.svg$/);
  assert.equal(imageCacheFile("/home/test/a.svg", "1 1"), a);
  assert.notEqual(imageCacheFile("/home/test/a.svg", "2 2"), a);
  assert.notEqual(imageCacheFile("/home/test/b.svg", "1 1"), a);
});

test("settings, scope and selection normalize", () => {
  assert.deepEqual(normalizeSettings(null), { files: "documents", keepDays: 7 });
  assert.deepEqual(normalizeSettings({ files: "all", keepDays: 30 }), { files: "all", keepDays: 30 });
  assert.deepEqual(normalizeSettings({ files: "x", keepDays: 2 }), { files: "documents", keepDays: 7 });
  assert.equal(normalizeScope("all"), "all");
  assert.equal(normalizeScope("x"), "space");
  assert.equal(normalizeSelected({ path: "/a" }), "/a");
  assert.equal(normalizeSelected({ path: "a" }), null);
  assert.equal(normalizeSelected(null), null);
});

test("read intervals", () => {
  assert.equal(READ_MS, 5000);
  assert.ok(STAT_MS > READ_MS);
});

test("recordFeedback marks a file as sent; withdrawFeedback takes back only that record", () => {
  const reviews = { "/home/test/a.md": { crc: "1 1", at: 5, kind: "reviewed" } };
  const sent = recordFeedback(reviews, "/home/test/b.md", "2 2", 10);
  assert.deepEqual(sent, { ...reviews, "/home/test/b.md": { crc: "2 2", at: 10, kind: "feedback" } });
  assert.deepEqual(reviews, { "/home/test/a.md": { crc: "1 1", at: 5, kind: "reviewed" } });
  assert.deepEqual(withdrawFeedback(sent, "/home/test/b.md", 10), reviews);
  // A later review of the file stays.
  assert.equal(withdrawFeedback(recordFeedback(sent, "/home/test/b.md", "2 2", 20), "/home/test/b.md", 10), null);
  assert.equal(withdrawFeedback(reviews, "/home/test/b.md", 10), null);
});
