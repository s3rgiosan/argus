import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newId,
  runArgs,
  parseRun,
  adopt,
  argvFor,
  excludeText,
  worktreeAddArgs,
  worktreeRemoveArgs,
  commonDirArgs,
  headArgs,
  removeRefused,
  seenFor,
  pendingNames,
} from "../mods/argus-jobs/launch.js";

const HOME = "/home/test";
const job = { id: "j1", space: "sp0001" };
const step = (agent, account = null) => ({ id: "api", instruction: "Example.", agent, account, after: [], wait: false, worktree: false });
const choices = [
  { id: "claude:/home/test/.claude", label: "Claude Code · Personal", argv: ["claude"], model: true, icon: null, tint: false, folder: "/home/test/.claude" },
  { id: "claude:/home/test/.claude-work", label: "Claude Code · Work", argv: ["env", "CLAUDE_CONFIG_DIR=/home/test/.claude-work", "claude"], model: true, icon: null, tint: false, folder: "/home/test/.claude-work" },
  { id: "codex", label: "Codex", argv: ["codex"], model: false, icon: null, tint: false, folder: null },
];

test("newId gives the prefix and 32 hex characters", () => {
  assert.equal(newId("sp", () => "0123456789abcdef0123456789abcdef"), "sp0123456789abcdef0123456789abcdef");
  assert.match(newId("tb", () => "AB-cd"), /^tb[0-9a-f]{32}$/);
});

test("runArgs gives the hc run command of a step, with the message last", () => {
  assert.deepEqual(runArgs({ job, stepId: "api", tab: "tb0002", folder: "/home/test/example-repo", argv: ["env", "CLAUDE_CONFIG_DIR=/x", "claude"], message: "Example message", attempt: 2 }), [
    "run", "--bg", "--json", "--keep", "--no-parent", "--no-notify",
    "--label", "herdr.space=sp0001",
    "--label", "herdr.tab=tb0002",
    "--label", "argus.job=j1",
    "--label", "argus.step=api",
    "--label", "argus.try=2",
    "--cwd", "/home/test/example-repo",
    "--", "env", "CLAUDE_CONFIG_DIR=/x", "claude", "Example message",
  ]);
});

test("parseRun gives the address, or the error", () => {
  assert.deepEqual(parseRun({ code: 0, stdout: '{"address":"t9","state":"live"}', stderr: "" }), { address: "t9" });
  assert.deepEqual(parseRun({ code: 1, stdout: '{ "error": "no such program" }', stderr: "" }), { error: "no such program" });
  assert.deepEqual(parseRun({ code: 1, stdout: "", stderr: "hc: cannot reach the core\nmore" }), { error: "hc: cannot reach the core" });
  assert.deepEqual(parseRun({ code: 0, stdout: "not json", stderr: "" }), { error: "hc run gave no address" });
  assert.deepEqual(parseRun({ code: 2, stdout: "", stderr: "" }), { error: "hc run exited with 2" });
});

test("adopt finds the terminal of a step's attempt by its labels, the live agent first", () => {
  const labels = (job, step, attempt) => ({ "argus.job": job, "argus.step": step, "argus.try": String(attempt) });
  const terminals = [
    { address: "t1", state: "live", labels: labels("j1", "plan", 0), program: { shell: false } },
    { address: "t2", state: "finished", labels: labels("j1", "api", 0), program: { shell: false } },
    { address: "t3", state: "live", labels: labels("j2", "api", 0), program: { shell: false } },
    { address: "t4", state: "live", labels: labels("j1", "api", 0), program: { shell: false } },
    { address: "t5", state: "live" },
    { address: "t6", state: "live", labels: labels("j1", "ui", 0), program: { shell: true } },
    { address: "t7", state: "live", labels: labels("j1", "review", 1), program: { shell: false } },
  ];
  assert.equal(adopt(terminals, "j1", "api", 0), "t4");
  assert.equal(adopt(terminals, "j1", "plan", 0), "t1");
  assert.equal(adopt(terminals, "j1", "plan", 1), null);
  assert.equal(adopt(terminals, "j1", "ui", 0), "t6");
  assert.equal(adopt(terminals, "j1", "review", 0), null);
  assert.equal(adopt(terminals, "j1", "review", 1), "t7");
  assert.equal(adopt(null, "j1", "api", 0), null);
  // The agent of this attempt exited, so its result can be there already.
  assert.equal(adopt(terminals.filter((entry) => entry.address !== "t4"), "j1", "api", 0), "t2");
});

test("argvFor picks the agent, or the agent of an account", () => {
  assert.deepEqual(argvFor(step("claude"), choices, HOME), ["claude"]);
  assert.deepEqual(argvFor(step("claude", "~/.claude-work"), choices, HOME), ["env", "CLAUDE_CONFIG_DIR=/home/test/.claude-work", "claude"]);
  assert.deepEqual(argvFor(step("codex"), choices, HOME), ["codex"]);
  assert.equal(argvFor(step("pi"), choices, HOME), null);
  assert.equal(argvFor(step("claude", "~/.claude-gone"), choices, HOME), null);
  const plain = [{ ...choices[2], id: "claude", argv: ["claude"] }];
  assert.deepEqual(argvFor(step("claude"), plain, HOME), ["claude"]);
});

test("excludeText adds the .argus-job/ line once and keeps the other lines", () => {
  assert.equal(excludeText(null), ".argus-job/\n");
  assert.equal(excludeText("# comment\n*.log\n"), "# comment\n*.log\n.argus-job/\n");
  assert.equal(excludeText("*.log"), "*.log\n.argus-job/\n");
  assert.equal(excludeText("*.log\n.argus-job/\n"), null);
});

test("git arguments of a worktree step", () => {
  assert.deepEqual(worktreeAddArgs("/home/test/wt/api", "argus-job/x/api", "abc123"), ["worktree", "add", "-b", "argus-job/x/api", "/home/test/wt/api", "abc123"]);
  const remove = worktreeRemoveArgs("/home/test/wt/api");
  assert.deepEqual(remove, ["worktree", "remove", "/home/test/wt/api"]);
  assert.ok(!remove.includes("--force"));
  assert.deepEqual(commonDirArgs(), ["rev-parse", "--git-common-dir"]);
  assert.deepEqual(headArgs(), ["rev-parse", "HEAD"]);
});

test("removeRefused keeps a worktree with changes and names other errors", () => {
  assert.equal(removeRefused({ code: 0, stdout: "", stderr: "" }), null);
  assert.equal(
    removeRefused({ code: 128, stdout: "", stderr: "fatal: '/home/test/wt/api' contains modified or untracked files, use --force to delete it" }),
    "Has uncommitted changes, kept",
  );
  // A worktree that is gone already counts as removed.
  assert.equal(removeRefused({ code: 128, stdout: "", stderr: "fatal: '/home/test/wt/api' is not a working tree" }), null);
  assert.equal(removeRefused({ code: 128, stdout: "", stderr: "fatal: some other problem" }), "git: fatal: some other problem");
});

test("seenFor reads a step's terminal; a shell left by --keep counts as gone", () => {
  const terminals = [
    { address: "t1", state: "live", status: "done", turn: 2, program: { shell: false } },
    { address: "t2", state: "live", status: null, turn: 5, program: { shell: true } },
    { address: "t3", state: "finished", status: null, turn: 1, program: { shell: false } },
    { address: "t4", state: "live", status: null, program: { shell: false } },
  ];
  assert.deepEqual(seenFor(terminals, "t1"), { present: true, status: "done", turn: 2 });
  assert.deepEqual(seenFor(terminals, "t2"), { present: false, status: null, turn: 5 });
  assert.deepEqual(seenFor(terminals, "t3"), { present: false, status: null, turn: 1 });
  assert.deepEqual(seenFor(terminals, "t4"), { present: true, status: null, turn: 0 });
  assert.deepEqual(seenFor(terminals, "t9"), { present: false, status: null, turn: 0 });
});

test("pendingNames names each shown tab after its step and the space after its job, and marks them named", () => {
  const run = (tab, terminal, named = false) => ({ tab, terminal, named });
  const jobs = { j1: { id: "j1", name: "Example job", space: "sp1", named: false, steps: { plan: run("tb1", "t1"), api: run("tb2", "t2"), ui: run("tb3", null) } } };
  const first = pendingNames(jobs, new Set(["tb1", "tb3"]));
  assert.deepEqual(first.commands, [["space.rename", { id: "sp1", name: "Example job" }], ["tab.rename", { id: "tb1", name: "plan" }]]);
  assert.equal(first.jobs.j1.named, true);
  assert.equal(first.jobs.j1.steps.plan.named, true);
  assert.equal(first.jobs.j1.steps.api.named, false);
  const second = pendingNames(first.jobs, new Set(["tb1", "tb2"]));
  assert.deepEqual(second.commands, [["tab.rename", { id: "tb2", name: "api" }]]);
  const none = pendingNames(jobs, new Set());
  assert.deepEqual(none.commands, []);
  assert.equal(none.jobs, jobs);
});
