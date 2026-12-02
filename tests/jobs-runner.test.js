import { test } from "node:test";
import assert from "node:assert/strict";
import { createRunner } from "../mods/argus-jobs/runner.js";
import { newJob } from "../mods/argus-jobs/job.js";

const NOW = 2_000_000;
const HOME = "/home/test";
const REPO = "/home/test/example-repo";
const template = {
  name: "Plan, build, review",
  steps: [
    { id: "plan", instruction: "Write a plan.", agent: "claude", account: null, after: [], wait: true, worktree: false },
    { id: "api", instruction: "Build the API part.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: true },
  ],
};
const choices = [{ id: "claude:/home/test/.claude", label: "Claude Code", argv: ["claude"], model: true, icon: null, tint: false, folder: "/home/test/.claude" }];

const makeJob = () => {
  let n = 0;
  const job = newJob({ id: "j1", template, text: "Example job", folder: REPO, base: "abc123", now: NOW, ids: (prefix) => `${prefix}${String((n += 1)).padStart(32, "0")}` });
  return job;
};
const afterPlan = (job) => ({ ...job, steps: { ...job.steps, plan: { ...job.steps.plan, state: "done", folder: REPO, terminal: "t1", startedAt: NOW } } });

// Fake Herdr functions that record every call. `replies` maps "git <arg> <arg>", "git <arg>" or "hc" to a reply.
// No step branch exists unless a test gives a reply for "git rev-parse --verify".
const fakes = ({ files = {}, replies: given = {}, live = [] } = {}) => {
  const replies = { "git rev-parse --verify": { code: 1, stdout: "", stderr: "" }, ...given };
  const calls = { exec: [], hc: [], run: [], writes: [], beats: 0 };
  const store = { ...files };
  const ok = { code: 0, stdout: "", stderr: "" };
  const io = {
    exec: async (command, args, options) => {
      calls.exec.push([command, ...args, options?.cwd ?? null]);
      return replies[`${command} ${args.slice(0, 2).join(" ")}`] ?? replies[`${command} ${args[0]}`] ?? ok;
    },
    hc: async (args) => {
      calls.hc.push(args);
      return replies.hc ?? { code: 0, stdout: '{"address":"t9"}', stderr: "" };
    },
    readTextFile: async (path) => store[path] ?? null,
    writeTextFile: async (path, text, expected) => {
      assert.equal(expected, store[path] ?? null);
      store[path] = text;
      calls.writes.push(path);
      return null;
    },
    run: (name, args) => {
      calls.run.push([name, args]);
      return null;
    },
    terminals: () => live,
    home: HOME,
    appHome: "/home/test/.config/herdr-app",
    now: () => NOW + 10,
    beat: () => {
      calls.beats += 1;
    },
  };
  return { io, calls, store };
};

const git = (calls) => calls.exec.filter((call) => call[0] === "git").map((call) => call.slice(1));

test("startStep for a worktree step makes the worktree, the exclude line and the inputs, then runs hc run", async () => {
  const { io, calls, store } = fakes({
    files: { [`${REPO}/.argus-job/j1/plan.md`]: "The plan.\nDONE::j1/plan\n", "/home/test/.config/herdr-app/settings.json": '{"worktrees":{"directory":"~/wt"}}' },
    replies: { "git rev-parse": { code: 0, stdout: "/home/test/example-repo/.git\n", stderr: "" } },
  });
  const job = afterPlan(makeJob());
  const next = await createRunner(io).startStep(job, "api", choices);
  const folder = "/home/test/wt/example-repo/argus-job-example-job-j1-api";
  assert.deepEqual(git(calls), [
    ["worktree", "list", "--porcelain", REPO],
    ["remote", "get-url", "origin", REPO],
    ["rev-parse", "--verify", "--quiet", "refs/heads/argus-job/example-job-j1/api", REPO],
    ["worktree", "add", "-b", "argus-job/example-job-j1/api", folder, "abc123", REPO],
    ["rev-parse", "--git-common-dir", folder],
  ]);
  assert.ok(calls.beats >= 3);
  assert.ok(calls.exec.some((call) => JSON.stringify(call) === JSON.stringify(["rm", "-f", "--", `${folder}/.argus-job/j1/api.md`, null])));
  assert.equal(store["/home/test/example-repo/.git/info/exclude"], ".argus-job/\n");
  assert.equal(store[`${folder}/.argus-job/j1/inputs/plan.md`], "The plan.\nDONE::j1/plan\n");
  assert.equal(calls.hc.length, 1);
  const args = calls.hc[0];
  assert.deepEqual(args.slice(0, 18), ["run", "--bg", "--json", "--keep", "--no-parent", "--no-notify", "--label", `herdr.space=${job.space}`, "--label", `herdr.tab=${job.steps.api.tab}`, "--label", "argus.job=j1", "--label", "argus.step=api", "--label", "argus.try=0", "--cwd", folder]);
  assert.equal(args[18], "--");
  assert.equal(args[19], "claude");
  assert.ok(args[20].includes("- .argus-job/j1/inputs/plan.md"));
  assert.ok(args[20].includes("Work on branch argus-job/example-job-j1/api."));
  assert.deepEqual(next.steps.api, { ...job.steps.api, state: "running", terminal: "t9", folder, branch: "argus-job/example-job-j1/api", startedAt: NOW + 10 });
  // The engine names the tab once Herdr shows it.
  assert.deepEqual(calls.run, []);
});

test("startStep of the first step runs in the job folder", async () => {
  const { io, calls } = fakes({ replies: { "git rev-parse": { code: 0, stdout: ".git\n", stderr: "" } } });
  const job = makeJob();
  const next = await createRunner(io).startStep(job, "plan", choices);
  assert.deepEqual(git(calls), [["rev-parse", "--git-common-dir", REPO]]);
  assert.equal(next.steps.plan.state, "running");
  assert.equal(next.steps.plan.folder, REPO);
  assert.equal(next.steps.plan.branch, null);
  assert.ok(!calls.hc[0].at(-1).includes("Read these files first"));
  assert.deepEqual(calls.run, []);
});

test("startStep adopts a labeled terminal and runs no hc run", async () => {
  const live = [{ address: "t5", state: "live", labels: { "argus.job": "j1", "argus.step": "plan", "argus.try": "0" }, program: { shell: false } }];
  const { io, calls } = fakes({ live });
  const job = makeJob();
  const next = await createRunner(io).startStep(job, "plan", choices);
  assert.equal(calls.hc.length, 0);
  assert.deepEqual(calls.exec, []);
  assert.equal(next.steps.plan.state, "running");
  assert.equal(next.steps.plan.terminal, "t5");
  assert.equal(next.steps.plan.folder, REPO);
});

test("startStep fails with the git message when the worktree cannot be made, and runs no hc run", async () => {
  const { io, calls } = fakes({ replies: { "git worktree add": { code: 128, stdout: "", stderr: "fatal: a branch named 'argus-job/example-job-j1/api' already exists" } } });
  const next = await createRunner(io).startStep(afterPlan(makeJob()), "api", choices);
  assert.equal(calls.hc.length, 0);
  assert.equal(next.steps.api.state, "failed");
  assert.equal(next.steps.api.note, "git: fatal: a branch named 'argus-job/example-job-j1/api' already exists");
});

test("startStep reuses the worktree of a retried step", async () => {
  const { io, calls } = fakes();
  const job = afterPlan(makeJob());
  const retried = { ...job, steps: { ...job.steps, api: { ...job.steps.api, folder: "/home/test/wt/x", branch: "argus-job/x/api" } } };
  const next = await createRunner(io).startStep(retried, "api", choices);
  assert.ok(!git(calls).some((call) => call[0] === "worktree"));
  assert.equal(next.steps.api.folder, "/home/test/wt/x");
  assert.equal(next.steps.api.state, "running");
});

test("startStep fails when no agent matches, or when hc run fails", async () => {
  const none = fakes();
  const job = makeJob();
  const missing = await createRunner(none.io).startStep(job, "plan", []);
  assert.equal(missing.steps.plan.state, "failed");
  assert.equal(missing.steps.plan.note, "No installed agent claude");
  assert.equal(none.calls.hc.length, 0);
  const refused = fakes({ replies: { hc: { code: 1, stdout: '{ "error": "no such program" }', stderr: "" } } });
  const failed = await createRunner(refused.io).startStep(job, "plan", choices);
  assert.equal(failed.steps.plan.state, "failed");
  assert.equal(failed.steps.plan.note, "no such program");
});

test("startStep keeps an exclude file that has the line", async () => {
  const { io, store, calls } = fakes({ files: { [`${REPO}/.git/info/exclude`]: "*.log\n.argus-job/\n" }, replies: { "git rev-parse": { code: 0, stdout: ".git\n", stderr: "" } } });
  await createRunner(io).startStep(makeJob(), "plan", choices);
  assert.equal(store[`${REPO}/.git/info/exclude`], "*.log\n.argus-job/\n");
  assert.ok(!calls.writes.includes(`${REPO}/.git/info/exclude`));
});

test("readResult reads the result file in the step folder", async () => {
  const { io } = fakes({ files: { "/home/test/wt/x/.argus-job/j1/api.md": "Result" } });
  const job = makeJob();
  const ran = { ...job, steps: { ...job.steps, api: { ...job.steps.api, folder: "/home/test/wt/x" } } };
  assert.equal(await createRunner(io).readResult(ran, "api"), "Result");
  assert.equal(await createRunner(io).readResult(job, "plan"), null);
});

test("killStep ends the step's terminal", () => {
  const { io, calls } = fakes();
  const job = afterPlan(makeJob());
  createRunner(io).killStep(job, "plan");
  createRunner(io).killStep(job, "api");
  assert.deepEqual(calls.run, [["terminal.kill", { terminal: "t1" }]]);
});

test("cleanUp keeps a dirty worktree with the note, never forces, and removes only the job's own folders", async () => {
  const dirty = { code: 128, stdout: "", stderr: "fatal: '/home/test/wt/x' contains modified or untracked files, use --force to delete it" };
  const { io, calls } = fakes({ replies: { "git worktree remove": dirty } });
  const job = afterPlan(makeJob());
  const ran = { ...job, steps: { ...job.steps, api: { ...job.steps.api, state: "done", folder: "/home/test/wt/x", branch: "argus-job/x/api" } } };
  const result = await createRunner(io).cleanUp(ran);
  assert.deepEqual(result, { removed: [], kept: [{ folder: "/home/test/wt/x", note: "Has uncommitted changes, kept" }] });
  assert.ok(calls.exec.every((call) => !call.includes("--force")));
  const removes = calls.exec.filter((call) => call[0] === "rm");
  assert.deepEqual(removes, [["rm", "-rf", "--", `${REPO}/.argus-job/j1`, null]]);
});

test("cleanUp removes a clean worktree and its job folder", async () => {
  const { io, calls } = fakes();
  const job = afterPlan(makeJob());
  const ran = { ...job, steps: { ...job.steps, api: { ...job.steps.api, state: "done", folder: "/home/test/wt/x", branch: "argus-job/x/api" } } };
  const result = await createRunner(io).cleanUp(ran);
  assert.deepEqual(result, { removed: ["/home/test/wt/x"], kept: [] });
  assert.deepEqual(git(calls), [["worktree", "remove", "/home/test/wt/x", REPO]]);
  const removes = calls.exec.filter((call) => call[0] === "rm").map((call) => call[3]);
  assert.deepEqual(removes, [`${REPO}/.argus-job/j1`, "/home/test/wt/x/.argus-job/j1"]);
  assert.ok(removes.every((path) => path.endsWith("/.argus-job/j1")));
});

test("cleanUp refuses a job id that is not a plain name", async () => {
  const { io, calls } = fakes();
  const job = { ...makeJob(), id: "../j1" };
  await assert.rejects(createRunner(io).cleanUp(job), /not a plain job id/);
  assert.deepEqual(calls.exec, []);
});

const WT = "/home/test/.herdr/worktrees/example-repo/argus-job-example-job-j1-api";

test("startStep keeps the worktree's folder and branch when a later part fails, so Retry and Clean up find it", async () => {
  const { io } = fakes({ replies: { "git rev-parse": { code: 0, stdout: ".git\n", stderr: "" }, hc: { code: 1, stdout: '{ "error": "no such program" }', stderr: "" } } });
  const next = await createRunner(io).startStep(afterPlan(makeJob()), "api", choices);
  assert.equal(next.steps.api.state, "failed");
  assert.equal(next.steps.api.folder, WT);
  assert.equal(next.steps.api.branch, "argus-job/example-job-j1/api");
});

test("startStep reuses a worktree that is there on the step's branch, after a restart lost its folder", async () => {
  const porcelain = `worktree ${REPO}\nHEAD abc\nbranch refs/heads/main\n\nworktree ${WT}\nHEAD def\nbranch refs/heads/argus-job/example-job-j1/api\n`;
  const { io, calls } = fakes({ replies: { "git worktree list": { code: 0, stdout: porcelain, stderr: "" } } });
  const next = await createRunner(io).startStep(afterPlan(makeJob()), "api", choices);
  assert.ok(!git(calls).some((call) => call[1] === "add"));
  assert.equal(next.steps.api.state, "running");
  assert.equal(next.steps.api.folder, WT);
});

test("startStep tells a step the branches of the worktree steps before it", async () => {
  const { io, calls } = fakes();
  const job = afterPlan(makeJob());
  const built = { ...job, steps: { ...job.steps, api: { ...job.steps.api, state: "done", folder: WT, branch: "argus-job/example-job-j1/api" } } };
  const later = { ...built, template: { ...built.template, steps: [...built.template.steps, { id: "review", instruction: "Review.", agent: "claude", account: null, after: ["api"], wait: false, worktree: false }] }, steps: { ...built.steps, review: { ...built.steps.plan, state: "pending", terminal: null, folder: null, tab: "tb9" } } };
  await createRunner(io).startStep(later, "review", choices);
  assert.ok(calls.hc[0].at(-1).includes("- api: argus-job/example-job-j1/api"));
});

test("cleanUp refuses a job folder that is not absolute", async () => {
  const { io, calls } = fakes();
  await assert.rejects(createRunner(io).cleanUp({ ...makeJob(), folder: "relative/repo" }), /not an absolute folder/);
  assert.deepEqual(calls.exec, []);
});

test("startStep reuses the worktree on the step's branch at the path git lists, which can differ from the configured path", async () => {
  const listed = `/private${WT}`;
  const porcelain = `worktree ${REPO}\nHEAD abc\nbranch refs/heads/main\n\nworktree ${listed}\nHEAD def\nbranch refs/heads/argus-job/example-job-j1/api\n`;
  const { io, calls } = fakes({ replies: { "git worktree list": { code: 0, stdout: porcelain, stderr: "" } } });
  const next = await createRunner(io).startStep(afterPlan(makeJob()), "api", choices);
  assert.ok(!git(calls).some((call) => call[1] === "add"));
  assert.equal(next.steps.api.state, "running");
  assert.equal(next.steps.api.folder, listed);
});

test("startStep adds the worktree on the step's branch when a failed start left the branch with no worktree", async () => {
  const { io, calls } = fakes({ replies: { "git rev-parse --verify": { code: 0, stdout: "def456\n", stderr: "" } } });
  const next = await createRunner(io).startStep({ ...afterPlan(makeJob()), base: null }, "api", choices);
  const adds = git(calls).filter((call) => call[0] === "worktree" && call[1] === "add");
  assert.deepEqual(adds, [["worktree", "add", WT, "argus-job/example-job-j1/api", REPO]]);
  assert.equal(next.steps.api.state, "running");
  assert.equal(next.steps.api.folder, WT);
});

test("startStep after a restart adopts the exited agent of the attempt, so its result stays and no second agent runs", async () => {
  const shell = [{ address: "t5", state: "live", labels: { "argus.job": "j1", "argus.step": "plan", "argus.try": "0" }, program: { shell: true } }];
  const { io, calls, store } = fakes({ live: shell, files: { [`${REPO}/.argus-job/j1/plan.md`]: "The plan.\nDONE::j1/plan\n" } });
  const job = makeJob();
  const starting = { ...job, steps: { ...job.steps, plan: { ...job.steps.plan, state: "starting" } } };
  const next = await createRunner(io).startStep(starting, "plan", choices);
  assert.equal(calls.hc.length, 0);
  assert.ok(!calls.exec.some((call) => call[0] === "rm"));
  assert.equal(store[`${REPO}/.argus-job/j1/plan.md`], "The plan.\nDONE::j1/plan\n");
  assert.equal(next.steps.plan.state, "running");
  assert.equal(next.steps.plan.terminal, "t5");
});

test("killStep of a starting step ends the labeled terminal of its attempt", () => {
  const labels = (attempt) => ({ "argus.job": "j1", "argus.step": "api", "argus.try": String(attempt) });
  const live = [
    { address: "t7", state: "live", labels: labels(0), program: { shell: false } },
    { address: "t8", state: "live", labels: labels(1), program: { shell: false } },
  ];
  const { io, calls } = fakes({ live });
  const job = afterPlan(makeJob());
  const starting = { ...job, steps: { ...job.steps, api: { ...job.steps.api, state: "starting", attempt: 1 } } };
  assert.equal(createRunner(io).killStep(starting, "api"), "t8");
  const pending = { ...job, steps: { ...job.steps, api: { ...job.steps.api, attempt: 1 } } };
  assert.equal(createRunner(io).killStep(pending, "api"), null);
  assert.deepEqual(calls.run, [["terminal.kill", { terminal: "t8" }]]);
});

test("startStep fails with the error when the old result cannot be removed, and runs no hc run", async () => {
  const refused = { code: 1, stdout: "", stderr: "rm: /home/test/example-repo/.argus-job/j1/plan.md: Permission denied\n" };
  const { io, calls } = fakes({ replies: { "rm -f": refused } });
  const next = await createRunner(io).startStep(makeJob(), "plan", choices);
  assert.equal(calls.hc.length, 0);
  assert.equal(next.steps.plan.state, "failed");
  assert.equal(next.steps.plan.note, "Could not remove the old result (rm: /home/test/example-repo/.argus-job/j1/plan.md: Permission denied)");
});

test("cleanUp keeps a folder whose job files cannot be removed, with the error", async () => {
  const refused = { code: 1, stdout: "", stderr: "rm: /home/test/example-repo/.argus-job/j1: Permission denied\n" };
  const { io } = fakes({ replies: { "rm -rf": refused } });
  const job = afterPlan(makeJob());
  const ran = { ...job, steps: { ...job.steps, api: { ...job.steps.api, state: "done", folder: "/home/test/wt/x", branch: "argus-job/x/api" } } };
  const result = await createRunner(io).cleanUp(ran);
  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.kept, [
    { folder: REPO, note: "Could not remove .argus-job/j1 (rm: /home/test/example-repo/.argus-job/j1: Permission denied)" },
    { folder: "/home/test/wt/x", note: "Could not remove .argus-job/j1 (rm: /home/test/example-repo/.argus-job/j1: Permission denied)" },
  ]);
});

test("startStep names a new worktree's folder after the origin repo", async () => {
  const { io } = fakes({ replies: { "git remote get-url": { code: 0, stdout: "git@github.com:example-org/example-site.git\n", stderr: "" } } });
  const next = await createRunner(io).startStep(afterPlan(makeJob()), "api", choices);
  assert.equal(next.steps.api.folder, "/home/test/.herdr/worktrees/example-org/example-site/argus-job-example-job-j1-api");
});
