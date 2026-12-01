// Starts, reads, ends and cleans up the steps of a job. Every Herdr call comes in through
// `io`, so Node can test it with fakes.

import { JOB_DIR, branchFor, inputPath, jobFolderPath, resultPath, stepMessage } from "./job.js";
import { adopt, argvFor, commonDirArgs, excludeText, parseRun, removeRefused, runArgs, worktreeAddArgs, worktreeCheckoutArgs, worktreeRemoveArgs } from "./launch.js";
import { findWorktree, gitError, tipArgs, worktreeListArgs, worktreePath, worktreeRoot } from "./worktree.js";

/** @typedef {import("./job.js").Job} Job */
/** @typedef {import("./agent-choices.js").Choice} Choice */
/** @typedef {{code: number, stdout: string, stderr: string}} Reply */
/**
 * @typedef {{
 *   exec: (command: string, args: string[], options?: {cwd?: string, timeout?: number}) => Promise<Reply>,
 *   hc: (args: string[]) => Promise<Reply>,
 *   readTextFile: (path: string) => Promise<string|null>,
 *   writeTextFile: (path: string, text: string, expected: string|null) => Promise<null>,
 *   run: (name: string, args: Record<string, unknown>) => null,
 *   terminals: () => any[],
 *   home: string,
 *   appHome: string,
 *   now: () => number,
 *   beat?: () => void,
 * }} RunnerIO
 * `beat` runs between the slow calls of a start, so the engine can renew its lock.
 */

/** The time limit of each git and file command of a job. */
export const GIT_TIMEOUT = 30_000;
const PLAIN_ID = /^[a-z0-9][a-z0-9-]*$/;

// The first line that a command printed on stderr, or its exit code.
const commandError = (command, reply) => {
  const line = String(reply.stderr ?? "").split("\n").map((entry) => entry.trim()).find((entry) => entry !== "");
  return line ?? `${command} exited with ${reply.code}`;
};

const withRun = (job, stepId, change) => ({ ...job, steps: { ...job.steps, [stepId]: { ...job.steps[stepId], ...change } } });

/**
 * @param {RunnerIO} io
 */
export function createRunner(io) {
  const beat = () => io.beat?.();
  const git = async (args, cwd) => {
    const reply = await io.exec("git", args, { cwd, timeout: GIT_TIMEOUT });
    beat();
    return reply;
  };
  const mkdir = (path) => io.exec("mkdir", ["-p", path], { timeout: GIT_TIMEOUT });

  // Writes a file over what it holds now.
  const replace = async (path, text) => {
    const current = await io.readTextFile(path);
    if (current !== text) await io.writeTextFile(path, text, current);
  };

  // The folder and branch of a step: the job folder, or for a worktree step its own worktree.
  const placeOf = async (job, stepId, worktree) => {
    const run = job.steps[stepId];
    if (!worktree) return { folder: job.folder, branch: null, fresh: false };
    const branch = run.branch ?? branchFor(job, stepId);
    if (run.folder !== null) return { folder: run.folder, branch, fresh: false };
    const root = worktreeRoot(await io.readTextFile(`${io.appHome}/settings.json`), io.home);
    if ("error" in root) return { error: root.error };
    // A worktree that a start made before Herdr closed is used again. The branch names it, and git lists its real path.
    const list = await git(worktreeListArgs(), job.folder);
    const made = list.code === 0 ? findWorktree(list.stdout, branch).path : null;
    if (made !== null) return { folder: made, branch, fresh: false };
    // The folder is named after the origin repo, else the job folder's name.
    const origin = await git(["remote", "get-url", "origin"], job.folder);
    const remote = origin.code === 0 && origin.stdout.trim() !== "" ? origin.stdout.trim() : null;
    return { folder: worktreePath(root.root, job.folder, branch, remote), branch, fresh: true };
  };

  // Puts `.argus-job/` in git's shared exclude file, so no worktree shows the job files as changes.
  const excludeJobFiles = async (folder) => {
    const reply = await git(commonDirArgs(), folder);
    // A folder outside git has no exclude file.
    if (reply.code !== 0) return;
    const dir = reply.stdout.trim();
    const common = dir.startsWith("/") ? dir : `${folder}/${dir}`;
    const path = `${common}/info/exclude`;
    const current = await io.readTextFile(path);
    const text = excludeText(current);
    if (text === null) return;
    await mkdir(`${common}/info`);
    await io.writeTextFile(path, text, current);
  };

  // The branches of the earlier worktree steps.
  const branchesBefore = (job, step) =>
    step.after.filter((id) => job.steps[id].branch !== null).map((id) => ({ step: id, branch: job.steps[id].branch }));

  // Copies the results of the earlier steps into the step's inputs. A step with no result file gives no input.
  const writeInputs = async (job, step, folder) => {
    await mkdir(`${jobFolderPath(folder, job.id)}/inputs`);
    const inputs = [];
    for (const id of step.after) {
      const text = await io.readTextFile(resultPath(job.steps[id].folder ?? job.folder, job.id, id));
      if (text === null) continue;
      await replace(inputPath(folder, job.id, id), text);
      inputs.push(id);
    }
    return inputs;
  };


  return {
    /**
     * Starts a step that the engine set to `starting`. A terminal that the step already started is adopted.
     * Returns the job with the step `running`, or `failed` with a note.
     * @param {Job} job
     * @param {string} stepId
     * @param {Choice[]} choices
     * @returns {Promise<Job>}
     */
    async startStep(job, stepId, choices) {
      const step = job.template.steps.find((entry) => entry.id === stepId);
      const attempt = job.steps[stepId].attempt;
      // The job as known so far: once the worktree exists, a failure keeps its folder and branch.
      let known = job;
      const failed = (note) => withRun(known, stepId, { state: "failed", endedAt: io.now(), note });

      const found = adopt(io.terminals(), job.id, stepId, attempt);
      const run = job.steps[stepId];
      if (found !== null && (!step.worktree || run.folder !== null)) {
        return withRun(job, stepId, { state: "running", terminal: found, folder: run.folder ?? job.folder, startedAt: run.startedAt ?? io.now(), endedAt: null, note: null });
      }

      try {
        const place = await placeOf(job, stepId, step.worktree);
        if ("error" in place) return failed(place.error);
        const { folder, branch } = place;
        const running = (terminal) => withRun(known, stepId, { state: "running", terminal, folder, branch, startedAt: run.startedAt ?? io.now(), endedAt: null, note: null });
        if (found !== null) return running(found);

        const argv = argvFor(step, choices, io.home);
        if (argv === null) return failed(`No installed agent ${step.agent}`);
        if (place.fresh) {
          // A start can fail after git made the branch. No worktree holds that branch, so the worktree is added on it.
          const branchExists = (await git(tipArgs(branch), job.folder)).code === 0;
          if (!branchExists && job.base === null) return failed("The job folder is not a git repository");
          const args = branchExists ? worktreeCheckoutArgs(folder, branch) : worktreeAddArgs(folder, branch, job.base);
          const added = await git(args, job.folder);
          if (added.code !== 0) return failed(gitError(added));
        }
        known = withRun(job, stepId, { folder, branch });
        await excludeJobFiles(folder);
        // A retried step starts with no result file, so the old one cannot finish the new attempt.
        const cleared = await io.exec("rm", ["-f", "--", resultPath(folder, job.id, stepId)], { timeout: GIT_TIMEOUT });
        if (cleared.code !== 0) return failed(`Could not remove the old result (${commandError("rm", cleared)})`);
        const inputs = await writeInputs(job, step, folder);
        beat();
        const message = stepMessage(job, step, { inputs, branch, branches: branchesBefore(job, step) });
        const reply = await io.hc(runArgs({ job, stepId, tab: run.tab, folder, argv, message, attempt }));
        const started = parseRun(reply);
        if ("error" in started) return failed(started.error);
        return withRun(running(started.address), stepId, { startedAt: io.now(), checkedTurn: 0 });
      } catch (error) {
        return failed(error instanceof Error ? error.message : String(error));
      }
    },

    /**
     * The result file of a step, or null.
     * @param {Job} job
     * @param {string} stepId
     * @returns {Promise<string|null>}
     */
    readResult(job, stepId) {
      return io.readTextFile(resultPath(job.steps[stepId].folder ?? job.folder, job.id, stepId));
    },

    /**
     * Ends the terminal of a step. A starting step has no terminal yet after a restart, so its attempt's labeled terminal is ended.
     * Returns the address it ended, or null when it found none.
     * @param {Job} job
     * @param {string} stepId
     * @returns {string|null}
     */
    killStep(job, stepId) {
      const run = job.steps[stepId];
      const terminal = run.terminal ?? (run.state === "starting" ? adopt(io.terminals(), job.id, stepId, run.attempt) : null);
      if (terminal !== null) io.run("terminal.kill", { terminal });
      return terminal;
    },

    /**
     * Removes the worktrees of a job (git keeps one with changes) and the job's files in the job folder and in each removed worktree.
     * Branches stay.
     * @param {Job} job
     * @returns {Promise<{removed: string[], kept: {folder: string, note: string}[]}>}
     */
    async cleanUp(job) {
      if (!PLAIN_ID.test(job.id)) throw new Error(`${job.id} is not a plain job id`);
      if (!job.folder.startsWith("/")) throw new Error(`${job.folder} is not an absolute folder`);
      const removed = [];
      const kept = [];
      for (const step of job.template.steps) {
        const folder = job.steps[step.id].folder;
        if (!step.worktree || folder === null || folder === job.folder) continue;
        const note = removeRefused(await git(worktreeRemoveArgs(folder), job.folder));
        if (note === null) removed.push(folder);
        else kept.push({ folder, note });
      }
      // A folder whose job files stay is kept, so the board still shows it.
      const left = [];
      for (const folder of [job.folder, ...removed]) {
        const path = jobFolderPath(folder, job.id);
        const reply = await io.exec("rm", ["-rf", "--", path]);
        if (reply.code === 0) continue;
        left.push(folder);
        kept.push({ folder, note: `Could not remove ${JOB_DIR}/${job.id} (${commandError("rm", reply)})` });
      }
      return { removed: removed.filter((folder) => !left.includes(folder)), kept };
    },
  };
}
