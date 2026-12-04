import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newJob,
  normalizeJobs,
  jobState,
  jobSlug,
  branchFor,
  resultPath,
  inputPath,
  jobFolderPath,
  doneMarker,
  isDoneText,
  stepMessage,
  startable,
  observe,
  settle,
  send,
  pause,
  resume,
  stop,
  retry,
  markDone,
  readFailed,
  isTooBigError,
  agentBlocked,
  BLOCKED_NOTE,
} from "../mods/argus-jobs/job.js";

const NOW = 1_000_000;
const template = {
  name: "Plan, build, review",
  steps: [
    { id: "plan", instruction: "Write a plan.", agent: "claude", account: null, after: [], wait: true, worktree: false },
    { id: "api", instruction: "Build the API part.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: true },
    { id: "ui", instruction: "Build the UI part.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: true },
    { id: "review", instruction: "Review both branches.", agent: "claude", account: null, after: ["api", "ui"], wait: false, worktree: false },
  ],
};

const counter = () => {
  let n = 0;
  return (prefix) => `${prefix}${String((n += 1)).padStart(32, "0")}`;
};
const make = (text = "Example job\nMore detail.") => newJob({ id: "j1", template, text, folder: "/home/test/example-repo", base: "abc123", now: NOW, ids: counter() });
// Sets the given steps to a state, with a terminal for running ones.
const withSteps = (job, states) => {
  const steps = { ...job.steps };
  for (const [id, state] of Object.entries(states)) steps[id] = { ...steps[id], state, terminal: state === "running" ? `t-${id}` : steps[id].terminal };
  return { ...job, steps };
};
const seenOf = (status, turn, present = true) => ({ present, status, turn });

test("newJob makes pending steps with their own tab ids and a space id", () => {
  const job = make();
  assert.equal(job.id, "j1");
  assert.equal(job.name, "Example job");
  assert.equal(job.space, `sp${"1".padStart(32, "0")}`);
  assert.deepEqual(Object.keys(job.steps), ["plan", "api", "ui", "review"]);
  const tabs = Object.values(job.steps).map((run) => run.tab);
  assert.equal(new Set(tabs).size, 4);
  assert.ok(tabs.every((tab) => /^tb\d{32}$/.test(tab)));
  assert.deepEqual(job.steps.plan, { state: "pending", terminal: null, tab: tabs[0], folder: null, branch: null, startedAt: null, endedAt: null, checkedTurn: 0, note: null, attempt: 0, named: false });
  assert.equal(job.named, false);
  assert.equal(job.createdAt, NOW);
  assert.equal(job.paused, false);
  assert.equal(job.stopped, false);
  assert.notEqual(job.template, template);
  assert.deepEqual(job.template, template);
  assert.equal(make("x".repeat(80)).name.length, 60);
});

test("startable gives the steps with no after first, then the ones whose after steps are done", () => {
  const job = make();
  assert.deepEqual(startable(job), ["plan"]);
  assert.deepEqual(startable(withSteps(job, { plan: "done" })), ["api", "ui"]);
  assert.deepEqual(startable(withSteps(job, { plan: "done", api: "done", ui: "running" })), []);
  assert.deepEqual(startable(withSteps(job, { plan: "done", api: "done", ui: "done" })), ["review"]);
  assert.deepEqual(startable(withSteps(job, { plan: "waiting" })), []);
});

test("startable gives nothing for a paused or stopped job", () => {
  assert.deepEqual(startable(pause(make(), NOW)), []);
  assert.deepEqual(startable({ ...make(), stopped: true }), []);
});

test("isDoneText takes only the exact marker as the last non-empty line", () => {
  assert.equal(isDoneText("x\nDONE::j1/plan\n\n", "j1", "plan"), true);
  assert.equal(isDoneText("x\r\nDONE::j1/plan  \r\n", "j1", "plan"), true);
  assert.equal(isDoneText(null, "j1", "plan"), false);
  assert.equal(isDoneText("DONE::j1/plan\nmore", "j1", "plan"), false);
  assert.equal(isDoneText("DONE::j2/plan", "j1", "plan"), false);
  assert.equal(isDoneText("DONE::j1/plan2", "j1", "plan"), false);
  assert.equal(isDoneText("End with DONE::j1/plan", "j1", "plan"), false);
});

test("paths and the marker hold the job id", () => {
  assert.equal(resultPath("/home/test/r", "j1", "plan"), "/home/test/r/.argus-job/j1/plan.md");
  assert.equal(inputPath("/home/test/r", "j1", "plan"), "/home/test/r/.argus-job/j1/inputs/plan.md");
  assert.equal(jobFolderPath("/home/test/r", "j1"), "/home/test/r/.argus-job/j1");
  assert.equal(doneMarker("j1", "plan"), "DONE::j1/plan");
});

test("jobSlug and branchFor name the branch of a worktree step", () => {
  assert.equal(jobSlug({ id: "abcdef1234", name: "Add Example Search!" }), "add-example-search-abcdef");
  assert.equal(jobSlug({ id: "abcdef1234", name: "???" }), "abcdef");
  assert.equal(branchFor({ id: "abcdef1234", name: "Add search" }, "api"), "argus-job/add-search-abcdef/api");
});

test("observe asks for a read once per finished turn", () => {
  const job = withSteps(make(), { plan: "running" });
  const first = observe(job, { plan: seenOf("done", 1) }, NOW);
  assert.deepEqual(first.reads, [{ step: "plan", gone: false }]);
  assert.equal(first.job.steps.plan.checkedTurn, 1);
  assert.deepEqual(observe(first.job, { plan: seenOf("idle", 1) }, NOW).reads, []);
  assert.deepEqual(observe(first.job, { plan: seenOf("idle", 2) }, NOW).reads, [{ step: "plan", gone: false }]);
  assert.deepEqual(observe(job, { plan: seenOf("idle", 0) }, NOW).reads, []);
});

test("observe asks for a read of a step whose terminal is gone", () => {
  const job = withSteps(make(), { plan: "running" });
  assert.deepEqual(observe(job, { plan: seenOf(null, 0, false) }, NOW).reads, [{ step: "plan", gone: true }]);
  // A step with no entry in `seen` is not known yet: the engine waits until the terminal is missing on several ticks.
  assert.deepEqual(observe(job, {}, NOW).reads, []);
});

test("observe leaves working and starting steps alone", () => {
  const job = withSteps(make(), { plan: "running" });
  const seen = observe(job, { plan: seenOf("working", 3) }, NOW);
  assert.deepEqual(seen.reads, []);
  assert.deepEqual(seen.job, job);
  const starting = withSteps(make(), { plan: "starting" });
  assert.deepEqual(observe(starting, {}, NOW), { job: starting, reads: [] });
});

test("observe sets a step whose agent is blocked to needs-you, and back to running after the answer", () => {
  const job = withSteps(make(), { plan: "running" });
  const blocked = observe(job, { plan: seenOf("blocked", 0) }, NOW);
  assert.deepEqual(blocked.reads, []);
  assert.equal(blocked.job.steps.plan.state, "needs-you");
  assert.equal(blocked.job.steps.plan.note, BLOCKED_NOTE);
  assert.equal(blocked.job.steps.plan.endedAt, null);
  assert.equal(agentBlocked(blocked.job.steps.plan), true);
  assert.equal(jobState(blocked.job), "needs-you");
  assert.deepEqual(observe(blocked.job, { plan: seenOf("blocked", 0) }, NOW), { job: blocked.job, reads: [] });
  const answered = observe(blocked.job, { plan: seenOf("working", 0) }, NOW);
  assert.deepEqual(answered.reads, []);
  assert.deepEqual(answered.job.steps.plan, job.steps.plan);
  const finished = observe(answered.job, { plan: seenOf("idle", 1) }, NOW);
  assert.deepEqual(finished.reads, [{ step: "plan", gone: false }]);
  assert.equal(finished.job.steps.plan.state, "running");
});

test("observe reads a blocked step whose agent finished between two ticks", () => {
  const blocked = observe(withSteps(make(), { plan: "running" }), { plan: seenOf("blocked", 0) }, NOW).job;
  const seen = observe(blocked, { plan: seenOf("done", 1) }, NOW);
  assert.deepEqual(seen.reads, [{ step: "plan", gone: false }]);
  assert.equal(seen.job.steps.plan.state, "running");
  assert.equal(seen.job.steps.plan.checkedTurn, 1);
  assert.equal(settle(seen.job, "plan", "no marker", false, NOW).steps.plan.note, "Stopped without a result");
});

test("observe reads a blocked step whose terminal is gone, and settle fails it", () => {
  const job = withSteps(make(), { plan: "running" });
  const blocked = observe({ ...job, steps: { ...job.steps, plan: { ...job.steps.plan, startedAt: NOW - 60_000 } } }, { plan: seenOf("blocked", 0) }, NOW).job;
  const gone = observe(blocked, { plan: seenOf(null, 0, false) }, NOW);
  assert.deepEqual(gone.reads, [{ step: "plan", gone: true }]);
  assert.equal(settle(gone.job, "plan", null, true, NOW).steps.plan.state, "failed");
});

test("observe sets a needs-you step to blocked when its agent asks the person, and the note goes after the answer", () => {
  const job = withSteps(make(), { plan: "running" });
  const stopped = settle(observe(job, { plan: seenOf("done", 1) }, NOW).job, "plan", "no marker", false, NOW);
  const blocked = observe(stopped, { plan: seenOf("blocked", 2) }, NOW).job;
  assert.equal(blocked.steps.plan.note, BLOCKED_NOTE);
  assert.equal(observe(blocked, { plan: seenOf("working", 2) }, NOW).job.steps.plan.state, "running");
});

test("stop marks a blocked step stopped", () => {
  const blocked = observe(withSteps(make(), { plan: "running" }), { plan: seenOf("blocked", 0) }, NOW).job;
  assert.equal(stop(blocked, NOW).steps.plan.state, "stopped");
});

test("observe reads a needs-you step again after its next finished turn, and leaves it when its terminal is gone", () => {
  const job = withSteps(make(), { plan: "running" });
  const stopped = settle(observe(job, { plan: seenOf("done", 1) }, NOW).job, "plan", "no marker", false, NOW);
  assert.equal(stopped.steps.plan.state, "needs-you");
  assert.deepEqual(observe(stopped, { plan: seenOf("done", 2) }, NOW).reads, [{ step: "plan", gone: false }]);
  assert.deepEqual(observe(stopped, { plan: seenOf(null, 0, false) }, NOW).reads, []);
});

test("settle makes a waiting step for wait: true, done otherwise, needs-you without the marker", () => {
  const job = withSteps(make(), { plan: "running", api: "running" });
  const waiting = settle(job, "plan", "Plan.\nDONE::j1/plan", false, NOW + 5);
  assert.equal(waiting.steps.plan.state, "waiting");
  assert.equal(waiting.steps.plan.endedAt, NOW + 5);
  assert.equal(settle(job, "api", "API.\nDONE::j1/api", false, NOW).steps.api.state, "done");
  const none = settle(job, "api", null, false, NOW);
  assert.equal(none.steps.api.state, "needs-you");
  assert.equal(none.steps.api.note, "Stopped without a result");
  const done = settle(none, "api", "API.\nDONE::j1/api", false, NOW);
  assert.equal(done.steps.api.state, "done");
  assert.equal(done.steps.api.note, null);
});

test("settle fails a gone step without its marker, and finishes a gone step with it", () => {
  const job = withSteps(make(), { api: "running" });
  const failed = settle(job, "api", "half a result", true, NOW);
  assert.equal(failed.steps.api.state, "failed");
  assert.equal(failed.steps.api.note, "The agent is gone");
  assert.equal(settle(job, "api", "API.\nDONE::j1/api", true, NOW).steps.api.state, "done");
});

test("a failed step stops only the steps that depend on it", () => {
  const job = withSteps(make(), { plan: "done", api: "failed", ui: "running" });
  const later = withSteps(job, { ui: "done" });
  assert.deepEqual(startable(later), []);
  assert.equal(jobState(later), "needs-you");
});

test("send opens a waiting step, and dependents become startable", () => {
  const job = withSteps(make(), { plan: "waiting" });
  assert.deepEqual(startable(job), []);
  const sent = send(job, "plan", NOW);
  assert.equal(sent.steps.plan.state, "done");
  assert.deepEqual(startable(sent), ["api", "ui"]);
  const pending = make();
  assert.equal(send(pending, "plan", NOW), pending);
});

test("stop marks running steps stopped and the job stopped; retry brings a step back to pending", () => {
  const job = withSteps(make(), { plan: "done", api: "running", ui: "starting" });
  const stopped = stop(job, NOW);
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.steps.api.state, "stopped");
  assert.equal(stopped.steps.ui.state, "stopped");
  assert.equal(stopped.steps.plan.state, "done");
  assert.equal(stopped.steps.review.state, "pending");
  assert.equal(jobState(stopped), "stopped");
  const withTree = { ...stopped, steps: { ...stopped.steps, api: { ...stopped.steps.api, folder: "/home/test/wt/api", branch: "argus-job/x/api", checkedTurn: 4, note: "x" } } };
  const again = retry(withTree, "api", NOW);
  assert.equal(again.stopped, false);
  assert.deepEqual(again.steps.api, { ...withTree.steps.api, state: "pending", terminal: null, startedAt: null, endedAt: null, checkedTurn: 0, note: null, attempt: 1 });
  assert.equal(retry(job, "plan", NOW), job);
});

test("a stopped step of a job that runs again needs the person", () => {
  const job = withSteps(make(), { plan: "done", api: "running", ui: "running" });
  const again = retry(stop(job, NOW), "api", NOW);
  assert.equal(jobState(again), "needs-you");
});

test("markDone works only on needs-you and failed steps", () => {
  const job = withSteps(make(), { plan: "needs-you", api: "failed", ui: "running" });
  const marked = markDone(markDone(job, "plan", NOW), "api", NOW);
  assert.equal(marked.steps.plan.state, "done");
  assert.equal(marked.steps.plan.note, "Marked done");
  assert.equal(marked.steps.api.state, "done");
  assert.equal(markDone(job, "ui", NOW), job);
});

test("pause and resume stop and allow new starts", () => {
  const paused = pause(make(), NOW);
  assert.equal(paused.paused, true);
  assert.equal(jobState(paused), "paused");
  assert.deepEqual(startable(resume(paused, NOW)), ["plan"]);
});

test("jobState", () => {
  const job = make();
  assert.equal(jobState(job), "running");
  assert.equal(jobState(withSteps(job, { plan: "done", api: "done", ui: "done", review: "done" })), "done");
  assert.equal(jobState(withSteps(job, { plan: "waiting" })), "waiting");
  assert.equal(jobState(withSteps(job, { plan: "done", api: "waiting", ui: "needs-you" })), "needs-you");
  assert.equal(jobState(withSteps(job, { plan: "done", api: "failed" })), "needs-you");
  assert.equal(jobState({ ...withSteps(job, { plan: "waiting" }), paused: true }), "waiting");
  assert.equal(jobState({ ...job, paused: true }), "paused");
  assert.equal(jobState({ ...job, stopped: true }), "stopped");
});

test("stepMessage holds the job text, the instruction, the inputs, the branch line for a worktree step, and ends with the result line", () => {
  const job = make();
  const [, api, , review] = template.steps;
  const message = stepMessage(job, api, { inputs: ["plan"], branch: "argus-job/example-job-j1/api", branches: [] });
  assert.ok(message.startsWith("Job: Example job\nMore detail.\n\n"));
  assert.ok(message.includes("Your step (api): Build the API part."));
  assert.ok(message.includes("Read these files first, the results of the steps before yours:\n- .argus-job/j1/inputs/plan.md"));
  assert.ok(message.includes("Work on branch argus-job/example-job-j1/api. Commit your work on this branch before you write your result."));
  assert.ok(message.endsWith("When you finish, write your result to .argus-job/j1/api.md. End the file with the line DONE::j1/api."));
  const plain = stepMessage(job, review, { inputs: [], branch: null, branches: [] });
  assert.ok(!plain.includes("Read these files first"));
  assert.ok(!plain.includes("Work on branch"));
  assert.equal(plain, "Job: Example job\nMore detail.\n\nYour step (review): Review both branches.\n\nWhen you finish, write your result to .argus-job/j1/review.md. End the file with the line DONE::j1/review.");
});

test("normalizeJobs drops bad jobs and bad steps", () => {
  const job = make();
  const extra = { ...job, steps: { ...job.steps, gone: { ...job.steps.plan } } };
  const badState = { ...job, id: "j2", steps: { ...job.steps, plan: { ...job.steps.plan, state: "lost" } } };
  const missingRun = { ...job, id: "j3", steps: { plan: job.steps.plan } };
  const read = normalizeJobs({ j1: extra, j2: badState, j3: missingRun, j4: "x", j5: { ...job, id: "other" } });
  assert.deepEqual(Object.keys(read), ["j1"]);
  assert.deepEqual(Object.keys(read.j1.steps), ["plan", "api", "ui", "review"]);
  assert.deepEqual(read.j1, job);
  assert.deepEqual(normalizeJobs(null), {});
  assert.deepEqual(normalizeJobs([job]), {});
});

test("a job keeps the worktrees that clean up kept, and normalizeJobs reads them", () => {
  const job = make();
  assert.deepEqual(job.kept, []);
  const kept = { ...job, kept: [{ folder: "/home/test/wt/api", note: "Has uncommitted changes, kept" }] };
  assert.deepEqual(normalizeJobs({ j1: kept }).j1.kept, kept.kept);
  const { kept: _drop, ...old } = job;
  assert.deepEqual(normalizeJobs({ j1: old }).j1.kept, []);
  assert.deepEqual(normalizeJobs({ j1: { ...job, kept: [{ folder: 5 }, "x"] } }).j1.kept, []);
});

test("newJob works without structuredClone, which Herdr's script engine lacks", () => {
  const saved = globalThis.structuredClone;
  delete globalThis.structuredClone;
  try {
    const job = make();
    assert.deepEqual(job.template, template);
    assert.notEqual(job.template, template);
  } finally {
    globalThis.structuredClone = saved;
  }
});

test("observe waits a short time before it takes a new step's missing terminal as gone", () => {
  const job = withSteps(make(), { plan: "running" });
  const started = { ...job, steps: { ...job.steps, plan: { ...job.steps.plan, startedAt: NOW - 2_000 } } };
  assert.deepEqual(observe(started, { plan: seenOf(null, 0, false) }, NOW).reads, []);
  const older = { ...job, steps: { ...job.steps, plan: { ...job.steps.plan, startedAt: NOW - 20_000 } } };
  assert.deepEqual(observe(older, { plan: seenOf(null, 0, false) }, NOW).reads, [{ step: "plan", gone: true }]);
});

test("stepMessage names the branches of the earlier worktree steps", () => {
  const job = make();
  const review = template.steps[3];
  const message = stepMessage(job, review, { inputs: ["api", "ui"], branch: null, branches: [{ step: "api", branch: "argus-job/x/api" }, { step: "ui", branch: "argus-job/x/ui" }] });
  assert.ok(message.includes("The work of the steps before yours is on these branches:\n- api: argus-job/x/api\n- ui: argus-job/x/ui"));
  assert.ok(message.endsWith("End the file with the line DONE::j1/review."));
});

test("readFailed sets a running step to needs-you with the reason", () => {
  const job = withSteps(make(), { plan: "running" });
  const failed = readFailed(job, "plan", "Could not read the result (too big)", NOW);
  assert.equal(failed.steps.plan.state, "needs-you");
  assert.equal(failed.steps.plan.note, "Could not read the result (too big)");
  const done = withSteps(make(), { plan: "done" });
  assert.equal(readFailed(done, "plan", "x", NOW), done);
});

test("normalizeJobs fills the newer fields of an older job, and drops a job whose folder is not absolute", () => {
  const job = make();
  const old = { ...job, steps: Object.fromEntries(Object.entries(job.steps).map(([id, run]) => { const { attempt, named, ...rest } = run; return [id, rest]; })) };
  delete old.named;
  assert.deepEqual(normalizeJobs({ j1: old }).j1, job);
  assert.deepEqual(normalizeJobs({ j1: { ...job, folder: "relative/repo" } }), {});
});

test("retry refuses a step of a job that clean up ran on", () => {
  const job = { ...stop(withSteps(make(), { plan: "done", api: "running" }), NOW), kept: [{ folder: "/home/test/wt/api", note: "Has uncommitted changes, kept" }] };
  assert.equal(retry(job, "api", NOW), job);
});

test("normalizeJobs drops a job whose step ids are not short names, repeat, or whose after names no step", () => {
  const job = make();
  const withTemplateSteps = (id, change) => ({ ...job, id, template: { ...job.template, steps: change(job.template.steps) } });
  const pathId = withTemplateSteps("j2", (steps) => [{ ...steps[0], id: "../x" }, ...steps.slice(1)]);
  const badPath = { ...pathId, steps: { ...job.steps, "../x": job.steps.plan } };
  const twice = withTemplateSteps("j3", (steps) => [...steps, steps[0]]);
  const missing = withTemplateSteps("j4", (steps) => [...steps.slice(0, 3), { ...steps[3], after: ["api", "nope"] }]);
  const read = normalizeJobs({ j1: job, j2: badPath, j3: twice, j4: missing });
  assert.deepEqual(Object.keys(read), ["j1"]);
});

test("normalizeJobs keeps a saved clean up wait and drops a bad one", () => {
  const job = make();
  const good = normalizeJobs({ j1: { ...job, cleaning: { addresses: ["t1"], until: 5 } } });
  assert.deepEqual(good.j1.cleaning, { addresses: ["t1"], until: 5 });
  assert.equal(normalizeJobs({ j1: { ...job, cleaning: { addresses: [1], until: 5 } } }).j1.cleaning, null);
  assert.equal(normalizeJobs({ j1: { ...job, cleaning: { addresses: ["t1"], until: "x" } } }).j1.cleaning, null);
  const { cleaning: _drop, ...older } = job;
  assert.equal(normalizeJobs({ j1: older }).j1.cleaning, null);
});

test("isTooBigError spots the size error of readTextFile", () => {
  assert.equal(isTooBigError(new Error("`herdr.readTextFile`: Text file exceeds 1 MiB")), true);
  assert.equal(isTooBigError("Text file exceeds 1 MiB"), true);
  assert.equal(isTooBigError(new Error("No such file")), false);
});
