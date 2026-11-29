// What the Jobs panel shows: its sections, the text of each step, the buttons that fit, and the
// queue of actions that the panel sends to the engine. No Herdr imports, so Node can test it.

import { jobState, newJob, send, pause, resume, stop, retry, markDone } from "./job.js";
import { duration } from "./duration.js";

/** @typedef {import("./job.js").Job} Job */
/** @typedef {import("./job.js").StepRun} StepRun */
/**
 * An action of the person, from the panel to the engine.
 * @typedef {{id: string, type: string, job?: string, step?: string, template?: object, text?: string, folder?: string, base?: string|null}} Action
 */

const STEP_ACTIONS = ["send", "retry", "markDone"];
const JOB_ACTIONS = ["pause", "resume", "stop", "cleanUp"];

/**
 * The jobs of each section, newest first: Needs you (a step waits for the person or needs them), Running (also paused), Done (also stopped).
 * @param {Record<string, Job>} jobs
 * @param {number} now
 * @returns {{needs: Job[], running: Job[], done: Job[]}}
 */
export function sections(jobs, now) {
  const out = { needs: [], running: [], done: [] };
  const sorted = Object.values(jobs).sort((a, b) => b.createdAt - a.createdAt);
  for (const job of sorted) {
    const state = jobState(job);
    if (state === "waiting" || state === "needs-you") out.needs.push(job);
    else if (state === "done" || state === "stopped") out.done.push(job);
    else out.running.push(job);
  }
  return out;
}

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

/**
 * The text of a step on its line: its state, with the time it works or the steps it waits for.
 * @param {StepRun} run
 * @param {Job} job
 * @param {string} stepId
 * @param {number} now
 * @returns {string}
 */
export function stepLabel(run, job, stepId, now) {
  switch (run.state) {
    case "pending": {
      const step = job.template.steps.find((entry) => entry.id === stepId);
      const open = (step?.after ?? []).filter((id) => job.steps[id]?.state !== "done");
      return open.length > 0 ? `waits for ${open.join(", ")}` : "pending";
    }
    case "starting":
      return "starting";
    case "running":
      return `working · ${duration(now - (run.startedAt ?? now))}`;
    case "waiting":
      return "waits for you";
    case "done":
      return run.note ? lowerFirst(run.note) : "done";
    case "needs-you":
      return run.note ? lowerFirst(run.note) : "needs you";
    case "failed":
      return run.note ? `failed: ${run.note}` : "failed";
    case "stopped":
      return "stopped";
    default:
      return run.state;
  }
}

/**
 * The buttons of a step: Open (its terminal), Open result, Send, Retry step and Mark done, when each fits.
 * @param {Job} job
 * @param {string} stepId
 * @returns {("open"|"result"|"send"|"retry"|"markDone")[]}
 */
export function actionsFor(job, stepId) {
  const run = job.steps[stepId];
  const out = [];
  if (run.terminal !== null) out.push("open");
  if (["waiting", "done", "needs-you"].includes(run.state) && run.terminal !== null) out.push("result");
  if (run.state === "waiting") out.push("send");
  if (["needs-you", "failed", "stopped"].includes(run.state)) out.push("retry");
  if (["needs-you", "failed"].includes(run.state)) out.push("markDone");
  return out;
}

/**
 * The buttons of a job: Pause or Resume and Stop job while it runs; Clean up when it is done or stopped.
 * @param {Job} job
 * @returns {("pause"|"resume"|"stop"|"cleanUp")[]}
 */
export function jobActions(job) {
  const state = jobState(job);
  if (state === "done" || state === "stopped") return ["cleanUp"];
  return [job.paused ? "resume" : "pause", "stop"];
}

const isText = (value) => typeof value === "string";

function isAction(value) {
  if (typeof value !== "object" || value === null || !isText(value.id) || !isText(value.type)) return false;
  if (value.type === "new") {
    const base = value.base === null || value.base === undefined || isText(value.base);
    return typeof value.template === "object" && value.template !== null && isText(value.text) && isText(value.folder) && base;
  }
  if (!isText(value.job)) return false;
  if (STEP_ACTIONS.includes(value.type)) return isText(value.step);
  return JOB_ACTIONS.includes(value.type);
}

/**
 * The actions in shared state, in order. Bad entries are left out.
 * @param {unknown} value
 * @returns {Action[]}
 */
export function readActions(value) {
  return Array.isArray(value) ? value.filter(isAction) : [];
}

/**
 * The queue with one more action.
 * @param {unknown} value The queue in shared state.
 * @param {Action} action
 * @returns {Action[]}
 */
export function queueAction(value, action) {
  return [...readActions(value), action];
}

const ACTIONS = { send, pause, resume, retry, markDone };

/**
 * Applies one action of the person to the jobs. Returns the terminals that Stop job ends and the job that Clean up removes;
 * the engine runs both.
 * @param {Record<string, Job>} jobs
 * @param {Action} action
 * @param {number} now
 * @param {{jobId: string, ids: (prefix: "sp"|"tb") => string} | null} fresh The ids of a new job.
 * @returns {{jobs: Record<string, Job>, kill: {job: string, step: string, terminal: string}[], cleanUp: string|null}}
 */
export function applyAction(jobs, action, now, fresh) {
  const none = { jobs, kill: [], cleanUp: null };
  if (action.type === "new") {
    if (fresh === null) return none;
    const job = newJob({ id: fresh.jobId, template: action.template, text: action.text, folder: action.folder, base: action.base ?? null, now, ids: fresh.ids });
    return { ...none, jobs: { ...jobs, [job.id]: job } };
  }
  const job = jobs[action.job];
  if (job === undefined) return none;
  switch (action.type) {
    case "stop": {
      const kill = Object.entries(job.steps)
        .filter(([, run]) => (run.state === "running" || run.state === "starting") && run.terminal !== null)
        .map(([step, run]) => ({ job: job.id, step, terminal: run.terminal }));
      return { ...none, jobs: { ...jobs, [job.id]: stop(job, now) }, kill };
    }
    case "cleanUp": {
      const state = jobState(job);
      return { ...none, cleanUp: state === "done" || state === "stopped" ? job.id : null };
    }
    default: {
      const apply = ACTIONS[action.type];
      if (apply === undefined) return none;
      const next = STEP_ACTIONS.includes(action.type) ? apply(job, action.step, now) : apply(job, now);
      return { ...none, jobs: { ...jobs, [job.id]: next } };
    }
  }
}
