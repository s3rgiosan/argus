// Jobs: runs a job as steps of agents from a template, passes each step's result to the steps
// after it, and stops at the hand-offs the template marks. The copy with `view: "engine"` sits in
// the tab row with no size and runs the engine; the panel copy shows the jobs.

import { View, div } from "gpui-kit";
import { exec, hc, readTextFile, writeTextFile, run, terminals, home, appHome, checking, theme, shared, setShared, props, knownAgents } from "herdr";
import { randomUUID } from "crypto";
import { normalizeJobs, observe, settle, startable } from "./job.js";
import { seenFor } from "./launch.js";
import { createRunner } from "./runner.js";
import { createGate } from "./gate.js";
import { shouldFetch, takeLock, holdsLock, lockNeedsRenewal, releasedLock } from "./sync.js";
import { agentChoices } from "./agent-choices.js";
import { discover, usageSettings } from "./accounts.js";
import { agentAccounts } from "./argus-file.js";
import { profileIO } from "./profile-io.js";
import { frame, header, note } from "./ui.js";

const MOD = "argus-jobs";
const JOBS_KEY = "argus-jobs.jobs";
const LOCK_KEY = "argus-jobs.engineLock";
const USAGE_SETTINGS_KEY = "argus-claude-usage.settings";
// Longer than the slowest step start (each git and hc call is capped), so a second copy never takes over a step that starts now.
const ENGINE_LOCK_MS = 120_000;
const TICK = 1_000;
// How long the engine keeps the list of agents and accounts. `knownAgents()` asks the shell at most once a minute.
const CHOICES_MS = 60_000;

export default class Jobs extends View {
  init(_props, cx) {
    this.view = props()?.view === "engine" ? "engine" : "board";
    this.closed = false;
    if (this.view !== "engine" || checking()) return;
    this.owner = randomUUID();
    this.gate = createGate();
    this.choices = { list: [], at: 0 };
    this.runner = createRunner({ exec, hc, readTextFile, writeTextFile, run, terminals, home: home(), appHome: appHome(), now: () => Date.now() });
    cx.timer.every(TICK, (cx) => this.startTick(cx));
  }

  /** Gives the engine lock back when this copy goes, so another copy can run the engine at once. */
  async close() {
    this.closed = true;
    if (this.view !== "engine" || !holdsLock(shared(LOCK_KEY), this.owner, Date.now())) return;
    setShared(LOCK_KEY, releasedLock(this.owner));
  }

  /** Runs one engine tick in a task, when no tick runs now. */
  startTick(cx) {
    if (this.closed || !this.gate.start()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await this.tick();
      } catch (error) {
        console.log(`argus-jobs engine: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        this.gate.finish();
      }
    });
  }

  /**
   * Keeps the engine lock for this copy. Returns false when another copy holds it, or when this copy is closed.
   * The lock is written again only when less than half of its time is left.
   */
  keepLock() {
    if (this.closed) return false;
    const now = Date.now();
    const lock = shared(LOCK_KEY);
    if (!holdsLock(lock, this.owner, now)) {
      if (!shouldFetch({ now, lock, intervalMs: 0, owner: this.owner, force: true })) return false;
      setShared(LOCK_KEY, takeLock(this.owner, now, ENGINE_LOCK_MS));
      return holdsLock(shared(LOCK_KEY), this.owner, Date.now());
    }
    if (lockNeedsRenewal(lock, this.owner, now, ENGINE_LOCK_MS)) setShared(LOCK_KEY, takeLock(this.owner, now, ENGINE_LOCK_MS));
    return true;
  }

  /** Writes the jobs to shared state when they changed. */
  save(jobs) {
    const text = JSON.stringify(jobs);
    if (text === JSON.stringify(normalizeJobs(shared(JOBS_KEY)))) return;
    setShared(JOBS_KEY, jobs);
  }

  /** The agents that a step can run, read again at most once a minute. */
  async agentList() {
    if (Date.now() - this.choices.at < CHOICES_MS) return this.choices.list;
    let known = [];
    try {
      known = await knownAgents();
    } catch {
      known = [];
    }
    const usage = usageSettings(shared(USAGE_SETTINGS_KEY));
    let profiles = [];
    try {
      profiles = await discover(profileIO(), { extra: usage.extra });
    } catch {
      // Without the profiles, Claude Code runs as the default account.
    }
    let mapped = {};
    try {
      mapped = agentAccounts(await readTextFile(`${appHome()}/argus.json`), home()).accounts;
    } catch {
      mapped = {};
    }
    this.choices = { list: agentChoices(known, profiles, usage, home(), mapped), at: Date.now() };
    return this.choices.list;
  }

  /**
   * One engine tick: ends the steps whose agents stopped, then starts the steps that can start.
   * A step is saved as `starting` before its agent starts, so a restart adopts its terminal and never starts it twice.
   */
  async tick() {
    if (!this.keepLock()) return;
    const jobs = normalizeJobs(shared(JOBS_KEY));
    const live = terminals();
    for (const id of Object.keys(jobs)) {
      let job = jobs[id];
      if (job.stopped) continue;
      const seen = {};
      for (const [stepId, stepRun] of Object.entries(job.steps)) {
        if (stepRun.terminal !== null) seen[stepId] = seenFor(live, stepRun.terminal);
      }
      const observed = observe(job, seen, Date.now());
      job = observed.job;
      for (const read of observed.reads) {
        const text = await this.runner.readResult(job, read.step);
        job = settle(job, read.step, text, read.gone, Date.now());
      }
      jobs[id] = job;
    }
    if (!this.keepLock()) return;
    this.save(jobs);

    for (const id of Object.keys(jobs)) {
      const job = jobs[id];
      if (job.stopped) continue;
      // A step that was `starting` when Herdr closed starts again here, and adopts its terminal when it has one.
      const restarted = job.template.steps.filter((step) => job.steps[step.id].state === "starting").map((step) => step.id);
      const ids = [...restarted, ...startable(job)];
      if (ids.length === 0) continue;
      const choices = await this.agentList();
      for (const stepId of ids) {
        if (!this.keepLock()) return;
        jobs[id] = { ...jobs[id], steps: { ...jobs[id].steps, [stepId]: { ...jobs[id].steps[stepId], state: "starting" } } };
        this.save(jobs);
        jobs[id] = await this.runner.startStep(jobs[id], stepId, choices);
        if (!this.keepLock()) return;
        this.save(jobs);
      }
    }
  }

  render() {
    const t = theme();
    if (this.view === "engine") return div().size(0);
    return frame(t, MOD).child(header(t, "Jobs")).child(note(t, "No jobs"));
  }
}
