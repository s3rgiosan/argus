# Tasks

The [tsk](https://gettsk.sh) board in Herdr. Board in a panel on the right, task in a pane beside the terminals.

## What each part does

| Part | What it does |
|---|---|
| Tasks panel | The board: tasks by what they need, and a field to add one. |
| Scope list | Picks the project, thread and assignee. |
| Task pane | One task, to edit, move, answer or review. |
| Settings | The `tsk` command and the store folder. |

## Tasks panel

<img src="../../screenshots/tsk.png" alt="Tasks panel with Needs you, In motion and On deck" width="376">

Three sections with counts:

- Needs you: blocked or in review, waiting on you or on a task that is no longer live.
- In motion: started, or waiting on a live task or an agent.
- On deck: ready, then open.

Actions:

- Click a task: it opens in a pane on the right of the current tab, or the tab's open task pane shows it.
- Capture: type a title in the bottom bar, press Enter or Add. A project scope captures into that project (Follow space into the project it shows; when the space is in no project, into a new project at the space's git repo root), Desk and All Projects onto the desk. The task gets the scope's thread and assignee when they are set.
- Expand icon in the header: widens the Tasks panel to the panel's maximum width (900 px today); again: back to the width it had. Shown only in the `Argus` layout's panel.

### Scope list

<img src="../../screenshots/tsk-scopes.png" alt="Scope list with In, Threads and Assignees" width="278">

Opens from the scope button in the header. It has three separate choices with counts. For example, Follow space with one assignee lists that assignee's tasks in the focused space's project.

- In: Follow space (the default), Desk, All Projects or one project, with the projects indented under All Projects.
- Threads: Any thread or one thread.
- Assignees: Anyone or one assignee.
- Each count shows what that pick lists with the other choices kept.
- A pick keeps the list open, so you can set the other choices too; Esc or a click outside closes it.
- With many projects, In scrolls and Threads and Assignees stay at the bottom of the list; long Threads and Assignees lists scroll on their own.
- A project shows under its tsk title, else its folder name. Names sort A-Z, ignoring case.
- A scope saved by an older version carries over.

Follow space shows the tsk project that holds the focused space's folder. The button reads "Follow space · <project>", then the thread and the assignee when set. When no project holds the folder, the board lists no tasks, the button reads "Follow space · No project" and the note reads "No tasks for this space". It knows only projects that already have tasks on the board, so a folder whose project has no tasks shows that note, and so does a space on another machine.

- Rename a project: the square-pen icon on its row in the scope list turns the row into a field, with the project's full path under it. Enter or Save sets the title, Clear or an empty field removes it, Esc cancels. A title that starts with a dash is refused with "A title cannot start with a dash.". Needs tsk 0.14.0 or newer.

## Task pane

<img src="../../screenshots/tsk-pane.png" alt="Task pane of a task in review" width="631">

- Edit the title, notes, assignee and runs after.
- Pick a status from a dropdown: Open, Ready, Started or Done. Start Without Agent shows on an assigned task.
- Block… and Request Review… hand the task over; answer a block, or approve or send back a review.
- Tick, add and remove steps.
- Done, Reply (on a blocked or in review task) and Archive sit in the footer.
- A task that tsk does not know, or that is archived, shows "Task not found".

## Live updates

The board and the task pane watch the store folder and read again when `tsk.json` changes in modification time or size. The check tries GNU `stat` first and BSD `stat` second, so it works on Linux and macOS. When the watch is refused, they read every 10 seconds. One open copy reads at a time. A new store folder saved in one copy moves the watch of every copy.

## Settings

<img src="../../screenshots/tsk-settings.png" alt="Tasks settings: command and store folder" width="376">

Gear icon in the header:

- tsk command: empty uses `tsk` from PATH, else `~/.local/bin/tsk`, `/opt/homebrew/bin/tsk`, `/usr/local/bin/tsk`, `/home/linuxbrew/.linuxbrew/bin/tsk`.
- Store folder: empty uses `TSK_STATE_DIR`, else `~/.tsk`.

Needs tsk 0.13.0 or newer; project titles need 0.14.0. A missing or older tsk shows one note in the panel; the refresh icon looks again. With several tsk installs, the first one that is new enough is used, and the note says "too old" only when none is. When tsk exits with 0 but prints something that is not a JSON task list, the board keeps its last rows and shows the error "tsk printed output that is not a JSON task list.". With tsk 0.13, projects show their folder names and the square-pen icon is hidden.

## Open it

In the `Argus` layout: the Tasks button beside the tab bar.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-tsk"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Tasks button and panel go away, task panes draw nothing, the store watch stops, and no `tsk` command runs. Turned on, the board and the shown task read again.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-tsk
node scripts/build-layout.mjs
```

## Credits

- The functionality follows [tskdeck](https://github.com/s3rgiosan/tskdeck), by the same author. Not affiliated with tsk (gettsk.sh).
- Icons: [Lucide](https://lucide.dev) (ISC, `icons/LICENSE-Lucide.txt`).
