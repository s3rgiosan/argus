import { test } from "node:test";
import assert from "node:assert/strict";
import { sections, stepLabel, actionsFor, jobActions, queueAction, readActions, applyAction } from "../mods/argus-jobs/board.js";
import { BLOCKED_NOTE, newJob } from "../mods/argus-jobs/job.js";

const NOW = 5_000_000;
const MIN = 60_000;
const template = {
  name: "Plan, build, review",
  steps: [
    { id: "plan", instruction: "Write a plan.", agent: "claude", account: null, after: [], wait: true, worktree: false },
    { id: "api", instruction: "Build the API part.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: true },
    { id: "ui", instruction: "Build the UI part.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: true },
    { id: "review", instruction: "Review both branches.", agent: "claude", account: null, after: ["api", "ui"], wait: false, worktree: false },
  ],
};
const make = (id, createdAt = NOW) => {
  let n = 0;
  return newJob({ id, template, text: `Example job ${id}`, folder: "/home/test/example-repo", base: "abc123", now: createdAt, ids: (prefix) => `${prefix}${id}${(n += 1)}` });
};
// The terminals that have a pane, so Open can focus them.
const SHOWN = new Set(["t1", "t2", "t3", "t4"]);
const withSteps = (job, states) => {
  const steps = { ...job.steps };
  for (const [id, change] of Object.entries(states)) steps[id] = { ...steps[id], ...(typeof change === "string" ? { state: change } : change) };
  return { ...job, steps };
};

test("sections sorts jobs into Needs you, Running and Done, newest first", () => {
  const running = make("a1", NOW - 3 * MIN);
  const newer = { ...make("a2", NOW - MIN), paused: true };
  const waiting = withSteps(make("b1"), { plan: "waiting" });
  const failed = withSteps(make("b2", NOW - 2 * MIN), { plan: "failed" });
  const done = withSteps(make("c1"), { plan: "done", api: "done", ui: "done", review: "done" });
  const stopped = { ...make("c2", NOW - MIN), stopped: true };
  const result = sections({ a1: running, a2: newer, b1: waiting, b2: failed, c1: done, c2: stopped }, NOW);
  assert.deepEqual(result.needs.map((job) => job.id), ["b1", "b2"]);
  assert.deepEqual(result.running.map((job) => job.id), ["a2", "a1"]);
  assert.deepEqual(result.done.map((job) => job.id), ["c1", "c2"]);
});

test("stepLabel says what each step does now", () => {
  const job = make("j1");
  assert.equal(stepLabel(job.steps.plan, job, "plan", NOW), "pending");
  assert.equal(stepLabel(job.steps.review, job, "review", NOW), "waits for api, ui");
  const partial = withSteps(job, { plan: "done", api: "done" });
  assert.equal(stepLabel(partial.steps.review, partial, "review", NOW), "waits for ui");
  const running = withSteps(job, { plan: { state: "running", startedAt: NOW - 4 * MIN } });
  assert.equal(stepLabel(running.steps.plan, running, "plan", NOW), "working · 4m");
  assert.equal(stepLabel({ ...job.steps.plan, state: "starting" }, job, "plan", NOW), "starting");
  assert.equal(stepLabel({ ...job.steps.plan, state: "waiting" }, job, "plan", NOW), "waits for you");
  assert.equal(stepLabel({ ...job.steps.plan, state: "done" }, job, "plan", NOW), "done");
  assert.equal(stepLabel({ ...job.steps.plan, state: "done", note: "Marked done" }, job, "plan", NOW), "marked done");
  assert.equal(stepLabel({ ...job.steps.plan, state: "needs-you", note: "Stopped without a result" }, job, "plan", NOW), "stopped without a result");
  assert.equal(stepLabel({ ...job.steps.plan, state: "failed", note: "The agent is gone" }, job, "plan", NOW), "failed: The agent is gone");
  assert.equal(stepLabel({ ...job.steps.plan, state: "stopped" }, job, "plan", NOW), "stopped");
});

test("actionsFor shows the actions that fit the step", () => {
  const job = withSteps(make("j1"), {
    plan: { state: "waiting", terminal: "t1" },
    api: { state: "needs-you", terminal: "t2" },
    ui: { state: "failed", terminal: null },
  });
  assert.deepEqual(actionsFor(job, "plan", SHOWN), ["open", "result", "send"]);
  assert.deepEqual(actionsFor(job, "api", SHOWN), ["open", "result", "retry", "markDone"]);
  assert.deepEqual(actionsFor(job, "ui", SHOWN), ["retry", "markDone"]);
  assert.deepEqual(actionsFor(job, "review", SHOWN), []);
  const done = withSteps(job, { plan: { state: "done", terminal: "t1" }, review: { state: "running", terminal: "t4" } });
  assert.deepEqual(actionsFor(done, "plan", SHOWN), ["open", "result"]);
  assert.deepEqual(actionsFor(done, "review", SHOWN), ["open"]);
  assert.deepEqual(actionsFor(withSteps(job, { review: "stopped" }), "review", SHOWN), ["retry"]);
});

test("a step whose agent is blocked shows in Needs you with Open, Retry step and Mark done", () => {
  const job = withSteps(make("j1"), { plan: { state: "needs-you", terminal: "t1", note: BLOCKED_NOTE } });
  assert.deepEqual(actionsFor(job, "plan", SHOWN), ["open", "retry", "markDone"]);
  assert.equal(stepLabel(job.steps.plan, job, "plan", NOW), "the agent waits for your answer");
  assert.deepEqual(sections({ j1: job }, NOW).needs.map((entry) => entry.id), ["j1"]);
});

test("jobActions: Pause or Resume and Stop while it runs, Clean up only when done or stopped", () => {
  const job = make("j1");
  assert.deepEqual(jobActions(job), ["pause", "stop"]);
  assert.deepEqual(jobActions({ ...job, paused: true }), ["resume", "stop"]);
  assert.deepEqual(jobActions(withSteps(job, { plan: "needs-you" })), ["pause", "stop"]);
  assert.deepEqual(jobActions({ ...job, stopped: true }), ["cleanUp"]);
  assert.deepEqual(jobActions(withSteps(job, { plan: "done", api: "done", ui: "done", review: "done" })), ["cleanUp"]);
  assert.deepEqual(jobActions({ ...job, stopped: true, kept: [{ folder: "/home/test/wt/api", note: "Has uncommitted changes, kept" }] }), ["cleanUp", "remove"]);
});

test("queueAction adds an action, and readActions keeps only good ones", () => {
  const one = queueAction(undefined, { id: "a1", type: "send", job: "j1", step: "plan" });
  assert.deepEqual(one, [{ id: "a1", type: "send", job: "j1", step: "plan" }]);
  const two = queueAction(one, { id: "a2", type: "stop", job: "j1" });
  assert.deepEqual(two.map((action) => action.id), ["a1", "a2"]);
  assert.deepEqual(readActions([...two, null, { id: "a3" }, { id: "a4", type: "dance", job: "j1" }, { type: "stop", job: "j1" }]), two);
  assert.deepEqual(readActions("x"), []);
  const fresh = { id: "a5", type: "new", template, text: "Example job", folder: "/home/test/example-repo", base: null };
  assert.deepEqual(readActions([fresh]), [fresh]);
  assert.deepEqual(readActions([{ ...fresh, text: 5 }]), []);
});

test("readActions drops a new job whose template has bad step ids, and a step action with a bad step id", () => {
  const fresh = { id: "a1", type: "new", template, text: "Example job", folder: "/home/test/example-repo", base: null };
  const steps = template.steps;
  const pathId = { ...fresh, template: { ...template, steps: [{ ...steps[0], id: "../x" }, ...steps.slice(1)] } };
  const twice = { ...fresh, template: { ...template, steps: [...steps, steps[0]] } };
  const missing = { ...fresh, template: { ...template, steps: [...steps.slice(0, 3), { ...steps[3], after: ["api", "nope"] }] } };
  const empty = { ...fresh, template: { ...template, steps: [] } };
  assert.deepEqual(readActions([pathId, twice, missing, empty]), []);
  assert.deepEqual(readActions([{ id: "a2", type: "retry", job: "j1", step: "../x" }]), []);
  assert.deepEqual(applyAction({}, missing, NOW, { jobId: "k1", ids: counterIds() }).jobs, {});
});

const counterIds = () => {
  let n = 0;
  return (prefix) => `${prefix}${String((n += 1)).padStart(32, "0")}`;
};

test("applyAction makes a new job from the template in the action", () => {
  const action = { id: "a1", type: "new", template, text: "Example job", folder: "/home/test/example-repo", base: "abc123" };
  const result = applyAction({}, action, NOW, { jobId: "k1", ids: counterIds() });
  assert.deepEqual(Object.keys(result.jobs), ["k1"]);
  assert.equal(result.jobs.k1.name, "Example job");
  assert.equal(result.jobs.k1.base, "abc123");
  assert.deepEqual(result.kill, []);
  assert.equal(result.cleanUp, null);
});

test("applyAction runs the step and job actions, and leaves unknown jobs alone", () => {
  const job = withSteps(make("j1"), { plan: { state: "waiting", terminal: "t1" } });
  const jobs = { j1: job };
  const sent = applyAction(jobs, { id: "a1", type: "send", job: "j1", step: "plan" }, NOW, null);
  assert.equal(sent.jobs.j1.steps.plan.state, "done");
  assert.equal(applyAction(jobs, { id: "a2", type: "pause", job: "j1" }, NOW, null).jobs.j1.paused, true);
  assert.deepEqual(applyAction(jobs, { id: "a3", type: "send", job: "j9", step: "plan" }, NOW, null).jobs, jobs);
});

test("applyAction stop ends every agent of the job, also the one a starting step can have, so Clean up never removes a folder under an open agent", () => {
  const job = withSteps(make("j1"), { plan: { state: "done", terminal: "t1" }, api: { state: "running", terminal: "t2" }, ui: { state: "starting", terminal: null }, review: { state: "needs-you", terminal: "t4" } });
  const result = applyAction({ j1: job }, { id: "a1", type: "stop", job: "j1" }, NOW, null);
  assert.equal(result.jobs.j1.stopped, true);
  assert.deepEqual(result.kill, [
    { job: "j1", step: "plan", terminal: "t1" },
    { job: "j1", step: "api", terminal: "t2" },
    { job: "j1", step: "ui", terminal: null },
    { job: "j1", step: "review", terminal: "t4" },
  ]);
});

test("applyAction retry ends the step's old agent, and the new attempt starts fresh", () => {
  const job = withSteps(make("j1"), { plan: { state: "needs-you", terminal: "t1" } });
  const result = applyAction({ j1: job }, { id: "a1", type: "retry", job: "j1", step: "plan" }, NOW, null);
  assert.deepEqual(result.kill, [{ job: "j1", step: "plan", terminal: "t1" }]);
  assert.equal(result.jobs.j1.steps.plan.state, "pending");
  assert.equal(result.jobs.j1.steps.plan.attempt, 1);
  const running = withSteps(make("j1"), { plan: { state: "running", terminal: "t1" } });
  assert.deepEqual(applyAction({ j1: running }, { id: "a2", type: "retry", job: "j1", step: "plan" }, NOW, null).kill, []);
});

test("applyAction markDone ends the step's agent, and a step without a terminal kills nothing", () => {
  const job = withSteps(make("j1"), { plan: { state: "needs-you", terminal: "t1" } });
  const result = applyAction({ j1: job }, { id: "a1", type: "markDone", job: "j1", step: "plan" }, NOW, null);
  assert.deepEqual(result.kill, [{ job: "j1", step: "plan", terminal: "t1" }]);
  assert.equal(result.jobs.j1.steps.plan.state, "done");
  const bare = withSteps(make("j1"), { plan: { state: "needs-you", terminal: null } });
  assert.deepEqual(applyAction({ j1: bare }, { id: "a2", type: "markDone", job: "j1", step: "plan" }, NOW, null).kill, []);
  const running = withSteps(make("j1"), { plan: { state: "running", terminal: "t1" } });
  assert.deepEqual(applyAction({ j1: running }, { id: "a3", type: "markDone", job: "j1", step: "plan" }, NOW, null).kill, []);
});

test("applyAction remove drops a done or stopped job and keeps its folders", () => {
  const stopped = { ...make("j1"), stopped: true, kept: [{ folder: "/home/test/wt/api", note: "Has uncommitted changes, kept" }] };
  const result = applyAction({ j1: stopped }, { id: "a1", type: "remove", job: "j1" }, NOW, null);
  assert.deepEqual(result.jobs, {});
  assert.equal(result.cleanUp, null);
  const running = make("j2");
  assert.deepEqual(applyAction({ j2: running }, { id: "a2", type: "remove", job: "j2" }, NOW, null).jobs, { j2: running });
});

test("applyAction cleanUp asks for a clean up only of a done or stopped job", () => {
  const running = make("j1");
  assert.equal(applyAction({ j1: running }, { id: "a1", type: "cleanUp", job: "j1" }, NOW, null).cleanUp, null);
  const stopped = { ...running, stopped: true };
  assert.equal(applyAction({ j1: stopped }, { id: "a1", type: "cleanUp", job: "j1" }, NOW, null).cleanUp, "j1");
});

test("after a clean up that kept a worktree, Open result shows only for the steps in a kept folder", () => {
  const job = withSteps(make("j1"), {
    plan: { state: "done", terminal: "t1", folder: "/home/test/example-repo" },
    api: { state: "done", terminal: "t2", folder: "/home/test/wt/api" },
    ui: { state: "done", terminal: "t3", folder: "/home/test/wt/ui" },
  });
  const cleaned = { ...job, stopped: true, kept: [{ folder: "/home/test/wt/api", note: "Has uncommitted changes, kept" }] };
  assert.deepEqual(actionsFor(cleaned, "api", SHOWN), ["open", "result"]);
  assert.deepEqual(actionsFor(cleaned, "ui", SHOWN), ["open"]);
  assert.deepEqual(actionsFor(cleaned, "plan", SHOWN), ["open"]);
  assert.deepEqual(actionsFor(job, "ui", SHOWN), ["open", "result"]);
});

test("after a clean up, no step offers or takes Retry step", () => {
  const job = withSteps(make("j1"), {
    plan: { state: "done", terminal: "t1", folder: "/home/test/example-repo" },
    api: { state: "stopped", terminal: "t2", folder: "/home/test/wt/api" },
    ui: { state: "failed", terminal: null, folder: "/home/test/wt/ui" },
  });
  const cleaned = { ...job, stopped: true, kept: [{ folder: "/home/test/wt/api", note: "Has uncommitted changes, kept" }] };
  assert.ok(!actionsFor(cleaned, "api", SHOWN).includes("retry"));
  assert.ok(!actionsFor(cleaned, "ui", SHOWN).includes("retry"));
  assert.ok(actionsFor({ ...job, stopped: true }, "api", SHOWN).includes("retry"));
  const result = applyAction({ j1: cleaned }, { id: "a1", type: "retry", job: "j1", step: "api" }, NOW, null);
  assert.equal(result.jobs.j1, cleaned);
  assert.deepEqual(result.kill, []);
});

test("applyAction cleanUp ends the agents of the job, so Clean up never removes a folder under an open agent", () => {
  const job = withSteps(make("j1"), { plan: { state: "done", terminal: "t1" }, api: { state: "done", terminal: "t2" }, ui: { state: "done", terminal: null }, review: { state: "done", terminal: "t4" } });
  const result = applyAction({ j1: job }, { id: "a1", type: "cleanUp", job: "j1" }, NOW, null);
  assert.equal(result.cleanUp, "j1");
  assert.deepEqual(result.kill, [
    { job: "j1", step: "plan", terminal: "t1" },
    { job: "j1", step: "api", terminal: "t2" },
    { job: "j1", step: "review", terminal: "t4" },
  ]);
  assert.deepEqual(applyAction({ j1: make("j1") }, { id: "a2", type: "cleanUp", job: "j1" }, NOW, null).kill, []);
});

test("actionsFor shows Open only while the step's terminal has a pane, and keeps Open result", () => {
  const job = withSteps(make("j1"), { plan: { state: "done", terminal: "t1" }, api: { state: "stopped", terminal: "t2" } });
  const stopped = { ...job, stopped: true };
  assert.deepEqual(actionsFor(stopped, "plan", new Set()), ["result"]);
  assert.deepEqual(actionsFor(stopped, "api", new Set(["t1"])), ["retry"]);
  assert.deepEqual(actionsFor(stopped, "plan", new Set(["t1"])), ["open", "result"]);
});
