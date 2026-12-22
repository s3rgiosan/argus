# Jobs

Runs one job with several agents. A template in `argus.json` lists the steps: what each agent does, which agent runs it, which steps come first, which steps run at the same time, and where the job stops for you. Jobs starts each step's agent, passes its result to the steps after it, and shows every job on a board. Panel on the right.

It needs no other mod and no task board. Overview shows a chip on the agents of a job when both are installed.

<img src="../../screenshots/jobs.png" alt="Jobs panel with one job whose plan step waits for you" width="376">

## What each part does

| Part | What it does |
|---|---|
| Jobs panel | One card per job under Needs you, Running or Done, with each step's state and actions. |
| New job | Dialog that starts a job from a template. |
| Result window | Shows a step's result file, to read and edit before you send it on. |

## A template

Add templates to `jobs.templates` in `argus.json` (Argus Settings). Argus ships none. An example with two build steps that run at the same time:

```json
{
  "jobs": {
    "templates": [
      {
        "name": "Plan, build, review",
        "steps": [
          { "id": "plan", "instruction": "Write a plan for the job. Do not change code.", "agent": "claude", "wait": true },
          { "id": "api", "instruction": "Build the API part of the plan.", "agent": "claude", "after": ["plan"], "worktree": true },
          { "id": "ui", "instruction": "Build the UI part of the plan.", "agent": "claude", "after": ["plan"], "worktree": true },
          { "id": "review", "instruction": "Review both branches and merge them into one.", "agent": "claude", "after": ["api", "ui"] }
        ]
      }
    ]
  }
}
```

- `name`: shown in New job. Each template needs its own name.
- `id`: a short name (`a-z`, `0-9`, `-`, up to 32), unique in the template. It names the step's tab, result file and branch.
- `instruction`: what the step's agent does. It gets the job text first.
- `agent`: an agent of Herdr's program list, for example `claude`, `codex` or `pi`, as Review with agent offers them.
- `account`: optional, a Claude Code account folder such as `~/.claude-work`. Without it, Claude Code runs as the default account.
- `after`: optional, the steps that must be done first. A step with no `after` starts when the job starts. Steps with the same `after` run at the same time.
- `wait`: optional. `true` stops the job after this step until you send it on.
- `worktree`: optional. `true` runs the step in its own git worktree, on the branch `argus-job/<job>/<step>` from the commit the job started on.

The Settings window refuses a template with two steps of the same id, an `after` that names no step, a cycle, or a key it does not know (so a typo such as `"waits"` cannot turn a stop off). New job warns when two steps can run at the same time in the job folder (neither has `worktree`), because both can edit the same files, and it refuses a step whose agent is not installed.

## A job

<img src="../../screenshots/jobs-new.png" alt="New job dialog with template, job text and folder" width="400">

- New job (panel header): pick a template, describe the job, and check the folder (the focused terminal's folder when it is on this machine; Change picks another). A template with a `worktree` step needs a git repository with a commit.
- Jobs makes one space per job and one tab per step, named after the step. A step's Open button shows the step's tab while its terminal has a pane.
- Each step's agent starts with one message: the job text, its instruction, the result files of the steps before it (copied into its folder), the branches of the worktree steps before it, its own branch for a worktree step, and where to write its result: `.argus-job/<job id>/<step>.md`, ending with the line `DONE::<job id>/<step>`. Jobs adds `.argus-job/` to git's `info/exclude`, so the files never show as changes.
- A step is done when its agent stops and its result file ends with that line. A `wait` step then waits for you: Open result shows the file, where you can edit it, and Send to … starts the next steps with the file as it is then. Other steps hand off by themselves.
- A step whose agent waits for you needs you, for example at a permission prompt or at Claude Code's folder trust prompt. The step says "the agent waits for your answer". Open its tab and answer; the step then runs on and hands off as usual. Retry step and Mark done work here too.
- A result file over 1 MiB cannot be read, so its step stops and needs you with the note "The result is over 1 MiB." Use Retry step or Mark done.
- A step whose agent stops without a result needs you: answer the agent in its tab and Jobs reads the file again after its next turn, or use Retry step or Mark done. Retry step ends the step's agent and starts a new one with the first message. Mark done ends the step's agent and passes the result file on as it is, when there is one. A step whose agent is gone before its result exists failed. The steps after a step that needs you or failed do not start; the other branches go on.
- Pause stops new starts and hand-offs; running agents go on. Stop job asks first, then ends every agent of the job.
- Clean up (on a done or stopped job) removes the job's worktrees with `git worktree remove`, which keeps a worktree with uncommitted changes (the card says so), and removes the job's `.argus-job` folders. A folder whose `.argus-job` files cannot be removed is kept too, with the error on the card. Branches and the job's space stay. Clean up first ends the job's agents that are still open in their tabs, and removes the folders once Herdr shows them ended. When an agent has not ended after 10 seconds, Clean up removes nothing and the card says so; use Clean up again. When a worktree was kept, Remove from board drops the job and leaves its folders. After Clean up, Retry step is gone.

### The result window

<img src="../../screenshots/jobs-result.png" alt="Result window with the plan step's file" width="640">

Open result on a step opens its file here. Save writes your edits, and refuses when the file changed on disk. Reload reads the file again; with unsaved edits, the first click asks and the second drops them. The steps after it get the file as it is when you send it on.

### Prompts and trust

Agents run with their normal permission mode. Their prompts show in their tabs and in Overview, where you answer them. In Claude Code's default mode, each step asks once before it writes its result file; in "accept edits" mode it does not ask.

A new folder may ask you to trust it. Claude Code asks once per folder and per account (each `CLAUDE_CONFIG_DIR` keeps its own answers). In a git repository the answer covers the whole repository, and a worktree counts as its main repository, so a worktree step of a repository you trust does not ask. A job folder that the step's account has not trusted asks when the step starts, and the step waits for you on the board. Jobs never answers this prompt for you.

### Limits

Checked with Claude Code only. Another agent must take its first message as the last argument of its command.

Hand-offs happen while the Herdr window is open. Agents keep working when it is closed, and steps that finished hand off when it opens again. After Herdr opens, Jobs waits up to 10 seconds for Herdr's list of terminals before it starts or ends a step. After an update of the mod, hand-offs can pause for up to 2 minutes.

## Open it

In the `Argus` layout: the Jobs button beside the tab bar. `scripts/build-layout.mjs` also puts a block with no size in the tab row, so the engine runs whenever the window is open, also when the panel stays closed.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-jobs"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Jobs engine starts and moves no step, and the Jobs button and panel go away. Agents that run keep running in their tabs. Turned on, the engine moves the jobs on from where they stopped. A result window with unsaved edits stays open.

## Install

From the repo root: `sh scripts/install.sh argus-jobs`, then `node scripts/build-layout.mjs`.

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC, `icons/LICENSE-Lucide.txt`).
