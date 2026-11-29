// Starts, reads, ends and cleans up the steps of a job. Every Herdr call comes in through
// `io`, so Node can test it with fakes.

import { branchFor, inputPath, jobFolderPath, resultPath, stepMessage } from "./job.js";
import { adopt, argvFor, commonDirArgs, excludeText, parseRun, removeRefused, runArgs, worktreeAddArgs, worktreeRemoveArgs } from "./launch.js";
import { gitError, worktreePath, worktreeRoot } from "./worktree.js";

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
 * }} RunnerIO
 */

const GIT_TIMEOUT = 30_000;
const PLAIN_ID = /^[a-z0-9][a-z0-9-]*$/;

const withRun = (job, stepId, change) => ({ ...job, steps: { ...job.steps, [stepId]: { ...job.steps[stepId], ...change } } });

/**
 * @param {RunnerIO} io
 */
export function createRunner(io) {
  const git = (args, cwd) => io.exec("git", args, { cwd, timeout: GIT_TIMEOUT });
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
    return { folder: worktreePath(root.root, job.folder, branch), branch, fresh: true };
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

  const named = (job, stepId) => {
    const first = Object.entries(job.steps).every(([id, run]) => id === stepId || run.startedAt === null);
    if (first) io.run("space.rename", { id: job.space, name: job.name });
    io.run("tab.rename", { id: job.steps[stepId].tab, name: stepId });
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
      const failed = (note) => withRun(job, stepId, { state: "failed", endedAt: io.now(), note });
      const place = await placeOf(job, stepId, step.worktree);
      if ("error" in place) return failed(place.error);
      const { folder, branch } = place;
      const running = (terminal) => withRun(job, stepId, { state: "running", terminal, folder, branch, startedAt: job.steps[stepId].startedAt ?? io.now(), endedAt: null, note: null });

      const found = adopt(io.terminals(), job.id, stepId);
      if (found !== null) return running(found);

      const argv = argvFor(step, choices, io.home);
      if (argv === null) return failed(`No installed agent ${step.agent}`);
      try {
        if (place.fresh) {
          if (job.base === null) return failed("The job folder is not a git repository");
          const added = await git(worktreeAddArgs(folder, branch, job.base), job.folder);
          if (added.code !== 0) return failed(gitError(added));
        }
        await excludeJobFiles(folder);
        const inputs = await writeInputs(job, step, folder);
        const message = stepMessage(job, step, { inputs, branch });
        const reply = await io.hc(runArgs({ job, stepId, tab: job.steps[stepId].tab, folder, argv, message }));
        const started = parseRun(reply);
        if ("error" in started) return failed(started.error);
        named(job, stepId);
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
     * Ends the terminal of a step.
     * @param {Job} job
     * @param {string} stepId
     */
    killStep(job, stepId) {
      const terminal = job.steps[stepId].terminal;
      if (terminal !== null) io.run("terminal.kill", { terminal });
    },

    /**
     * Removes the worktrees of a job (git keeps one with changes) and the job's files in the job folder and in each removed worktree.
     * Branches stay.
     * @param {Job} job
     * @returns {Promise<{removed: string[], kept: {folder: string, note: string}[]}>}
     */
    async cleanUp(job) {
      if (!PLAIN_ID.test(job.id)) throw new Error(`${job.id} is not a plain job id`);
      const removed = [];
      const kept = [];
      for (const step of job.template.steps) {
        const folder = job.steps[step.id].folder;
        if (!step.worktree || folder === null || folder === job.folder) continue;
        const note = removeRefused(await git(worktreeRemoveArgs(folder), job.folder));
        if (note === null) removed.push(folder);
        else kept.push({ folder, note });
      }
      for (const folder of [job.folder, ...removed]) {
        const path = jobFolderPath(folder, job.id);
        if (path.endsWith(`/.argus-job/${job.id}`)) await io.exec("rm", ["-rf", path]);
      }
      return { removed, kept };
    },
  };
}
