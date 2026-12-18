import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine, WARM_TICKS, GONE_TICKS, CLEAN_UP_WAIT_MS } from "../mods/argus-jobs/engine.js";
import { newJob } from "../mods/argus-jobs/job.js";

const JOBS = "argus-jobs.jobs";
const ACTIONS = "argus-jobs.actions";
const LOCK = "argus-jobs.engineLock";
const NOW = 9_000_000;
const template = {
  name: "Example",
  steps: [
    { id: "plan", instruction: "Plan.", agent: "claude", account: null, after: [], wait: false, worktree: false },
    { id: "build", instruction: "Build.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: false },
  ],
};
const makeJob = (id) => {
  let n = 0;
  return newJob({ id, template, text: `Example job ${id}`, folder: "/home/test/example-repo", base: "abc123", now: NOW, ids: (prefix) => `${prefix}${id}${(n += 1)}` });
};
const withStep = (job, stepId, change) => ({ ...job, steps: { ...job.steps, [stepId]: { ...job.steps[stepId], ...change } } });
const live = (address, extra = {}) => ({ address, state: "live", status: "working", turn: 0, program: { shell: false }, ...extra });

// A fake Herdr: shared state, terminals, panes and a runner that record what the engine does.
const world = ({ jobs = {}, actions = [], terminals = [], read = async () => null, choices = [{ id: "claude" }], owner = "000000010-aaaaaa/me" } = {}) => {
  const store = { [JOBS]: jobs, [ACTIONS]: actions };
  const calls = { starts: [], kills: [], runs: [], reports: [], reads: [] };
  const state = { terminals, choices, now: NOW };
  const runner = {
    startStep: async (job, stepId) => {
      calls.starts.push(`${job.id}/${stepId}`);
      // The saved state while the agent starts must say starting.
      calls.startingSaved = store[JOBS][job.id]?.steps[stepId]?.state;
      return withStep(job, stepId, { state: "running", terminal: `t-${job.id}-${stepId}`, startedAt: state.now });
    },
    readResult: async (job, stepId) => {
      calls.reads.push(`${job.id}/${stepId}`);
      return read(job, stepId);
    },
    killStep: (job, stepId) => {
      calls.kills.push(job.steps[stepId].terminal);
      return job.steps[stepId].terminal;
    },
    cleanUp: async () => ({ removed: [], kept: [] }),
  };
  const engine = createEngine({
    owner,
    runner,
    getShared: (key) => store[key],
    setShared: (key, value) => {
      store[key] = value;
    },
    terminals: () => state.terminals,
    panes: () => [],
    run: (name, args) => calls.runs.push([name, args]),
    now: () => state.now,
    loadChoices: async () => state.choices,
    report: (text) => calls.reports.push(text),
    random: () => "0123456789abcdef0123456789abcdef",
  });
  return { engine, store, calls, state };
};

test("the engine saves the person's actions before it reads results, and one failing read does not stop other jobs", async () => {
  const broken = withStep(makeJob("j1"), "plan", { state: "running", terminal: "t1", startedAt: NOW - 60_000 });
  const fresh = makeJob("j2");
  const { engine, store, calls } = world({
    jobs: { j1: broken, j2: fresh },
    actions: [{ id: "a1", type: "pause", job: "j1" }],
    terminals: [live("t1", { status: "done", turn: 1 })],
    read: async (job) => {
      if (job.id === "j1") throw new Error("file too big");
      return null;
    },
  });
  await engine.tick();
  assert.deepEqual(store[ACTIONS], []);
  assert.equal(store[JOBS].j1.paused, true);
  assert.equal(store[JOBS].j1.steps.plan.state, "needs-you");
  assert.equal(store[JOBS].j1.steps.plan.note, "Could not read the result (file too big)");
  assert.deepEqual(calls.starts, ["j2/plan"]);
  assert.equal(calls.startingSaved, "starting");
});

test("the engine waits for Herdr's terminal list after it starts before it starts steps or calls one gone", async () => {
  const running = withStep(makeJob("j1"), "plan", { state: "running", terminal: "t1", startedAt: NOW - 60_000 });
  const starting = withStep(makeJob("j2"), "plan", { state: "starting" });
  const { engine, store, calls, state } = world({ jobs: { j1: running, j2: starting }, terminals: [] });
  for (let i = 0; i < WARM_TICKS - 1; i += 1) await engine.tick();
  assert.deepEqual(calls.starts, []);
  assert.equal(store[JOBS].j1.steps.plan.state, "running");
  state.terminals = [live("t1")];
  await engine.tick();
  assert.deepEqual(calls.starts, ["j2/plan"]);
});

test("a step's terminal counts as gone only after it is missing on several ticks in a row", async () => {
  const running = withStep(makeJob("j1"), "plan", { state: "running", terminal: "t1", startedAt: NOW - 60_000 });
  const { engine, store, state } = world({ jobs: { j1: running }, terminals: [live("t1"), live("t9")] });
  await engine.tick();
  state.terminals = [live("t9")];
  for (let i = 0; i < GONE_TICKS - 1; i += 1) await engine.tick();
  assert.equal(store[JOBS].j1.steps.plan.state, "running");
  state.terminals = [live("t1"), live("t9")];
  await engine.tick();
  state.terminals = [live("t9")];
  for (let i = 0; i < GONE_TICKS - 1; i += 1) await engine.tick();
  assert.equal(store[JOBS].j1.steps.plan.state, "running");
  await engine.tick();
  assert.equal(store[JOBS].j1.steps.plan.state, "failed");
});

test("the engine starts no step while the agent list cannot be read, and tries again next tick", async () => {
  const { engine, store, calls, state } = world({ jobs: { j1: makeJob("j1") }, terminals: [live("t9")] });
  state.choices = null;
  await engine.tick();
  assert.deepEqual(calls.starts, []);
  assert.equal(store[JOBS].j1.steps.plan.state, "pending");
  state.choices = [{ id: "claude" }];
  await engine.tick();
  assert.deepEqual(calls.starts, ["j1/plan"]);
});

test("Stop job and Retry step end the agents that the actions name", async () => {
  const job = withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "running", terminal: "t2" });
  const { engine, calls, store } = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "stop", job: "j1" }], terminals: [live("t1"), live("t2")] });
  await engine.tick();
  assert.deepEqual(calls.kills, ["t1", "t2"]);
  assert.equal(store[JOBS].j1.stopped, true);
  store[ACTIONS] = [{ id: "a2", type: "retry", job: "j1", step: "build" }];
  await engine.tick();
  assert.deepEqual(calls.kills, ["t1", "t2", "t2"]);
  assert.equal(store[JOBS].j1.steps.build.attempt, 1);
});

test("close keeps the lock while a tick runs, and gives it back when none runs", async () => {
  let release;
  const { engine, store } = world({ jobs: { j1: makeJob("j1") }, terminals: [live("t9")] });
  const slow = new Promise((resolve) => {
    release = resolve;
  });
  const original = engine.runner.startStep;
  engine.runner.startStep = async (...args) => {
    await slow;
    return original(...args);
  };
  const ticking = engine.tick();
  await new Promise((resolve) => setImmediate(resolve));
  engine.close();
  assert.equal(store[LOCK].owner, "000000010-aaaaaa/me");
  assert.ok(store[LOCK].until > NOW);
  release();
  await ticking;
  engine.close();
  assert.equal(store[LOCK].until, 0);
});

test("the engine names a step's tab once Herdr shows it, and saves that it did", async () => {
  const job = withStep(makeJob("j1"), "plan", { state: "running", terminal: "t1", startedAt: NOW });
  const { engine, calls, store } = world({ jobs: { j1: job }, terminals: [live("t1")] });
  engine.io.panes = () => [{ tab: job.steps.plan.tab }];
  await engine.tick();
  assert.deepEqual(calls.runs.map(([name]) => name), ["space.rename", "tab.rename"]);
  assert.equal(store[JOBS].j1.steps.plan.named, true);
  await engine.tick();
  assert.equal(calls.runs.length, 2);
});

test("Clean up ends the job's agents and removes the folders only once every agent ended", async () => {
  const job = withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "done", terminal: "t2" });
  const { engine, calls, store, state } = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "cleanUp", job: "j1" }], terminals: [live("t1"), live("t2")] });
  const order = [];
  engine.runner.killStep = (target, stepId) => {
    order.push(`kill ${target.steps[stepId].terminal}`);
    return target.steps[stepId].terminal;
  };
  engine.runner.cleanUp = async () => {
    order.push("cleanUp");
    return { removed: [], kept: [] };
  };
  await engine.tick();
  assert.deepEqual(order, ["kill t1", "kill t2"]);
  // Herdr still lists t2 as live on the next tick.
  state.terminals = [live("t1", { state: "finished" }), live("t2")];
  state.now += 1_000;
  await engine.tick();
  assert.deepEqual(order, ["kill t1", "kill t2"]);
  state.terminals = [live("t1", { state: "finished" })];
  state.now += 1_000;
  await engine.tick();
  assert.deepEqual(order, ["kill t1", "kill t2", "cleanUp"]);
  assert.equal(store[JOBS].j1, undefined);
  await engine.tick();
  assert.deepEqual(order, ["kill t1", "kill t2", "cleanUp"]);
  assert.deepEqual(calls.reports, []);
});

test("Clean up removes nothing when an agent is still live after the wait, and says so on the job", async () => {
  const job = withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "done", terminal: "t2", folder: "/home/test/wt/build" });
  const { engine, store, state } = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "cleanUp", job: "j1" }], terminals: [live("t1"), live("t2")] });
  let cleaned = 0;
  engine.runner.cleanUp = async () => {
    cleaned += 1;
    return { removed: [], kept: [] };
  };
  await engine.tick();
  state.now += CLEAN_UP_WAIT_MS + 1;
  await engine.tick();
  assert.equal(cleaned, 0);
  const note = "An agent did not end, so Clean up removed nothing";
  assert.deepEqual(store[JOBS].j1.kept, [
    { folder: "/home/test/example-repo", note },
    { folder: "/home/test/wt/build", note },
  ]);
  state.terminals = [];
  await engine.tick();
  assert.equal(cleaned, 0);
});

test("Stop job before Herdr lists terminals ends a starting step's agent once it shows, for a bounded time", async () => {
  const job = withStep(makeJob("j1"), "plan", { state: "starting", terminal: null });
  const { engine, state } = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "stop", job: "j1" }] });
  const tries = [];
  engine.runner.killStep = (target, stepId) => {
    tries.push(`${target.steps[stepId].state}/${stepId}`);
    return state.terminals.length > 0 ? state.terminals[0].address : null;
  };
  await engine.tick();
  assert.deepEqual(tries, ["starting/plan"]);
  await engine.tick();
  assert.deepEqual(tries, ["starting/plan", "starting/plan"]);
  state.terminals = [live("t7", { labels: { "argus.job": "j1", "argus.step": "plan", "argus.try": "0" } })];
  await engine.tick();
  assert.equal(tries.length, 3);
  await engine.tick();
  assert.equal(tries.length, 3);

  const late = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "stop", job: "j1" }] });
  let count = 0;
  late.engine.runner.killStep = () => {
    count += 1;
    return null;
  };
  await late.engine.tick();
  late.state.now += 10 * 60_000;
  await late.engine.tick();
  await late.engine.tick();
  assert.equal(count, 1);
});

test("one kill that throws is reported and the other kills and actions still run", async () => {
  const job = withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "running", terminal: "t2" });
  const other = makeJob("j2");
  const { engine, store, calls } = world({
    jobs: { j1: job, j2: other },
    actions: [
      { id: "a1", type: "stop", job: "j1" },
      { id: "a2", type: "pause", job: "j2" },
    ],
    terminals: [live("t1"), live("t2")],
  });
  engine.runner.killStep = (target, stepId) => {
    const terminal = target.steps[stepId].terminal;
    if (terminal === "t1") throw new Error("no such terminal");
    calls.kills.push(terminal);
    return terminal;
  };
  await engine.tick();
  assert.deepEqual(calls.kills, ["t2"]);
  assert.equal(calls.reports.length, 1);
  assert.match(calls.reports[0], /no such terminal/);
  assert.equal(store[JOBS].j1.stopped, true);
  assert.equal(store[JOBS].j2.paused, true);
});

test("Clean up removes nothing when an agent could not be ended", async () => {
  const job = withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "done" });
  const { engine, store } = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "cleanUp", job: "j1" }], terminals: [live("t1")] });
  let cleaned = 0;
  engine.runner.killStep = () => {
    throw new Error("no such terminal");
  };
  engine.runner.cleanUp = async () => {
    cleaned += 1;
    return { removed: [], kept: [] };
  };
  await engine.tick();
  assert.equal(cleaned, 0);
  assert.equal(store[JOBS].j1.kept[0].note, "An agent did not end, so Clean up removed nothing");
  assert.equal(store[JOBS].j1.cleaning, null);
});

test("a clean up that waits is saved on the job, so another engine finishes it", async () => {
  const job = withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "done" });
  const first = world({ jobs: { j1: job }, actions: [{ id: "a1", type: "cleanUp", job: "j1" }], terminals: [live("t1")] });
  await first.engine.tick();
  assert.deepEqual(first.store[JOBS].j1.cleaning, { addresses: ["t1"], until: NOW + CLEAN_UP_WAIT_MS });

  // A new engine (a reload, or another copy) with the saved jobs and no memory of the wait.
  const second = world({ jobs: first.store[JOBS], terminals: [live("t1", { state: "finished" })] });
  let cleaned = 0;
  second.engine.runner.cleanUp = async () => {
    cleaned += 1;
    return { removed: [], kept: [] };
  };
  second.state.now += 1_000;
  await second.engine.tick();
  assert.equal(cleaned, 1);
  assert.equal(second.store[JOBS].j1, undefined);
});

test("a saved clean up that waits too long keeps the folders and clears the wait", async () => {
  const job = { ...withStep(withStep(makeJob("j1"), "plan", { state: "done", terminal: "t1" }), "build", { state: "done" }), cleaning: { addresses: ["t1"], until: NOW - 1 } };
  const { engine, store } = world({ jobs: { j1: job }, terminals: [live("t1")] });
  await engine.tick();
  assert.equal(store[JOBS].j1.cleaning, null);
  assert.equal(store[JOBS].j1.kept.length, 1);
});

test("a result over 1 MiB ends the step with a clear note", async () => {
  const job = withStep(makeJob("j1"), "plan", { state: "running", terminal: "t1", startedAt: NOW - 60_000 });
  const { engine, store } = world({ jobs: { j1: job }, terminals: [live("t1", { status: "done", turn: 1 })], read: async () => {
    throw new Error("`herdr.readTextFile`: Text file exceeds 1 MiB");
  } });
  await engine.tick();
  assert.equal(store[JOBS].j1.steps.plan.state, "needs-you");
  assert.equal(store[JOBS].j1.steps.plan.note, "The result is over 1 MiB.");
});

test("an older build's live lock keeps the engine from the lock and from starting a step, until it runs out", async () => {
  const { engine, store, calls, state } = world({ jobs: { j1: makeJob("j1") }, terminals: [live("t9")] });
  store[LOCK] = { owner: "000000001-aaaaaa/old-copy", until: NOW + 60_000 };
  assert.equal(engine.keepLock(), false);
  await engine.tick();
  assert.deepEqual(calls.starts, []);
  assert.equal(store[LOCK].owner, "000000001-aaaaaa/old-copy");
  state.now = NOW + 60_001;
  await engine.tick();
  assert.equal(store[LOCK].owner, "000000010-aaaaaa/me");
  assert.deepEqual(calls.starts, ["j1/plan"]);
});

test("an engine of an older build does not take a newer build's live lock", async () => {
  const { engine, store } = world({ jobs: {}, terminals: [], owner: "000000001-aaaaaa/old-copy" });
  store[LOCK] = { owner: "000000010-aaaaaa/me", until: NOW + 60_000 };
  assert.equal(engine.keepLock(), false);
  assert.equal(store[LOCK].owner, "000000010-aaaaaa/me");
});
