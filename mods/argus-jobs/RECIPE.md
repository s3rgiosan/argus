# Argus jobs

Runs a job as a graph of agent steps from a template in `argus.json`. Each step's agent starts in its own tab of the job's space. Its result file passes to the steps after it, and the job stops at the steps marked `wait`. One copy with no size in the tab row runs the engine; the panel copy shows the jobs and queues the person's actions.

## What you see

- Panel (`frame`, `header` "Jobs" with a `badge` of the jobs in Needs you, a small New job `button`), then `scrollArea` with `sectionTitle`s "Needs you · n", "Running · n", "Done · n" (`sections` in `board.js`; Needs you: `jobState` waiting or needs-you; Done: done or stopped; newest first). No job: `note` "No jobs. New job starts one from a template in jobs.templates of argus.json."
- Job card (`jobCard` in `cards.js`): rounded 8, 1 px border (`blocked` when it needs the person, else `border`), px 10, py 8, gap 8. Name (13 px semibold, truncated) with a `chip` of the job state ("running", "paused", "waits for you", "needs you", "done", "stopped"; `blocked`, `done`, `working` or `muted`), the template name (11 px `dim`), one line per step in template order, the kept worktrees (11 px `blocked`, "<~ folder>: <note>"), and the job buttons.
- Step line: a 7 px dot (`working`, `blocked` for waiting and needs-you, `ansi1` for failed, `done`, else `dim`), the step id (12 px medium), `stepLabel` (12 px `dim`, truncated): "pending", "waits for api, ui", "starting", "working · 4m" (`duration` of `lib/duration.js`), "waits for you", "done", "marked done", "stopped without a result", "failed: <note>", "stopped". Under it, indented 15 px, small `button`s from `actionsFor`: Open (a terminal is set), Open result (waiting, done or needs-you with a terminal), Send to <next steps> (waiting, primary), Retry step (needs-you, failed, stopped), Mark done (needs-you, failed).
- Job buttons (`jobActions`): Pause or Resume and Stop job while the job runs; Clean up only when it is done or stopped.
- New job: a modal dialog, 400 × 520. Title "New job" (15 px semibold); Template: a `menuRow` per template with "<n> steps" and a check on the picked one (max 140 px, scrolls), or a hint when there are none, or the `jobTemplates` error; Job: a `textBox` with a 6-row `TextareaState` ("What should the job do?"); Folder: the `~` path and Change (`pickFolder`); warnings: a `hint` per `sharedFolderPairs` pair, an `errorLine` for steps with no installed agent (`argvFor` null), the form error. Footer: Cancel, Start (primary, "Starting…").
- Stop job: a modal dialog, 340 × 140, "Stop this job? Its running agents end." with Cancel and Stop job (primary).
- Result window: `openOverlay` kind `window`, key `argus-jobs-result`, 640 × 520. Header "<job> · <step>" with the `~` path, an `Editor` (no language, soft wrap, no line numbers, Herdr's terminal font) that stops the left press so a selection does not drag the window, and a footer with the status, Close, Reload and Save (primary).

## How it behaves

- Template parser: `jobTemplates` and `sharedFolderPairs` in `lib/argus-file.js`; `checkArgusFile` reports its error, so the Settings window refuses a bad template. Step ids match `JOB_ID` (`^[a-z0-9][a-z0-9-]{0,31}$`). Errors name the path, for example "jobs.templates[0].steps[2].after names missing step build" and "jobs.templates[0] has a cycle: a, b".
- Shared keys: `argus-jobs.jobs` (the jobs, by id; only the engine writes it), `argus-jobs.engineLock` (`lib/sync.js`), `argus-jobs.actions` (the queue from the panel and dialogs; `queueAction`, `readActions`). Overview reads `argus-jobs.jobs` only.
- Job (`job.js`): `newJob` copies the template (JSON copy: Herdr's script engine has no `structuredClone`), names the job from the first line of the text (60 characters), and gives the space and each step a new id (`newId`: `sp`/`tb` + 32 hex from `randomUUID`). The job id is 8 hex. Step states: pending, starting, running, waiting, done, needs-you, failed, stopped. `normalizeJobs` drops a job with a bad field or step.
- Engine: the copy with `props().view === "engine"` renders `div().size(0)` and, outside `checking()`, runs a 1 s timer. A tick runs when this copy holds the lock (120 s; renewed at half) and no other tick runs (`createGate`). Each tick:
  1. Takes the queued actions and empties the queue with no wait between, then `applyAction` each one (`new`, `send`, `pause`, `resume`, `stop`, `retry`, `markDone`, `cleanUp`). Stop job ends the terminals of the running and starting steps (`terminal.kill`). Clean up runs `runner.cleanUp` and drops the job when no worktree was kept, else keeps the job with `kept`.
  2. `observe` each job that is not stopped with `seenFor(terminals(), address)`: a terminal is present when its `state` is `live` and its program is not a shell (`--keep` leaves a shell when the agent exits). A finished turn (status `done` or `idle`, `turn` above `checkedTurn`) or a missing terminal (after 15 s from the start) asks for a read; `settle` reads the result: the exact last line `DONE::<job id>/<step id>` gives `waiting` (with `wait`) or `done`; else a missing terminal gives `failed` "The agent is gone" and a stopped agent `needs-you` "Stopped without a result". Such a step is read again after the agent's next turn.
  3. Writes the jobs when they changed (`JSON.stringify` compare), and names each job's space and each step's tab once the tab shows in `panes()` (`pendingNames`).
  4. Starts each `starting` step (left by a restart) and each `startable` step: saves it `starting` first, then `runner.startStep`, then saves the result.
- `startStep` (`runner.js`): adopts a live terminal with the labels `argus.job` and `argus.step`; else makes the worktree (`git worktree add -b <branch> <folder> <base>` in the job folder; the folder from Herdr's `worktrees.directory`, `worktreePath`), adds `.argus-job/` to `<git common dir>/info/exclude`, copies the `after` results into `.argus-job/<job id>/inputs/<step>.md`, and runs `hc run --bg --json --keep --no-parent --no-notify --label herdr.space=<space> --label herdr.tab=<tab> --label argus.job=<job> --label argus.step=<step> --cwd <folder> -- <argv> <message>` (`runArgs`). The argv comes from `argvFor` and the choices of `lib/agent-choices.js`. The message is `stepMessage`. A retried worktree step keeps its folder and branch. Any failure sets the step `failed` with the git or hc message.
- `cleanUp`: `git worktree remove <folder>` (never `--force`); "Has uncommitted changes, kept" when git refuses for changes. Then `rm -rf` only on paths that end in `/.argus-job/<job id>`, in the job folder and each removed worktree. It refuses a job id that is not `[a-z0-9-]`. Branches and the space stay.
- New job: Start checks the template, the text, the agents, then reads `git rev-parse HEAD` in the folder; a template with a `worktree` step and no commit shows an error. It queues `{ type: "new", template, text, folder, base }` and closes.
- Result window: Save writes with `writeTextFile(path, text, expected)`; a stale file shows "The result file changed on disk. Reload to see it, or copy your edits first."
- Engine errors show as one error toast, "Jobs could not run a step", until the message changes or a tick runs clean.

## Built from

- `job.js` (model and state machine), `launch.js` (hc and git arguments, `seenFor`, `pendingNames`), `runner.js` (I/O through injected Herdr calls), `board.js` (sections, labels, buttons, action queue, `applyAction`). All pure and tested with `node --test`.
- `cards.js` (the job card), `main.js` (the engine and the views).
- From `lib/`: `argus-file.js`, `agent-choices.js`, `accounts.js`, `profile-io.js`, `worktree.js`, `paths.js`, `follow.js`, `sync.js`, `gate.js`, `duration.js`, `ui.js`, `menu.js`, `icons.js`, `pane.js`.
- `scripts/build-layout.mjs` adds the engine block `argus-jobs-engine` (`{ px: 0 }`, `window_drag: true`, props `{ view: "engine" }`) after the stay-awake block when `argus-jobs` is installed.

## Watch out

- A step is saved as `starting` before its agent starts, and the lock outlasts the slowest start, so a restart or a second window adopts the terminal and never starts a step twice.
- Herdr lists a new terminal a moment after `hc run` returns, and a rename sent then does nothing. That is why `observe` waits 15 s before a missing terminal counts as gone, and why the engine renames tabs only once they show.
- A hot reload of the mod does not give the lock back, so the new engine waits up to 120 s.
- `hc ls --json` gives `status` as an object; `terminals()` gives it as a word.
- Herdr's script engine has no `structuredClone`.
- Only Claude Code was checked. The first message is the last argv item.
