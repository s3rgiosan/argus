import { test } from "node:test";
import assert from "node:assert/strict";
import {
  READ_MS,
  FINISH_READ_MS,
  FINISH_WINDOW_MS,
  DIFF_MS,
  normalizeScreens,
  dueReads,
  screenEntry,
  sameParsed,
  pruneScreens,
  shownParsed,
  parseNumstat,
  diffEntry,
  dueDiffs,
  prFor,
  jobFor,
  normalizeDiffs,
  sameDiff,
  placeOf,
  diffFolders,
  answerKey,
  answerPlan,
  sentNotice,
  newestChange,
  screenChanged,
  mergeScreens,
  mergeDiffs,
  readsNeeded,
} from "../mods/argus-agents/details.js";

const NOW = 1_900_000_000_000;
const row = (address, kind, since, extra = {}) => ({ address, pane: "p", kind, since, read: address, claude: true, ...extra });
const sections = (o) => ({ waiting: [], failed: [], finished: [], working: [], ...o });
const entry = (at, kind, parsed = {}) => ({ at, kind, parsed });

test("dueReads reads a waiting agent once, then every 5 s", () => {
  const secs = sections({ waiting: [row("a", "waiting", NOW - 1000)] });
  assert.equal(dueReads(secs, {}, {}, NOW).length, 1);
  const fresh = { a: entry(NOW - 1000, "waiting") };
  assert.equal(dueReads(secs, fresh, {}, NOW).length, 0);
  const old = { a: entry(NOW - READ_MS, "waiting") };
  assert.deepEqual(dueReads(secs, old, {}, NOW), [{ address: "a", kind: "waiting", claude: true }]);
});

test("dueReads skips idle, older and snoozed rows", () => {
  const secs = { ...sections({}), idle: [row("i", "idle", 0)], older: [row("o", "idle", 0)], snoozed: [row("s", "idle", 0)] };
  assert.deepEqual(dueReads(secs, {}, {}, NOW), []);
});

test("dueReads re-reads a finished agent for 10 minutes only", () => {
  const recent = sections({ finished: [row("f", "finished", NOW - 60_000)] });
  assert.equal(dueReads(recent, { f: entry(NOW - FINISH_READ_MS, "finished") }, {}, NOW).length, 1);
  assert.equal(dueReads(recent, { f: entry(NOW - 1000, "finished") }, {}, NOW).length, 0);
  const stale = sections({ finished: [row("f", "finished", NOW - FINISH_WINDOW_MS - 1)] });
  assert.equal(dueReads(stale, { f: entry(NOW - FINISH_READ_MS * 2, "finished") }, {}, NOW).length, 0);
});

test("dueReads retries a finished or failed agent with no screen every 30 s, for 10 minutes", () => {
  for (const kind of ["finished", "failed"]) {
    const recent = sections({ [kind]: [row("f", kind, NOW - 60_000)] });
    // The first read of the state is due.
    assert.equal(dueReads(recent, {}, {}, NOW).length, 1);
    assert.equal(dueReads(recent, {}, { f: NOW - 120_000 }, NOW).length, 1);
    // A read that failed waits 30 s, not 5 s.
    assert.equal(dueReads(recent, {}, { f: NOW - READ_MS }, NOW).length, 0);
    assert.equal(dueReads(recent, {}, { f: NOW - FINISH_READ_MS }, NOW).length, 1);
    // After 10 minutes in the state, a failed read is not tried again.
    const stale = sections({ [kind]: [row("f", kind, NOW - FINISH_WINDOW_MS - 1)] });
    assert.equal(dueReads(stale, {}, {}, NOW).length, 1);
    assert.equal(dueReads(stale, {}, { f: NOW - FINISH_READ_MS * 2 }, NOW).length, 0);
  }
});

test("dueReads reads again when the kind changes or the agent moved on", () => {
  const secs = sections({ working: [row("w", "working", NOW - 1000)] });
  assert.equal(dueReads(secs, { w: entry(NOW - 500, "waiting") }, {}, NOW).length, 1);
  assert.equal(dueReads(secs, { w: entry(NOW - 2000, "working") }, {}, NOW).length, 1);
});

test("dueReads uses readAt for an unchanged screen", () => {
  const secs = sections({ working: [row("w", "working", NOW - 60_000)] });
  const screens = { w: entry(NOW - 20_000, "working") };
  assert.equal(dueReads(secs, screens, {}, NOW).length, 1);
  assert.equal(dueReads(secs, screens, { w: NOW - 1000 }, NOW).length, 0);
});

test("dueReads waits READ_MS after a failed read with no entry", () => {
  const secs = sections({ waiting: [row("r", "waiting", NOW - 60_000)] });
  assert.deepEqual(dueReads(secs, {}, { r: NOW }, NOW), []);
  assert.deepEqual(dueReads(secs, {}, { r: NOW - READ_MS + 1 }, NOW), []);
  assert.equal(dueReads(secs, {}, { r: NOW - READ_MS }, NOW).length, 1);
  assert.equal(dueReads(secs, {}, {}, NOW).length, 1);
});

test("dueReads skips agents that are not Claude Code", () => {
  const secs = sections({ waiting: [row("o", "waiting", NOW - 1000, { claude: false })], working: [row("c", "working", NOW - 1000)] });
  assert.deepEqual(dueReads(secs, {}, {}, NOW), [{ address: "c", kind: "working", claude: true }]);
});

test("screenEntry returns null on a failed read", () => {
  assert.equal(screenEntry(null, "working", true, NOW), null);
  assert.equal(screenEntry({ code: 1, stdout: "{}" }, "working", true, NOW), null);
  assert.equal(screenEntry({ code: 0, stdout: "not json" }, "working", true, NOW), null);
  assert.equal(screenEntry({ code: 0, stdout: '{"text":5}' }, "working", true, NOW), null);
});

test("screenEntry parses the screen text", () => {
  const got = screenEntry({ code: 0, stdout: JSON.stringify({ text: "hello", how: "x", complete: true }) }, "working", false, NOW);
  assert.equal(got.at, NOW);
  assert.equal(got.kind, "working");
  assert.equal(typeof got.parsed, "object");
});

test("normalizeScreens drops malformed entries", () => {
  const got = normalizeScreens({ a: entry(5, "waiting", { question: "Q?" }), b: { at: "x" }, c: null, d: { at: 1, kind: "w", parsed: 3 } });
  assert.deepEqual(Object.keys(got), ["a"]);
  assert.deepEqual(normalizeScreens(null), {});
  assert.deepEqual(normalizeScreens([1]), {});
});

test("sameParsed compares by value", () => {
  assert.equal(sameParsed({ question: "a", options: ["x"] }, { question: "a", options: ["x"] }), true);
  assert.equal(sameParsed({ question: "a" }, { question: "b" }), false);
});

test("pruneScreens drops addresses that are not live", () => {
  const screens = { a: entry(1, "w"), b: entry(1, "w") };
  const got = pruneScreens(screens, new Set(["a"]));
  assert.deepEqual(Object.keys(got.screens), ["a"]);
  assert.equal(got.changed, true);
  assert.equal(pruneScreens(screens, new Set(["a", "b"])).changed, false);
});

test("shownParsed hides text read before the change", () => {
  const parsed = { question: "Q?" };
  const screens = { a: entry(100, "waiting", parsed) };
  assert.deepEqual(shownParsed(row("a", "waiting", 100), screens), parsed);
  assert.deepEqual(shownParsed(row("a", "waiting", 101), screens), {});
  assert.deepEqual(shownParsed(row("a", "working", 50), screens), {});
  assert.deepEqual(shownParsed(row("z", "waiting", 50), screens), {});
});

test("parseNumstat sums lines and counts binary files", () => {
  assert.deepEqual(parseNumstat("3\t1\ta.txt\n-\t-\tb.png\n"), { added: 3, deleted: 1, files: 2 });
  assert.deepEqual(parseNumstat(""), { added: 0, deleted: 0, files: 0 });
});

test("diffEntry marks a failed diff as none", () => {
  assert.deepEqual(diffEntry(null, NOW), { at: NOW, none: true });
  assert.deepEqual(diffEntry({ code: 128, stdout: "" }, NOW), { at: NOW, none: true });
  assert.deepEqual(diffEntry({ code: 0, stdout: "2\t0\ta.txt\n" }, NOW), { at: NOW, added: 2, deleted: 0, files: 1 });
});

test("dueDiffs waits 30 s unless an agent changed", () => {
  const diffs = { "/home/test/x": { at: NOW - 1000, none: true } };
  assert.deepEqual(dueDiffs([{ folder: "/home/test/x", since: NOW - 5000 }], diffs, {}, NOW), []);
  assert.deepEqual(dueDiffs([{ folder: "/home/test/x", since: NOW }], diffs, {}, NOW), ["/home/test/x"]);
  const old = { "/home/test/x": { at: NOW - DIFF_MS, none: true } };
  assert.deepEqual(dueDiffs([{ folder: "/home/test/x", since: 0 }], old, {}, NOW), ["/home/test/x"]);
  assert.deepEqual(dueDiffs([{ folder: "/home/test/x", since: 0 }], old, { "/home/test/x": NOW - 1 }, NOW), []);
  assert.deepEqual(dueDiffs([{ folder: "/home/test/y", since: 0 }], {}, {}, NOW), ["/home/test/y"]);
});

const board = {
  projects: [{ key: "k", provider: "github", host: "github.com", repo: "example-org/example-repo", localPath: "/home/test/example-repo", folders: ["/home/test/example-repo", "/home/test/example-repo-wt"] }],
  prs: [
    { provider: "github", host: "github.com", repo: "example-org/example-repo", number: 7, headRef: "feat/x", state: "closed", checks: { passed: 1, failed: 0, running: 0, total: 1 } },
    { provider: "github", host: "github.com", repo: "example-org/example-repo", number: 8, headRef: "feat/x", state: "open", checks: { passed: 3, failed: 0, running: 0, total: 3 } },
    { provider: "github", host: "github.com", repo: "example-org/other", number: 9, headRef: "feat/x", state: "open", checks: { passed: 0, failed: 0, running: 0, total: 0 } },
  ],
};

test("prFor matches a worktree folder and branch", () => {
  assert.deepEqual(prFor(board, "feat/x", "/home/test/example-repo-wt"), { number: 8, checks: "✓ 3/3" });
  assert.deepEqual(prFor(board, "feat/x", "/home/test/example-repo"), { number: 8, checks: "✓ 3/3" });
  assert.equal(prFor(board, "feat/none", "/home/test/example-repo"), null);
  assert.equal(prFor(board, "feat/x", "/home/test/elsewhere"), null);
  assert.equal(prFor(board, null, "/home/test/example-repo"), null);
  assert.equal(prFor(board, "feat/x", null), null);
});

test("prFor returns null for a malformed board", () => {
  for (const bad of [null, undefined, 3, "x", {}, { prs: 1, projects: 2 }, { prs: [null], projects: [null] }, { prs: [{ state: "open" }], projects: [{ localPath: "/a", folders: "x" }] }]) {
    assert.equal(prFor(bad, "feat/x", "/a"), null);
  }
});

test("normalizeDiffs keeps the entries that have a time", () => {
  const good = { at: 1, added: 2, deleted: 0, files: 1 };
  assert.deepEqual(normalizeDiffs({ "/home/test/a": good, "/home/test/b": { at: "x" }, "/home/test/c": null }), { "/home/test/a": good });
  assert.deepEqual(normalizeDiffs(null), {});
  assert.deepEqual(normalizeDiffs([good]), {});
});

test("sameDiff compares numbers and none", () => {
  const numbers = { at: 1, added: 2, deleted: 1, files: 1 };
  assert.equal(sameDiff(numbers, { ...numbers, at: 2 }), true);
  assert.equal(sameDiff(numbers, { ...numbers, deleted: 3 }), false);
  assert.equal(sameDiff(numbers, { ...numbers, files: 2 }), false);
  assert.equal(sameDiff({ at: 1, none: true }, { at: 2, none: true }), true);
  assert.equal(sameDiff({ at: 1, none: true }, numbers), false);
  assert.equal(sameDiff(numbers, { at: 1, none: true }), false);
});

const agentList = [
  { address: "a1", space: "s-local" },
  { address: "a2", space: "s-remote" },
];
const spaceList = [
  { id: "s-local", machine: null },
  { id: "s-remote", machine: "example-host" },
];
const paneList = [
  { pane: "p1", cwd: "/home/test/example-repo", branch: "feat/x" },
  { pane: "p2", cwd: "/home/test/other", branch: "main" },
  { pane: "p3", cwd: "", branch: "" },
];

test("placeOf gives branch and folder of the row's pane", () => {
  const place = placeOf(agentList, spaceList, paneList);
  assert.deepEqual(place({ address: "a1", pane: "p1" }), { branch: "feat/x", folder: "/home/test/example-repo", local: true });
  assert.deepEqual(place({ address: "a2", pane: "p2" }), { branch: "main", folder: "/home/test/other", local: false });
  assert.deepEqual(place({ address: "a1", pane: "p3" }), { branch: null, folder: null, local: true });
  assert.deepEqual(place({ address: "k9", pane: null }), { branch: null, folder: null, local: true });
});

test("diffFolders dedupes and keeps the largest since", () => {
  const place = placeOf([...agentList, { address: "a3", space: "s-local" }], spaceList, [...paneList, { pane: "p4", cwd: "/home/test/example-repo", branch: "feat/x" }]);
  const secs = sections({
    waiting: [row("a1", "waiting", 100, { pane: "p1" })],
    finished: [row("a3", "finished", 300, { pane: "p4" })],
    working: [row("a1", "working", 900, { pane: "p1" })],
  });
  assert.deepEqual(diffFolders(secs, place), [{ folder: "/home/test/example-repo", since: 300 }]);
});

test("diffFolders skips rows on another machine", () => {
  const place = placeOf(agentList, spaceList, paneList);
  const secs = sections({ failed: [row("a2", "failed", 100, { pane: "p2" })], finished: [row("a1", "finished", 50, { pane: "p3" })] });
  assert.deepEqual(diffFolders(secs, place), []);
});

test("dueReads waits READ_MS after a failed read of a stale entry", () => {
  const secs = sections({ waiting: [row("s", "waiting", NOW - 60_000)] });
  const stale = { s: entry(NOW - 120_000, "working") };
  assert.equal(dueReads(secs, stale, {}, NOW).length, 1);
  assert.deepEqual(dueReads(secs, stale, { s: NOW - 1000 }, NOW), []);
  assert.equal(dueReads(secs, stale, { s: NOW - READ_MS }, NOW).length, 1);
  // A try from before the state changed does not hold back the read of the new state.
  assert.equal(dueReads(secs, stale, { s: NOW - 61_000 }, NOW).length, 1);
});

const prompt = { question: "Do you want to create notes.txt?", options: ["Yes", "No"], numbered: true, tool: "Write(notes.txt)", block: "b1" };

test("answerKey gives the option's number when the screen still shows the same prompt", () => {
  assert.equal(answerKey(prompt, { ...prompt }, 0), "1");
  assert.equal(answerKey(prompt, prompt, 1), "2");
});

test("answerKey gives nothing when the prompt changed or is gone", () => {
  assert.equal(answerKey(prompt, { ...prompt, question: "Do you want to edit notes.txt?" }, 0), null);
  assert.equal(answerKey(prompt, { ...prompt, options: ["Yes", "Maybe", "No"] }, 0), null);
  assert.equal(answerKey(prompt, {}, 0), null);
  assert.equal(answerKey(prompt, { ...prompt, block: "b2" }, 0), null);
  assert.equal(answerKey(prompt, { ...prompt, tool: "Write(other.txt)" }, 0), null);
  const { block, ...noBlock } = prompt;
  assert.equal(answerKey(noBlock, noBlock, 0), null);
  assert.equal(answerKey(prompt, null, 0), null);
});

test("answerKey gives nothing for unnumbered options or an index out of range", () => {
  const plain = { question: "Is this a project you trust?", options: ["No, exit", "Yes, I trust this folder"] };
  assert.equal(answerKey(plain, plain, 0), null);
  assert.equal(answerKey(prompt, prompt, 2), null);
  assert.equal(answerKey(prompt, prompt, -1), null);
});

test("dueReads reads a failed screen only when its state changes", () => {
  const secs = sections({ failed: [row("x", "failed", NOW - 60_000)] });
  assert.deepEqual(dueReads(secs, { x: entry(NOW - 30_000, "failed") }, { x: NOW - 30_000 }, NOW), []);
  assert.equal(dueReads(secs, { x: entry(NOW - 90_000, "failed") }, {}, NOW).length, 1);
});

test("jobFor finds the job and step of an agent by its terminal", () => {
  const jobs = {
    j1: { name: "Example job", steps: { plan: { terminal: "t1" }, api: { terminal: "t2" }, ui: { terminal: null } } },
    j2: { name: "Other job", steps: { review: { terminal: "t3" } } },
  };
  assert.deepEqual(jobFor(jobs, "t2"), { job: "Example job", step: "api" });
  assert.deepEqual(jobFor(jobs, "t3"), { job: "Other job", step: "review" });
});

test("jobFor gives null for no key, a bad shape, or an address in no job", () => {
  assert.equal(jobFor(undefined, "t1"), null);
  assert.equal(jobFor([], "t1"), null);
  assert.equal(jobFor({ j1: "x", j2: { name: 5, steps: { a: { terminal: "t1" } } }, j3: { name: "Example job", steps: null } }, "t1"), null);
  assert.equal(jobFor({ j1: { name: "Example job", steps: { plan: { terminal: "t1" } } } }, "t9"), null);
});

const screenReply = (text) => ({ code: 0, stdout: JSON.stringify({ text }) });

const permissionText = [
  "⏺ Write(notes.txt)",
  "─".repeat(40),
  " Do you want to create notes.txt?",
  " ❯ 1. Yes",
  "   2. No",
  "",
  " Esc to cancel · Tab to amend",
].join("\n");

test("answerPlan gives the key when a fresh read shows the same prompt", () => {
  const reply = screenReply(permissionText);
  const shown = screenEntry(reply, "waiting", true, NOW).parsed;
  assert.equal(shown.numbered, true);
  assert.deepEqual(answerPlan(shown, reply, 1), { key: "2", notice: null });
});

test("answerPlan posts a notice when the read fails or the prompt changed", () => {
  const unread = answerPlan(prompt, { code: 1, stdout: "" }, 0);
  assert.equal(unread.key, null);
  assert.deepEqual([unread.notice.title, unread.notice.level], ["Could not read the agent", "error"]);
  assert.equal(answerPlan(prompt, null, 0).notice.title, "Could not read the agent");
  assert.equal(answerPlan(prompt, { code: 0, stdout: "not json" }, 0).notice.title, "Could not read the agent");
  const changed = answerPlan(prompt, screenReply("no prompt here"), 0);
  assert.equal(changed.key, null);
  assert.deepEqual([changed.notice.title, changed.notice.level], ["The prompt changed", "warning"]);
});

test("sentNotice posts a notice only when hc keys failed", () => {
  assert.equal(sentNotice({ code: 0, stdout: "" }), null);
  assert.deepEqual([sentNotice({ code: 1 }).title, sentNotice({ code: 1 }).level], ["Could not answer the agent", "error"]);
  assert.equal(sentNotice(null).title, "Could not answer the agent");
});

test("newestChange keeps the newest since of each read address in the read sections", () => {
  const secs = {
    ...sections({ waiting: [row("a", "waiting", 5)], finished: [row("p", "finished", 9, { read: "a" })], failed: [row("b", "failed", 3)] }),
    idle: [row("c", "idle", 7)],
  };
  assert.deepEqual([...newestChange(secs)].sort(), [["a", 9], ["b", 3]]);
});

test("screenChanged writes a stale entry or a new parse only", () => {
  const fresh = entry(NOW, "waiting", { question: "Q?" });
  assert.equal(screenChanged(undefined, fresh, 0), true);
  assert.equal(screenChanged(entry(NOW - 10, "waiting", { question: "Q?" }), fresh, NOW - 20), false);
  assert.equal(screenChanged(entry(NOW - 10, "waiting", { question: "Q?" }), fresh, NOW - 5), true);
  assert.equal(screenChanged(entry(NOW - 10, "working", { question: "Q?" }), fresh, 0), true);
  assert.equal(screenChanged(entry(NOW - 10, "waiting", { question: "R?" }), fresh, 0), true);
});

test("mergeScreens keeps a write of another copy and drops gone addresses", () => {
  const current = { other: entry(1, "waiting"), gone: entry(1, "waiting"), mine: entry(1, "working") };
  const got = mergeScreens(current, { mine: entry(2, "working") }, new Set(["other", "mine"]));
  assert.deepEqual(got.screens, { other: entry(1, "waiting"), mine: entry(2, "working") });
  assert.equal(got.write, true);
  assert.equal(mergeScreens({ other: entry(1, "waiting") }, {}, new Set(["other"])).write, false);
  assert.equal(mergeScreens({ gone: entry(1, "waiting") }, {}, new Set()).write, true);
});

test("mergeScreens keeps a newer screen of another copy over an older read", () => {
  const current = { a: entry(200, "waiting", { question: "New?" }) };
  const got = mergeScreens(current, { a: entry(100, "waiting", { question: "Old?" }) }, new Set(["a"]));
  assert.deepEqual(got.screens, current);
  assert.equal(got.write, false);
  assert.deepEqual(mergeScreens(current, { a: entry(300, "waiting") }, new Set(["a"])).screens, { a: entry(300, "waiting") });
});

test("mergeDiffs keeps a newer diff of another copy over an older read", () => {
  const d = (at, added) => ({ at, added, deleted: 0, files: 1 });
  const current = { "/home/test/a": d(200, 5) };
  const got = mergeDiffs(current, { "/home/test/a": d(100, 1) }, new Set(["/home/test/a"]));
  assert.deepEqual(got.diffs, current);
  assert.equal(got.write, false);
});

test("mergeDiffs keeps a write of another copy and drops folders no card uses", () => {
  const d = (at) => ({ at, added: 1, deleted: 0, files: 1 });
  const current = { "/home/test/a": d(1), "/home/test/b": d(1), "/home/test/old": d(1) };
  const got = mergeDiffs(current, { "/home/test/b": d(2) }, new Set(["/home/test/a", "/home/test/b"]));
  assert.deepEqual(got.diffs, { "/home/test/a": d(1), "/home/test/b": d(2) });
  assert.equal(got.write, true);
  assert.equal(mergeDiffs({ "/home/test/a": d(1) }, {}, new Set(["/home/test/a"])).write, false);
  assert.equal(mergeDiffs({ "/home/test/old": d(1) }, {}, new Set()).write, true);
});

test("readsNeeded runs the loop for due reads or for dead entries only", () => {
  const live = new Set(["a"]);
  const used = new Set(["/home/test/a"]);
  const screens = { a: entry(1, "waiting") };
  const diffs = { "/home/test/a": { at: 1, none: true } };
  assert.equal(readsNeeded([], [], screens, diffs, live, used), false);
  assert.equal(readsNeeded([{ address: "a", kind: "waiting", claude: true }], [], screens, diffs, live, used), true);
  assert.equal(readsNeeded([], ["/home/test/a"], screens, diffs, live, used), true);
  assert.equal(readsNeeded([], [], { ...screens, gone: entry(1, "waiting") }, diffs, live, used), true);
  assert.equal(readsNeeded([], [], screens, { ...diffs, "/home/test/old": { at: 1, none: true } }, live, used), true);
});
