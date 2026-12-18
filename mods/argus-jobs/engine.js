// The Jobs engine: one tick applies the person's actions, ends the steps whose agents stopped,
// names the new tabs and starts the steps that can start. Every Herdr call comes in through `io`,
// so Node can test the order of the work.

import { isTooBigError, normalizeJobs, observe, readFailed, settle, startable, TOO_BIG } from "./job.js";
import { newId, pendingNames, seenFor } from "./launch.js";
import { applyAction, readActions } from "./board.js";
import { buildOf, holdsLock, lockNeedsRenewal, lockOfBuild, releasedLock, shouldFetch, takeLock } from "./sync.js";

/** @typedef {import("./job.js").Job} Job */
/**
 * @typedef {{
 *   owner: string,
 *   runner: ReturnType<typeof import("./runner.js").createRunner>,
 *   getShared: (key: string) => unknown,
 *   setShared: (key: string, value: unknown) => void,
 *   terminals: () => any[],
 *   panes: () => {tab: string}[],
 *   run: (name: string, args: Record<string, unknown>) => unknown,
 *   now: () => number,
 *   loadChoices: () => Promise<object[]|null>,
 *   report: (text: string) => void,
 *   random: () => string,
 * }} EngineIO `loadChoices` gives null when Herdr's agent list cannot be read.
 */

export const JOBS_KEY = "argus-jobs.jobs";
export const LOCK_KEY = "argus-jobs.engineLock";
export const ACTIONS_KEY = "argus-jobs.actions";
// Longer than the slowest step start, which also renews it between its calls, so a second copy never takes over a step that starts now.
export const ENGINE_LOCK_MS = 120_000;
/** After it starts, the engine waits this many ticks for Herdr's terminal list before it starts steps or calls a terminal gone. */
export const WARM_TICKS = 10;
/** A step's terminal counts as gone after it is missing on this many ticks in a row. */
export const GONE_TICKS = 3;
/** How long Clean up waits for the agents it ended to stop. After that it removes nothing and notes it on the job. */
export const CLEAN_UP_WAIT_MS = 10_000;
const NOT_ENDED = "An agent did not end, so Clean up removed nothing";
/** How long the engine keeps looking for the agent of a starting step that Stop job ended before Herdr listed it. */
export const KILL_RETRY_MS = 60_000;
// How long the list of agents and accounts is kept. `knownAgents()` asks the shell at most once a minute.
const CHOICES_MS = 60_000;

/** The job after a Clean up that ended no agent: every folder is kept with a note. */
function notEnded(job) {
  const folders = [...new Set([job.folder, ...Object.values(job.steps).map((run) => run.folder).filter((folder) => folder !== null)])];
  return { ...job, cleaning: null, kept: folders.map((folder) => ({ folder, note: NOT_ENDED })) };
}

const message = (error) => (error instanceof Error ? error.message : String(error));

/**
 * @param {EngineIO} io
 */
export function createEngine(io) {
  const engine = {
    io,
    runner: io.runner,
    ticking: false,
    ticks: 0,
    ready: false,
    // How many ticks in a row each step terminal was missing, by address.
    missing: new Map(),
    choices: { list: null, at: 0 },
    // The starting steps whose agent a stop could not find yet: the job as it was, the step id, and the time to give up.
    pendingKills: [],

    /**
     * Keeps the engine lock for this copy. Returns false when another copy holds it. The live lock
     * of an older build also holds, because that build can still be starting a step.
     * The lock is written again only when less than half of its time is left.
     */
    keepLock() {
      const now = io.now();
      const lock = lockOfBuild(io.getShared(LOCK_KEY), buildOf(io.owner), { olderFree: false });
      if (!holdsLock(lock, io.owner, now)) {
        if (!shouldFetch({ now, lock, intervalMs: 0, owner: io.owner, force: true })) return false;
        io.setShared(LOCK_KEY, takeLock(io.owner, now, ENGINE_LOCK_MS));
        return holdsLock(lockOfBuild(io.getShared(LOCK_KEY), buildOf(io.owner), { olderFree: false }), io.owner, io.now());
      }
      if (lockNeedsRenewal(lock, io.owner, now, ENGINE_LOCK_MS)) io.setShared(LOCK_KEY, takeLock(io.owner, now, ENGINE_LOCK_MS));
      return true;
    },

    /** Gives the lock back, unless a tick runs now: then the lock runs out by itself, so no copy takes over a step that starts. */
    close() {
      if (engine.ticking || !holdsLock(lockOfBuild(io.getShared(LOCK_KEY), buildOf(io.owner), { olderFree: false }), io.owner, io.now())) return;
      io.setShared(LOCK_KEY, releasedLock(io.owner));
    },

    /** Writes the jobs when they changed. */
    save(jobs) {
      if (JSON.stringify(jobs) === JSON.stringify(normalizeJobs(io.getShared(JOBS_KEY)))) return;
      io.setShared(JOBS_KEY, jobs);
    },

    /** The agents a step can run, kept for a minute. Null while the list cannot be read; that is not kept. */
    async agentList() {
      if (engine.choices.list !== null && io.now() - engine.choices.at < CHOICES_MS) return engine.choices.list;
      const list = await io.loadChoices();
      if (list !== null) engine.choices = { list, at: io.now() };
      return list;
    },

    /**
     * Applies the queued actions. The queue is read and emptied with no wait between, so an action that
     * the panel adds during the tick stays for the next one.
     */
    async applyActions(jobs) {
      const actions = readActions(io.getShared(ACTIONS_KEY));
      if (actions.length === 0) return jobs;
      io.setShared(ACTIONS_KEY, []);
      let next = jobs;
      for (const action of actions) {
        const fresh = action.type === "new" ? { jobId: io.random().replace(/-/g, "").slice(0, 8), ids: (prefix) => newId(prefix, io.random) } : null;
        const before = next;
        let result;
        try {
          result = applyAction(next, action, io.now(), fresh);
        } catch (error) {
          // A bad action is dropped, and the other actions still run.
          io.report(message(error));
          continue;
        }
        next = result.jobs;
        const addresses = [];
        let failed = false;
        for (const kill of result.kill) {
          let ended;
          try {
            ended = engine.runner.killStep(before[kill.job], kill.step);
          } catch (error) {
            // One agent that cannot end does not stop the other kills or the actions after this one.
            failed = true;
            io.report(`Could not end an agent (${message(error)})`);
            continue;
          }
          if (ended !== null) addresses.push(ended);
          if (ended === null && kill.terminal === null) engine.pendingKills.push({ job: before[kill.job], step: kill.step, until: io.now() + KILL_RETRY_MS });
        }
        if (result.cleanUp === null) continue;
        const target = next[result.cleanUp];
        if (target === undefined) continue;
        if (failed) {
          next = { ...next, [target.id]: notEnded(target) };
          continue;
        }
        if (addresses.length === 0) {
          next = await engine.cleanUpJob(next, result.cleanUp);
          continue;
        }
        // Herdr ends a terminal a moment after terminal.kill, so the folders are removed on a later tick.
        // The wait is saved on the job, so the copy that holds the lock finishes it.
        next = { ...next, [target.id]: { ...target, cleaning: { addresses, until: io.now() + CLEAN_UP_WAIT_MS } } };
      }
      return next;
    },

    /** Runs the clean up of a job: drops the job when no folder was kept, else keeps the job with the kept folders. */
    async cleanUpJob(jobs, jobId) {
      const job = jobs[jobId];
      try {
        const outcome = await engine.runner.cleanUp(job);
        if (outcome.kept.length === 0) {
          const { [job.id]: _removed, ...rest } = jobs;
          return rest;
        }
        return { ...jobs, [job.id]: { ...job, kept: outcome.kept, cleaning: null } };
      } catch (error) {
        return { ...jobs, [job.id]: { ...job, kept: [{ folder: job.folder, note: `Could not clean up (${message(error)})` }], cleaning: null } };
      }
    },

    /**
     * Runs the clean up of each job that waits for its ended terminals, once none of them is live in `list`. When the wait runs out first,
     * the job keeps every folder with a note, and Clean up can run again.
     */
    async finishCleanUps(jobs, list) {
      let next = jobs;
      for (const id of Object.keys(jobs)) {
        const job = next[id];
        if (job.cleaning === null) continue;
        const { addresses, until } = job.cleaning;
        const live = addresses.some((address) => list.some((terminal) => terminal?.address === address && terminal.state === "live"));
        if (!live) next = await engine.cleanUpJob(next, id);
        else if (io.now() > until) next = { ...next, [id]: notEnded(job) };
      }
      return next;
    },

    /** Ends the agents that a stop could not find, once Herdr lists them. An entry is dropped when its agent ends or its time runs out. */
    retryKills() {
      const now = io.now();
      engine.pendingKills = engine.pendingKills.filter((entry) => now <= entry.until && engine.runner.killStep(entry.job, entry.step) === null);
    },

    /**
     * How each step's terminal looks. A missing terminal is left out until it is missing on GONE_TICKS ticks in a row,
     * so a list that Herdr has not filled yet never ends a step.
     */
    seenOf(job, list) {
      const seen = {};
      for (const [stepId, run] of Object.entries(job.steps)) {
        if (run.terminal === null) continue;
        const found = seenFor(list, run.terminal);
        if (found.present) {
          engine.missing.delete(run.terminal);
          seen[stepId] = found;
          continue;
        }
        const count = (engine.missing.get(run.terminal) ?? 0) + 1;
        engine.missing.set(run.terminal, count);
        if (count >= GONE_TICKS) seen[stepId] = found;
      }
      return seen;
    },

    /** Ends the steps whose agents stopped. A result that cannot be read sets only its own step to needs-you. */
    async settleJobs(jobs, list) {
      for (const id of Object.keys(jobs)) {
        let job = jobs[id];
        if (job.stopped) continue;
        const observed = observe(job, engine.seenOf(job, list), io.now());
        job = observed.job;
        for (const read of observed.reads) {
          try {
            const text = await engine.runner.readResult(job, read.step);
            job = settle(job, read.step, text, read.gone, io.now());
          } catch (error) {
            job = readFailed(job, read.step, isTooBigError(error) ? TOO_BIG : `Could not read the result (${message(error)})`, io.now());
          }
        }
        jobs[id] = job;
      }
    },

    /** Starts each step left `starting` by a restart and each step that can start. Each is saved `starting` first. */
    async startSteps(jobs) {
      for (const id of Object.keys(jobs)) {
        const job = jobs[id];
        if (job.stopped) continue;
        const restarted = job.template.steps.filter((step) => job.steps[step.id].state === "starting").map((step) => step.id);
        const ids = [...restarted, ...startable(job)];
        if (ids.length === 0) continue;
        const choices = await engine.agentList();
        if (choices === null) return;
        for (const stepId of ids) {
          if (!engine.keepLock()) return;
          jobs[id] = { ...jobs[id], steps: { ...jobs[id].steps, [stepId]: { ...jobs[id].steps[stepId], state: "starting" } } };
          engine.save(jobs);
          jobs[id] = await engine.runner.startStep(jobs[id], stepId, choices);
          if (!engine.keepLock()) return;
          engine.save(jobs);
        }
      }
    },

    async tick() {
      engine.ticking = true;
      try {
        if (!engine.keepLock()) return;
        engine.ticks += 1;
        const waiting = engine.pendingKills.length > 0;
        let jobs = await engine.applyActions(normalizeJobs(io.getShared(JOBS_KEY)));
        engine.save(jobs);
        // The stops of this tick tried once already.
        if (waiting) engine.retryKills();
        const list = io.terminals();
        if (!engine.ready) {
          if (list.length === 0 && engine.ticks < WARM_TICKS) return;
          engine.ready = true;
        }
        if (Object.values(jobs).some((job) => job.cleaning !== null)) {
          jobs = await engine.finishCleanUps(jobs, list);
          engine.save(jobs);
          if (!engine.keepLock()) return;
        }
        await engine.settleJobs(jobs, list);
        if (!engine.keepLock()) return;
        const named = pendingNames(jobs, new Set(io.panes().map((pane) => pane.tab)));
        for (const [command, args] of named.commands) io.run(command, args);
        jobs = named.jobs;
        engine.save(jobs);
        await engine.startSteps(jobs);
      } finally {
        engine.ticking = false;
      }
    },
  };
  return engine;
}
