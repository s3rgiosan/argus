// The model of a job: its steps, when each step can start, how a step ends, and the
// actions of the person. No Herdr imports, so Node can test it.

import { titleSlug } from "./worktree.js";
import { JOB_ID } from "./argus-file.js";
import { isObject } from "./values.js";

/** @typedef {import("./argus-file.js").JobStep} JobStep */
/** @typedef {import("./argus-file.js").JobTemplate} JobTemplate */
/**
 * @typedef {"pending"|"starting"|"running"|"waiting"|"done"|"needs-you"|"failed"|"stopped"} StepState
 * @typedef {{state: StepState, terminal: string|null, tab: string, folder: string|null, branch: string|null, startedAt: number|null, endedAt: number|null, checkedTurn: number, note: string|null, attempt: number, named: boolean}} StepRun
 *   `attempt` counts the retries; the terminal of an attempt carries it as a label. `named`: the engine named the step's tab.
 * @typedef {{folder: string, note: string}} Kept A worktree that clean up kept, with the reason.
 * @typedef {{addresses: string[], until: number}} Cleaning A clean up that waits for the ended agents to stop: their addresses and the time to give up.
 * @typedef {{id: string, name: string, template: JobTemplate, text: string, folder: string, base: string|null, space: string, createdAt: number, paused: boolean, stopped: boolean, steps: Record<string, StepRun>, kept: Kept[], cleaning: Cleaning|null, named: boolean}} Job
 * @typedef {{present: boolean, status: string|null, turn: number}} Seen
 */

const STATES = ["pending", "starting", "running", "waiting", "done", "needs-you", "failed", "stopped"];
/** The folder in a step folder that holds the results and inputs of each job. */
export const JOB_DIR = ".argus-job";
const MAX_NAME = 60;
const NO_RESULT = "Stopped without a result";
/** The note of a step whose result file is over 1 MiB, which `readTextFile` cannot read. */
export const TOO_BIG = "The result is over 1 MiB.";

/**
 * True when a read error says the file is over 1 MiB.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isTooBigError(error) {
  const text = error instanceof Error ? error.message : String(error);
  return text.includes("exceeds 1 MiB");
}
/** The note of a step whose agent waits for the person, for example at a permission or folder trust prompt. */
export const BLOCKED_NOTE = "The agent waits for your answer";
// Herdr lists a new terminal a moment after `hc run` returns, so a step's terminal counts as gone only after this time.
const GONE_GRACE_MS = 15_000;

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * A new job from a template. The job keeps a copy of the template, so a later change in `argus.json` does not change it.
 * @param {{id: string, template: JobTemplate, text: string, folder: string, base: string|null, now: number, ids: (prefix: "sp"|"tb") => string}} options
 * @returns {Job}
 */
export function newJob({ id, template, text, folder, base, now, ids }) {
  const copy = JSON.parse(JSON.stringify(template));
  const space = ids("sp");
  const steps = {};
  for (const step of copy.steps) {
    steps[step.id] = { state: "pending", terminal: null, tab: ids("tb"), folder: null, branch: null, startedAt: null, endedAt: null, checkedTurn: 0, note: null, attempt: 0, named: false };
  }
  const first = text.trim().split("\n")[0].trim();
  return { id, name: cut(first, MAX_NAME), template: copy, text, folder, base, space, createdAt: now, paused: false, stopped: false, steps, kept: [], cleaning: null, named: false };
}

/**
 * The state of the whole job, for the board.
 * @param {Job} job
 * @returns {"running"|"paused"|"waiting"|"needs-you"|"done"|"stopped"}
 */
export function jobState(job) {
  if (job.stopped) return "stopped";
  const states = Object.values(job.steps).map((run) => run.state);
  if (states.every((state) => state === "done")) return "done";
  // A stopped step of a job that runs again needs a retry or Mark done.
  if (states.some((state) => state === "needs-you" || state === "failed" || state === "stopped")) return "needs-you";
  if (states.includes("waiting")) return "waiting";
  return job.paused ? "paused" : "running";
}

/**
 * A short name of the job for its branches: the slug of its name and the start of its id.
 * @param {{id: string, name: string}} job
 * @returns {string}
 */
export function jobSlug(job) {
  const slug = titleSlug(job.name);
  const short = job.id.slice(0, 6);
  return slug === "" ? short : `${slug}-${short}`;
}

/**
 * The branch of a worktree step.
 * @param {{id: string, name: string}} job
 * @param {string} stepId
 * @returns {string}
 */
export function branchFor(job, stepId) {
  return `argus-job/${jobSlug(job)}/${stepId}`;
}

/** The folder of a job in a step folder. */
export function jobFolderPath(folder, jobId) {
  return `${folder}/${JOB_DIR}/${jobId}`;
}

/** The result file of a step in its folder. */
export function resultPath(folder, jobId, stepId) {
  return `${jobFolderPath(folder, jobId)}/${stepId}.md`;
}

/** The copy of an earlier step's result in the folder of a later step. */
export function inputPath(folder, jobId, stepId) {
  return `${jobFolderPath(folder, jobId)}/inputs/${stepId}.md`;
}

/** The last line of a finished result file. */
export function doneMarker(jobId, stepId) {
  return `DONE::${jobId}/${stepId}`;
}

/**
 * True when the last non-empty line of a result is the done marker of this job and step.
 * @param {string|null} text
 * @param {string} jobId
 * @param {string} stepId
 * @returns {boolean}
 */
export function isDoneText(text, jobId, stepId) {
  if (typeof text !== "string") return false;
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return lines.length > 0 && lines[lines.length - 1] === doneMarker(jobId, stepId);
}

/**
 * The first message of a step's agent.
 * @param {Job} job
 * @param {JobStep} step
 * @param {{inputs: string[], branch: string|null, branches: {step: string, branch: string}[]}} options `inputs`: the ids of the earlier steps whose results the step gets.
 *   `branch`: the step's own branch. `branches`: the branches of the earlier worktree steps.
 * @returns {string}
 */
export function stepMessage(job, step, { inputs, branch, branches }) {
  const parts = [`Job: ${job.text.trim()}`, `Your step (${step.id}): ${step.instruction}`];
  if (inputs.length > 0) {
    const list = inputs.map((id) => `- ${JOB_DIR}/${job.id}/inputs/${id}.md`).join("\n");
    parts.push(`Read these files first, the results of the steps before yours:\n${list}`);
  }
  if (branches.length > 0) {
    const list = branches.map((entry) => `- ${entry.step}: ${entry.branch}`).join("\n");
    parts.push(`The work of the steps before yours is on these branches:\n${list}`);
  }
  if (branch !== null) parts.push(`Work on branch ${branch}. Commit your work on this branch before you write your result.`);
  parts.push(`When you finish, write your result to ${JOB_DIR}/${job.id}/${step.id}.md. End the file with the line ${doneMarker(job.id, step.id)}.`);
  return parts.join("\n\n");
}

/**
 * The steps that can start now, in template order: pending, with every `after` step done.
 * @param {Job} job
 * @returns {string[]}
 */
export function startable(job) {
  if (job.paused || job.stopped) return [];
  return job.template.steps
    .filter((step) => job.steps[step.id].state === "pending" && step.after.every((id) => job.steps[id].state === "done"))
    .map((step) => step.id);
}

const withRun = (job, stepId, change) => ({ ...job, steps: { ...job.steps, [stepId]: { ...job.steps[stepId], ...change } } });

// A step that stopped without its result: it is read again after the agent's next turn.
const awaitsAnswer = (run) => run.state === "needs-you" && run.note === NO_RESULT && run.terminal !== null;

/**
 * True when the step's agent waits for the person. The step goes on running after the answer.
 * @param {StepRun} run
 * @returns {boolean}
 */
export function agentBlocked(run) {
  return run.state === "needs-you" && run.note === BLOCKED_NOTE && run.terminal !== null;
}

/**
 * Compares the running steps with their terminals. Returns the steps whose result file must be read:
 * a step whose agent finished a new turn, and a step whose terminal is gone, because an agent can write its result and exit.
 * A step that stopped without its result is read again after its next turn. Starting steps belong to the runner.
 * A step whose agent is blocked (it waits for the person) is set to needs-you, and set to running again when the agent goes on.
 * A step with no entry in `seen` is skipped: the engine adds `present: false` only after the terminal was missing on several ticks.
 * @param {Job} job
 * @param {Record<string, Seen>} seen The terminal of each step, by step id.
 * @param {number} now
 * @returns {{job: Job, reads: {step: string, gone: boolean}[]}}
 */
export function observe(job, seen, now) {
  const reads = [];
  let next = job;
  for (const step of job.template.steps) {
    let run = job.steps[step.id];
    if (run.state !== "running" && !awaitsAnswer(run) && !agentBlocked(run)) continue;
    const terminal = seen[step.id];
    if (terminal === undefined) continue;
    const blocked = terminal.present && terminal.status === "blocked";
    if (blocked) {
      if (!agentBlocked(run)) next = withRun(next, step.id, { state: "needs-you", note: BLOCKED_NOTE });
      continue;
    }
    if (agentBlocked(run)) {
      next = withRun(next, step.id, { state: "running", endedAt: null, note: null });
      run = next.steps[step.id];
    }
    if (!terminal.present) {
      const fresh = run.startedAt !== null && now - run.startedAt < GONE_GRACE_MS;
      if (run.state === "running" && !fresh) reads.push({ step: step.id, gone: true });
      continue;
    }
    const stopped = terminal.status === "done" || terminal.status === "idle";
    if (stopped && terminal.turn >= 1 && terminal.turn > run.checkedTurn) {
      reads.push({ step: step.id, gone: false });
      next = withRun(next, step.id, { checkedTurn: terminal.turn });
    }
  }
  return { job: next, reads };
}

/**
 * Ends a step that `observe` asked to read, from its result file.
 * @param {Job} job
 * @param {string} stepId
 * @param {string|null} resultText
 * @param {boolean} gone True when the step's terminal is gone.
 * @param {number} now
 * @returns {Job}
 */
export function settle(job, stepId, resultText, gone, now) {
  const step = job.template.steps.find((entry) => entry.id === stepId);
  if (isDoneText(resultText, job.id, stepId)) return withRun(job, stepId, { state: step.wait ? "waiting" : "done", endedAt: now, note: null });
  if (job.steps[stepId].state !== "running") return job;
  if (gone) return withRun(job, stepId, { state: "failed", endedAt: now, note: "The agent is gone" });
  return withRun(job, stepId, { state: "needs-you", endedAt: now, note: NO_RESULT });
}

/**
 * Sets a running step to needs-you when its result file could not be read.
 * @param {Job} job
 * @param {string} stepId
 * @param {string} note
 * @param {number} now
 * @returns {Job}
 */
export function readFailed(job, stepId, note, now) {
  return job.steps[stepId]?.state === "running" ? withRun(job, stepId, { state: "needs-you", endedAt: now, note }) : job;
}

/** Sends a waiting step on: the steps after it can start. */
export function send(job, stepId, now) {
  return job.steps[stepId]?.state === "waiting" ? withRun(job, stepId, { state: "done" }) : job;
}

/** Stops new starts and hand-offs. Running agents keep running. */
export function pause(job, now) {
  return job.stopped || job.paused ? job : { ...job, paused: true };
}

/** Allows new starts and hand-offs again. */
export function resume(job, now) {
  return job.paused ? { ...job, paused: false } : job;
}

/** Ends the job. Its running, starting and blocked steps are stopped; the runner ends their terminals. */
export function stop(job, now) {
  if (job.stopped) return job;
  let next = { ...job, stopped: true };
  for (const [id, run] of Object.entries(job.steps)) {
    if (run.state === "running" || run.state === "starting" || agentBlocked(run)) next = withRun(next, id, { state: "stopped", endedAt: now, note: null });
  }
  return next;
}

/** Starts a step again with a new agent. A worktree step keeps its folder and branch. After a clean up, no step starts again. */
export function retry(job, stepId, now) {
  const state = job.steps[stepId]?.state;
  if (state !== "needs-you" && state !== "failed" && state !== "stopped") return job;
  // Clean up removed the worktrees and the result files that a new attempt needs.
  if (job.kept.length > 0) return job;
  const attempt = job.steps[stepId].attempt + 1;
  return { ...withRun(job, stepId, { state: "pending", terminal: null, startedAt: null, endedAt: null, checkedTurn: 0, note: null, attempt }), stopped: false };
}

/** Accepts a step as it is. It writes no result, so the next steps get no input from it. The engine ends the step's agent (see `applyAction`). */
export function markDone(job, stepId, now) {
  const state = job.steps[stepId]?.state;
  if (state !== "needs-you" && state !== "failed") return job;
  return withRun(job, stepId, { state: "done", endedAt: now, note: "Marked done" });
}

const isText = (value) => typeof value === "string";
const isTextOrNull = (value) => value === null || typeof value === "string";
const isNumberOrNull = (value) => value === null || Number.isFinite(value);

function normalizeStep(raw) {
  if (!isObject(raw) || !isText(raw.id) || !JOB_ID.test(raw.id) || !isText(raw.instruction) || !isText(raw.agent) || !isTextOrNull(raw.account)) return null;
  if (!Array.isArray(raw.after) || !raw.after.every(isText) || typeof raw.wait !== "boolean" || typeof raw.worktree !== "boolean") return null;
  return { id: raw.id, instruction: raw.instruction, agent: raw.agent, account: raw.account, after: [...raw.after], wait: raw.wait, worktree: raw.worktree };
}

/**
 * The template of a job or a new-job action, or null when it is bad: a step id must be a short name (`JOB_ID`),
 * no two steps share an id, and each `after` id names a step.
 * @param {unknown} raw
 * @returns {JobTemplate|null}
 */
export function normalizeTemplate(raw) {
  if (!isObject(raw) || !isText(raw.name) || !Array.isArray(raw.steps)) return null;
  const steps = raw.steps.map(normalizeStep);
  if (steps.length === 0 || steps.includes(null)) return null;
  const ids = new Set(steps.map((step) => step.id));
  if (ids.size !== steps.length) return null;
  if (!steps.every((step) => step.after.every((id) => ids.has(id)))) return null;
  return { name: raw.name, steps };
}

function normalizeRun(raw) {
  if (!isObject(raw) || !STATES.includes(raw.state) || !isText(raw.tab)) return null;
  if (!isTextOrNull(raw.terminal) || !isTextOrNull(raw.folder) || !isTextOrNull(raw.branch) || !isTextOrNull(raw.note)) return null;
  if (!isNumberOrNull(raw.startedAt) || !isNumberOrNull(raw.endedAt) || !Number.isFinite(raw.checkedTurn)) return null;
  const { state, terminal, tab, folder, branch, startedAt, endedAt, checkedTurn, note } = raw;
  // Jobs saved before these fields existed get their first values.
  const attempt = Number.isInteger(raw.attempt) && raw.attempt >= 0 ? raw.attempt : 0;
  return { state, terminal, tab, folder, branch, startedAt, endedAt, checkedTurn, note, attempt, named: raw.named === true };
}

function normalizeJob(id, raw) {
  if (!isObject(raw) || raw.id !== id || !isText(raw.name) || !isText(raw.text) || !isText(raw.folder) || !raw.folder.startsWith("/") || !isText(raw.space)) return null;
  if (!isTextOrNull(raw.base) || !Number.isFinite(raw.createdAt) || typeof raw.paused !== "boolean" || typeof raw.stopped !== "boolean") return null;
  const template = normalizeTemplate(raw.template);
  if (template === null || !isObject(raw.steps)) return null;
  const runs = {};
  for (const step of template.steps) {
    const run = normalizeRun(raw.steps[step.id]);
    if (run === null) return null;
    runs[step.id] = run;
  }
  const { name, text, folder, base, space, createdAt, paused, stopped } = raw;
  const kept = Array.isArray(raw.kept) ? raw.kept.filter((entry) => isObject(entry) && isText(entry.folder) && isText(entry.note)).map(({ folder: at, note }) => ({ folder: at, note })) : [];
  const cleaning = isObject(raw.cleaning) && Array.isArray(raw.cleaning.addresses) && raw.cleaning.addresses.every(isText) && Number.isFinite(raw.cleaning.until) ? { addresses: [...raw.cleaning.addresses], until: raw.cleaning.until } : null;
  return { id, name, template, text, folder, base, space, createdAt, paused, stopped, steps: runs, kept, cleaning, named: raw.named === true };
}

/**
 * The jobs in shared state. A job with a bad field or a bad step is dropped; step runs that the template does not name are dropped.
 * @param {unknown} value
 * @returns {Record<string, Job>}
 */
export function normalizeJobs(value) {
  if (!isObject(value)) return {};
  const jobs = {};
  for (const [id, raw] of Object.entries(value)) {
    const job = normalizeJob(id, raw);
    if (job !== null) jobs[id] = job;
  }
  return jobs;
}
