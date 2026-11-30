// The commands that start a step's agent and make its worktree, and the readers of their
// replies. No Herdr imports, so Node can test it.

import { expandHome } from "./paths.js";
import { gitError } from "./worktree.js";
import { JOB_DIR } from "./job.js";

/** @typedef {import("./job.js").Job} Job */
/** @typedef {import("./job.js").Seen} Seen */
/** @typedef {import("./argus-file.js").JobStep} JobStep */
/** @typedef {import("./agent-choices.js").Choice} Choice */
/** @typedef {{code: number, stdout: string, stderr: string}} Reply */

const EXCLUDE_LINE = `${JOB_DIR}/`;

/**
 * A new space or tab id: the prefix and 32 hex characters.
 * @param {"sp"|"tb"} prefix
 * @param {() => string} random For example `randomUUID`.
 * @returns {string}
 */
export function newId(prefix, random) {
  const hex = String(random()).toLowerCase().replace(/[^0-9a-f]/g, "");
  return `${prefix}${hex.padEnd(32, "0").slice(0, 32)}`;
}

/**
 * The `hc run` arguments that start a step's agent in the job's space and the step's tab.
 * The labels let a later tick find the terminal of this attempt again.
 * @param {{job: Job, stepId: string, tab: string, folder: string, argv: string[], message: string, attempt: number}} options
 * @returns {string[]}
 */
export function runArgs({ job, stepId, tab, folder, argv, message, attempt }) {
  return [
    "run", "--bg", "--json", "--keep", "--no-parent", "--no-notify",
    "--label", `herdr.space=${job.space}`,
    "--label", `herdr.tab=${tab}`,
    "--label", `argus.job=${job.id}`,
    "--label", `argus.step=${stepId}`,
    "--label", `argus.try=${attempt}`,
    "--cwd", folder,
    "--", ...argv, message,
  ];
}

/**
 * The terminal address from the reply of `hc run --json`, or the error.
 * @param {Reply} reply
 * @returns {{address: string} | {error: string}}
 */
export function parseRun(reply) {
  let data = null;
  try {
    data = JSON.parse(reply.stdout);
  } catch {
    data = null;
  }
  if (reply.code === 0 && typeof data?.address === "string") return { address: data.address };
  if (typeof data?.error === "string" && data.error.trim() !== "") return { error: data.error.trim() };
  if (reply.code === 0) return { error: "hc run gave no address" };
  const line = String(reply.stderr ?? "").split("\n").map((entry) => entry.trim()).find((entry) => entry !== "");
  return { error: line ?? `hc run exited with ${reply.code}` };
}

/**
 * The address of the terminal that this attempt of a step already started, found by its labels. The live agent comes first.
 * A terminal in any other state is adopted too, for example the shell that `--keep` left after the agent exited:
 * that agent can have written its result, so `observe` reads it and the step does not start again.
 * @param {any[]} terminals `terminals()`.
 * @param {string} jobId
 * @param {string} stepId
 * @param {number} attempt
 * @returns {string|null}
 */
export function adopt(terminals, jobId, stepId, attempt) {
  if (!Array.isArray(terminals)) return null;
  const labeled = terminals.filter(
    (entry) =>
      entry?.labels?.["argus.job"] === jobId &&
      entry.labels?.["argus.step"] === stepId &&
      entry.labels?.["argus.try"] === String(attempt),
  );
  const found = labeled.find((entry) => entry.state === "live" && entry.program?.shell !== true) ?? labeled[0];
  return found ? found.address : null;
}

/**
 * How a step's terminal looks to `observe`. A terminal that ended, or that `--keep` gave a shell after its agent exited, is not present.
 * @param {any[]} terminals `terminals()`.
 * @param {string} address
 * @returns {Seen}
 */
export function seenFor(terminals, address) {
  const found = Array.isArray(terminals) ? terminals.find((entry) => entry?.address === address) : undefined;
  if (!found) return { present: false, status: null, turn: 0 };
  const present = found.state === "live" && found.program?.shell !== true;
  const turn = Number.isFinite(found.turn) ? found.turn : 0;
  return { present, status: typeof found.status === "string" ? found.status : null, turn };
}

/**
 * The command of a step's agent: the choice whose id is the agent key, or for Claude Code its default account,
 * or with an `account`, the choice of that account folder. Null when no choice matches.
 * @param {JobStep} step
 * @param {Choice[]} choices From `agentChoices`.
 * @param {string} home
 * @returns {string[]|null}
 */
export function argvFor(step, choices, home) {
  const ids = step.account === null ? [step.agent, `${step.agent}:${expandHome("~/.claude", home)}`] : [`${step.agent}:${expandHome(step.account, home)}`];
  const choice = choices.find((entry) => ids.includes(entry.id));
  return choice ? [...choice.argv] : null;
}

/**
 * The text of git's `info/exclude` with the `.argus-job/` line, or null when the line is there.
 * @param {string|null} current
 * @returns {string|null}
 */
export function excludeText(current) {
  const text = current ?? "";
  if (text.split("\n").some((line) => line.trim() === EXCLUDE_LINE)) return null;
  const start = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  return `${start}${EXCLUDE_LINE}\n`;
}

/** Makes a worktree on a new branch from the job's base commit. */
export function worktreeAddArgs(path, branch, base) {
  return ["worktree", "add", "-b", branch, path, base];
}

/** Makes a worktree on a branch that exists already. */
export function worktreeCheckoutArgs(path, branch) {
  return ["worktree", "add", path, branch];
}

/** Removes a worktree. Git refuses when it has changes, so the work stays. */
export function worktreeRemoveArgs(path) {
  return ["worktree", "remove", path];
}

/** Prints the git folder that all worktrees share. */
export function commonDirArgs() {
  return ["rev-parse", "--git-common-dir"];
}

/** Prints the commit of the job's base. */
export function headArgs() {
  return ["rev-parse", "HEAD"];
}

/**
 * The note of a worktree removal: null when it worked or the worktree is gone already.
 * @param {Reply} reply
 * @returns {string|null}
 */
export function removeRefused(reply) {
  if (reply.code === 0) return null;
  if (String(reply.stderr ?? "").includes("is not a working tree")) return null;
  if (String(reply.stderr ?? "").includes("contains modified or untracked files")) return "Has uncommitted changes, kept";
  return gitError(reply);
}

/**
 * The renames still to do, once each: the space of each job after the job, and each step's tab after the step.
 * Herdr shows a new tab a moment after `hc run`, so a tab is named once it shows. The jobs come back with the names marked done,
 * so a name the person gives later stays, also after a restart.
 * @param {Record<string, Job>} jobs
 * @param {Set<string>} shownTabs The tab ids that Herdr shows now.
 * @returns {{commands: [string, Record<string, string>][], jobs: Record<string, Job>}}
 */
export function pendingNames(jobs, shownTabs) {
  const commands = [];
  let next = jobs;
  for (const job of Object.values(jobs)) {
    let current = job;
    for (const [stepId, run] of Object.entries(job.steps)) {
      if (run.terminal === null || run.named || !shownTabs.has(run.tab)) continue;
      if (!current.named) {
        commands.push(["space.rename", { id: job.space, name: job.name }]);
        current = { ...current, named: true };
      }
      commands.push(["tab.rename", { id: run.tab, name: stepId }]);
      current = { ...current, steps: { ...current.steps, [stepId]: { ...run, named: true } } };
    }
    if (current !== job) next = { ...next, [job.id]: current };
  }
  return { commands, jobs: next };
}
