# Argus

Mods and tools for the [Herdr](https://herdr.dev) desktop app, built on Herdr's mod API. Named after Argus, the hundred-eyed watchman of Greek myth.

Not affiliated with Herdr or Anthropic.

## Mods

| Mod | What it does |
|---|---|
| [`argus-claude-usage`](mods/argus-claude-usage/README.md) | Claude plan usage for every Claude Code account on this computer: session, weekly and per-model limits with pace, usage by surface, extra usage, and a toast near a limit. |
| [`argus-tsk`](mods/argus-tsk/README.md) | The [tsk](https://gettsk.sh) task board: a Tasks panel with sections and a scope picker that combines a place with a thread and an assignee, quick capture, and a task pane with status, steps, block and review cards. |
| [`argus-pull-requests`](mods/argus-pull-requests/README.md) | GitHub and GitLab pull requests: a Pull requests panel with scopes, groups and a filter, and a pane with checks, reviews, merge state and conversation, where you approve, request changes, comment and merge, or start a review by a coding agent that changes no code and posts only a comment, approval or change request whose exact text you approve. |
| [`argus-issues`](mods/argus-issues/README.md) | GitHub and GitLab issues: an Issues panel with scopes (assigned to you, created by you, mentioning you, all open), groups by repo, assignee or label, and a filter, and a pane with the description, labels, assignees and comments, where New worktree starts a worktree for the issue. It writes nothing to GitHub or GitLab. |
| [`argus-agents`](mods/argus-agents/README.md) | Overview: the agents that need you on one board, as cards for agents waiting on you, failed or finished. A card shows the question and answers, the last screen lines or the recap, the last prompt, a strip of the last 2 hours, the branch, the diff size and the pull request checks, and a click answers a permission prompt. Working agents show as lines with a Stop button, and folded lists hold idle, older and snoozed agents, with snooze and reopen. A finished agent stays until it works again or you snooze it. |
| [`argus-artifacts`](mods/argus-artifacts/README.md) | Artifacts: the plans, reports, pages and pictures that Claude Code agents write, found in their transcripts. A panel lists the files to review, and a pane shows each one: Markdown rendered, an SVG drawn, HTML with an Open in browser button. Mark a file reviewed, or send feedback to the agent that wrote it; a file written again goes back to review. |
| [`argus-jobs`](mods/argus-jobs/README.md) | Jobs: one job run by several agents from a template in `argus.json`. Each step's agent starts in its own tab, its result file passes to the steps after it, steps can run at the same time in their own worktrees, and the job stops where the template says to wait for you. A Jobs panel shows every job and step with its actions. |
| [`argus-space-groups`](mods/argus-space-groups/README.md) | Space groups: named groups of spaces in the Argus sidebar, such as "Personal" and "Work". Make, rename, move and delete groups from the group headers, and drag a space onto a group. A group belongs to the repo, so worktrees and reopened repos stay in it. |
| [`argus-space-style`](mods/argus-space-style/README.md) | A popup that sets a space's color and emoji: Herdr's 6 theme colors, 12 more colors or any `#rrggbb` color, and an emoji picker with search and categories. Open it from a space's menu in the Argus sidebar ("Color and emoji…", in the place of Herdr's Color item) or from the command palette. With letter marks, the emoji is the space's mark in the Argus sidebar, kept apart from its name. |
| [`argus-settings`](mods/argus-settings/README.md) | A Settings window, opened from the command palette (Argus settings); a key with `mod.open:argus-settings` is optional. The Mods tab turns each Argus mod on and off. The `argus.json` tab edits the file in Herdr's code editor. Save checks the settings first and does not overwrite a change made on disk. |
| [`argus-preview`](mods/argus-preview/README.md) | File preview: Cmd-click a Markdown, HTML, text or data file in a terminal, or click a Markdown or HTML file in Herdr's Files panel, to read it in a pane beside the terminal. Markdown and HTML render, with the HTML source a click away; `.txt`, `.log`, `.json`, `.yaml` and `.csv` files show in a read-only code view. One pane per tab; it reads the file again when it changes, and links to other files it shows open in the same pane. A button copies the raw text, and Mermaid blocks draw as diagrams when `mmdc` is installed. |
| [`argus-browser`](mods/argus-browser/README.md) | Browser: the live Playwright browser of an agent, in a pane that opens beside it. Watch the page, or take control to click, scroll and type. Needs `--bind` in the Playwright MCP args. |
| [`argus-dev-servers`](mods/argus-dev-servers/README.md) | Dev servers: a block at the bottom of the sidebar with one row per dev script of the focused project (npm, pnpm, yarn, bun, deno, composer, make, just, Rails `bin/dev` and Django `runserver`). A row starts the script in a `watch: <folder>` pane, stops and restarts it, shows whether it answers, and opens its local URL. In the Argus sidebar, each space with a running server shows a dot at the end of its row. "Open dev URL…" in the command palette lists the URLs of every running server. |
| [`argus-stay-awake`](mods/argus-stay-awake/README.md) | A coffee-cup button at the right end of the tab row that keeps the display awake. Right-click keeps it awake until no agent is working. |
| [`argus-toolbar`](mods/argus-toolbar/README.md) | Buttons beside Herdr's tab bar that open this repo's panel mods in a panel on the right. |

## Requirements

- Herdr desktop app 0.1.21 or later, macOS or Linux.
- Node.js 20 or later, for the scripts and tests.
- `argus-claude-usage`: Claude Code (tested on 2.1.327), signed in with a Claude plan.
- `argus-browser`: Playwright MCP started with `--bind` (tested on `@playwright/mcp` 0.0.88), a Chromium browser, `lsof` and `ps`.
- `argus-stay-awake`: macOS only, because it runs `caffeinate`.
- `argus-dev-servers`: `nc` and `git`.
- `argus-preview`: optional, `mmdc` (`npm install -g @mermaid-js/mermaid-cli`) to draw Mermaid diagrams.
- `argus-tsk`: [tsk](https://gettsk.sh) 0.13.0 or later; 0.14.0 or later to show and rename project titles.
- `argus-pull-requests`: `gh`, `glab` or both, signed in (tested on `gh` 2.104.0 and `glab` 1.131.0).
- `argus-issues`: `gh`, `glab` or both, signed in (reads checked with `gh` 2.105.0 and `glab` 1.131.0).
- `argus-jobs`: git, and the agents its templates name. Checked with Claude Code only.
- `argus-artifacts`: Claude Code agents on this computer (tested on 2.1.351), and `ps`, `grep`, `cksum` and `date`, which macOS and Linux include.

## Install

```sh
git clone https://github.com/s3rgiosan/argus.git
cd argus
sh scripts/install.sh    # check Herdr, copy every mod, build the Argus layout and show it
```

`install.sh` first checks that Herdr is at least the version in `package.json` (`herdr`) and stops when it is older. With no mod names, it then copies every mod and runs `node scripts/build-layout.mjs`, which writes the Argus layout; the first install also shows it. It needs Node.js for both; `--no-layout` copies the mods only. Mod names (`sh scripts/install.sh argus-tsk`) copy only those mods and leave the layout alone. `--prune` removes installed Argus mods that the repo no longer has.

`install.sh` copies each `mods/<name>` folder, without its editor files (`gpui-kit.d.ts`, `jsconfig.json`). It copies into a temporary folder beside `mods/` (`.argus-install.*` in the Herdr app folder) and then swaps it in, so a failed copy keeps the old install. It refuses to replace a folder it did not install (`--force` overrides). `sh scripts/install.sh argus-claude-usage` installs one mod.

`--link` makes a symlink to the repo folder in place of a copy. Herdr app 0.1.20 loads a symlinked mod folder, and copy is still the default.

### The Argus layout

Herdr places mods only through layouts, and it replaces its own layouts on every start. `build-layout.mjs` writes a personal layout, `Argus`, from Herdr's current `main`. Every Herdr block stays, and these things change:

- a coffee-cup button at the right end of the tab bar, from `argus-stay-awake`, that keeps the display awake;
- a block above the sidebar footer, `argus-dev-servers` (added when that mod is installed), with one row per dev script of the focused project. It is 0 px tall until the mod finds a script;
- `link_handlers` at the root, with the link mods the current layout lists and each installed Argus mod that handles terminal links, such as `argus-preview`. A rebuild keeps them, because Herdr adds a link mod to a layout only once;
- a block with no size at the end of the tab bar, `argus-jobs-engine` from `argus-jobs` (added when that mod is installed), that runs the Jobs engine whenever the window is open;
- a toolbar beside the tab bar, with one button per installed mod that declares a panel. The buttons sort A to Z by label, or in the order set in `argus.json`;
- a panel column on the right, hidden until a button opens it. It sits right after Herdr's Files and Changes panel, inside the rounded sheet with the panes. It takes its width, drag limits and look from Herdr's own `panel` block in `main.json` (368 px, 280 to 900 px today), and the Pane gaps choices in Settings › Look change it as they change Herdr's panel;
- the sidebar uses `argus-sheet-side`, a copy of Herdr's `sheet-side` sidebar that the script writes again from Herdr's files on every run. A space row shows no repo or branch text after its name; the ahead and behind counts stay. The layout adds a switch, "Branch in space rows", to Settings › Look: on, the rows show Herdr's repo and branch text again. Space colors carry over, because Herdr keeps them in shared state. When `argus-space-groups` is installed, the copy also gets its space groups: a New group button in the Spaces heading, a folding header per group, and Herdr's space order follows the groups. When `argus-dev-servers` is installed, a space row ends with a dot when a dev server runs in that space, in the colors of the dev servers block. In the agents list, a Claude Code agent on an account that `agents.accounts` maps shows that account's icon (see Settings file). When `argus-agents` is installed, an agent snoozed on its board shows as idle in the agents list until the snooze ends;
- the tab bar uses `argus-sheet-tabs`, a copy of Herdr's `sheet-tabs` made the same way. A tab led by a Claude Code agent on a mapped account shows that account's icon;
- the pane headers use `argus-sheet-pane`, a copy of Herdr's `sheet-pane` header made the same way. A pull request, issue or task pane shows the item it holds, for example "T12 · Fix the parser", in place of the mod name. A name given with Rename in Herdr's pane menu shows first. The layout adds a switch, "Folder in pane headers", to Settings › Look: off, the headers leave out the folder and git branch;
- the Files panel uses `argus-files`, a copy of Herdr's `files` panel made the same way, when `argus-preview` is installed. A click on a local Markdown or HTML file opens it in the preview pane and leaves the focus where it was; other files show in the panel as before. When the click change no longer fits Herdr's panel, the script prints a warning and the layout uses Herdr's `files`. Without `argus-preview`, the script removes an `argus-files` folder that it wrote.

Each copy takes every file of Herdr's mod, and its pictures and the popups it opens on itself point to the copy. A copy keeps its own saved state, so these start empty once: the folded machines, the folded helpers, how long each agent has been in its state, the Idle section, and which side panel each space had open. The layout's Settings › Look choices are saved for `Argus`, apart from those of Herdr's `main`.

When a copy cannot be made (Herdr's mod changed, the patched copy does not parse, or its folder cannot be written), the script says so and the layout keeps Herdr's mod. When only the branch switch, the group hooks, the account hooks, the dev server dots or the folder switch no longer fit, the script prints a warning such as "the sidebar has no groups" and writes the copy without them. Settings › Look then leaves out a switch whose patch did not fit. It never writes into a copy folder that it did not create, and it refuses a folder that is a symbolic link. The script writes `lib/space-groups.js`, `lib/space-groups-view.js`, `lib/menu.js`, `lib/ui.js`, `lib/icons.js`, the agent account files, the dev server dot files, the file preview files and the icons that the hooks draw next to the copy.

The script removes the folders `argus-spaces`, `argus-agent-list`, `argus-tabs` and `argus-pane` that earlier versions wrote, when each is a real folder with the Argus marker in its `mod.json`, and prints one line per folder.

`build-layout.mjs` writes its files atomically. It needs `argus-toolbar` installed first and stops with "install the toolbar first: sh scripts/install.sh argus-toolbar" when it is not. `--name <Name>` writes the layout under another name (letters, digits, `_` and `-` only; `main`, `terminals` and `win98` are refused), and the script does not overwrite a file of that name that it did not write.

The layout shows in Herdr's Settings under Look with a preview picture (`layouts/Argus.svg`). A layout written by an earlier version as `argus.json` is renamed to `Argus.json`, and the shown layout switches to it.

Theme picks are kept per layout, so pick your theme once in `Argus`.

## Settings file

Argus reads `~/.config/herdr-app/argus.json`. The install script does not create it. The Settings window (`argus-settings`) shows the file and creates it on the first save. Without it, every setting has its default: the toolbar buttons sort A to Z by label and show an icon and a label.

```json
{ "toolbar": { "order": ["argus-tsk", "argus-claude-usage"], "display": "icons" } }
```

- `toolbar.order`: the panel mod names in the order their toolbar buttons show. A button not in the list follows, sorted A to Z by label. A name that matches no button is ignored. The toolbar follows the file as you save it.
- `toolbar.display`: how the toolbar buttons show. `"icons"` shows the icon only, with the label as a tooltip. `"labels"` shows the label only. `"both"` shows the icon and the label while the tab bar has room, and the icon only (with the label as a tooltip) when the window gets narrow, like Herdr's Files and Changes buttons. The default is `"both"`. A button without an icon shows its label in every mode. The toolbar block resizes to fit the buttons when the value changes.

- `agents.accounts`: a `programs.json` entry per Claude Code account folder. A Claude Code agent on that account shows the entry's icon and name in the Argus agents list and the Overview board, and its icon in the tab bar. In Review with agent, the account shows once, with the entry's icon, and starts with the entry's `run` command when it is installed. Keys are absolute or `~/` folders, as in `pullRequests.review.accounts`; each entry is `{ "program": "<programs.json key>" }`. Argus reads each agent's `CLAUDE_CONFIG_DIR` from its process with `ps`, once per process; no variable means `~/.claude`. An unmapped account, or a key with no `programs.json` entry, keeps Herdr's icon.

```json
{ "agents": { "accounts": { "~/.claude-work": { "program": "claude-work" } } } }
```

- `jobs.templates`: the job templates of `argus-jobs`, each with a `name` and `steps`. A step has `id`, `instruction` and `agent`, and optionally `after`, `wait`, `worktree` and `account`. `account` picks the Claude Code account of the step: an absolute or `~/` folder such as `~/.claude-work`. It needs `"agent": "claude"`, and without it the step runs as the default account. The Settings window refuses a template with repeated step ids, an unknown `after` step, a cycle, an unknown key, or an `account` on another agent. See [`mods/argus-jobs/README.md`](mods/argus-jobs/README.md).
- `pullRequests.review`: see [`mods/argus-pull-requests/README.md`](mods/argus-pull-requests/README.md).
- `mods.disabled`: the Argus mods that are turned off. The Mods tab of the Settings window sets it with one switch per mod. A mod that is off draws nothing and stops its timers, reads and watches. Its tab-row or sidebar block takes no space, and its toolbar button and panel go away. The mods follow the file as you save it, with no layout rebuild. `argus-toolbar` and `argus-settings` always stay on, so you can always turn the others back on. The mods ignore a name that is not an Argus mod, and the Settings window refuses to save it.

```json
{ "mods": { "disabled": ["argus-stay-awake", "argus-space-groups"] } }
```

Some things stay while a mod is off:

- The command palette still lists "Claude usage", "Agent browser setup", "Open dev URL…" and "Space color and emoji…", because Herdr reads palette entries from `mod.json`. Picking one shows a toast that says the mod is off.
- With `argus-stay-awake` off, the display can stay awake for up to 120 seconds more. Herdr gives a mod no way to stop a command it started, so the last `caffeinate` run ends by itself.
- With `argus-agents` off, the account icons in the agents list and the tab bar stay. They come from `agents.accounts`, so removing that setting drops them.
- Agents that `argus-jobs` started keep running in their tabs. The Jobs engine moves their steps on when the mod is on again.
- A read, check out or removal that already runs ends first.
- The sidebar copy reads the list from shared state. The Settings window and every running Argus mod write it. A hand edit shows in the sidebar once a running mod reads the file, which takes about a second.

When the file is not valid JSON, a toast says so and the defaults show. A value of the wrong type or an unknown `display` shows the same toast and the default for that setting only; the other setting keeps its valid value.

## Update

```sh
sh scripts/update.sh
```

`update.sh` pulls the clone and runs `install.sh`, with any options you give it. It stops when the clone has local changes.

To see which version runs, open **Argus settings** from the command palette. The Mods tab shows the installed version, any mods on another version, and whether a newer release exists. `install.sh` records the version, commit, local changes and clone path in each copied mod's `.installed-from-argus` file. The Settings window reads that record and lists the release tags of the clone's `origin` with `git ls-remote`. Mods installed before Argus 1.26.0 have no record until the next install.

Run `update.sh` again after a Herdr update too: it rebuilds from Herdr's new `main`, so Herdr's changes reach the layout. Do not edit `Argus.json` by hand; the next build replaces it. The script never overwrites a layout it did not write, and it writes nothing if Herdr's `main` no longer has the blocks it attaches to.

## Uninstall

```sh
sh scripts/uninstall.sh
```

It removes every mod folder that `install.sh` made, the copies of Herdr's mods and the layouts that `build-layout.mjs` wrote. When an Argus layout shows, Herdr switches to `main` first. It also removes `argus-cache`, where `argus-preview` keeps drawn diagrams. `argus.json` and the mods' saved state stay.

## Development

```sh
npm test                               # pure modules and shell scripts, with node --test
herdr-app check mods/argus-tsk         # load and render a mod once
node scripts/sync-lib.mjs              # after editing a lib/*.js file: copy each into the mods that import it
node scripts/sync-lib.mjs --check      # exit 1 when a copy differs or a copy is not imported
git config core.hooksPath .githooks    # once per clone: check each commit message
node scripts/check-commits.mjs         # check the messages in main..HEAD
node scripts/herdr-diff.mjs --from 0.1.21  # after a Herdr update: release notes, changed files and patch checks up to the installed version
```

- Each mod lives in `mods/<name>/` with a `README.md` for people and a `RECIPE.md` for an agent rebuilding it.
- `lib/` holds code shared by mods. Building blocks: `ui.js` (frame, headers, count badge, the board's last-read line, rows, two-line board rows, menu rows and popup menus, fold titles, pane heads, Markdown and HTML text, read-only code views, text links, fields, settings fields, the refresh interval picker, buttons, switch, segmented control and meters in the sizes of Herdr's own panels), `menu.js` (menu metrics and heights, and Up, Down, Enter and Escape in a menu), `icons.js` (load Herdr's icon files with a fallback to a mod's own copy) and `pane.js` (open a mod's pane, share its title, open links with `cx.open_url`, and text inputs that track focus). Shared reads: `values.js` (`isObject`, the plain-object check for parsed JSON and shared state), `gate.js` (one run at a time, with one queued), `sync.js` (which open copy runs a shared read, and the lock renewal and release), `pool.js` (run async work with a cap on how many run at once, and a process limiter), `follow.js` (match the focused space to a project folder, and `compareNames`, a case-insensitive name order) and `paths.js` (`~` in paths). Forge boards: `remote.js` (git remotes and the project list), `forge-cli.js` (finding `gh`, `glab` and other programs such as `mmdc`, error text, list limits, reply checks and the shared `argus.forge` commands), `forge-settings.js` (read and save `argus.forge`), `forge-runner.js` (the `gh`, `glab` and folder reads of one mod copy), `forge-board.js` (board settings, scopes, Follow space, notes, kept lists, item groups, pane titles, display names and the last-read text), `gh-pause.js` (GitHub searches one at a time and the shared pause after a rate limit), `board-sync.js` (the board read, its lock and the folder watch), `worktree.js` (worktree plans) and `worktree-runner.js` (start a worktree on a branch or for an issue and open its space). Claude Code accounts: `accounts.js` (find the account folders), `profile-io.js` (their file access), `agent-accounts.js` (find the account folder of a Claude Code agent's process, with `accountFolderOf`, which reads it from the process's `ps` line) and `agent-accounts-view.js` (the account icon hooks, through `argusProgram`, for the agents lists). Snoozes: `agent-holds.js` (the snooze keys of `argus-agents`, their readers, and `snoozedAgents`) and `agent-snooze-view.js` (the snooze hook of the sidebar's agents list, through `argusSnoozed`). The toolbar: `order.js` (sort the toolbar buttons) and `tab-width.js` (share the tab row's width with the toolbar, through the tab row copy). Settings: `argus-file.js` (read and check `argus.json`, also the Jobs templates). Agents to start: `agent-choices.js` (the installed agents, with Claude Code once per account, for Review with agent and Jobs). Checks: `checks.js` (the check summary text of a pull request row). Labels: `duration.js` ("<1m", "5m", "2h", "3d"). File panes: `file-view.js` (a file's name, the notes for a file that is missing, too large or unreadable, the system's open command, and the size of an SVG picture). Time limits: `timeout.js` (`withTimeout`, which ends the wait for a call that may hang, with `TimeoutError` and `isTimeout`). Agent browsers: `browser-registry.js` (the browsers that Playwright shares, and the agent of each one) and `process-tree.js` (the processes under a process). Space groups: `space-groups.js` (the stored groups, the group order and sections, and the fight guard) and `space-groups-view.js` (the group headers and hooks of the sidebar copy). File preview: `markdown-target.js` (the shared file of each tab, which paths the preview shows and how it draws each, and the tab, pane and focus for a Files panel click) and `markdown-open.js` (open a file in the preview, for a terminal click and for the Files panel copy). Space style: `space-emoji.js` (the stored emoji of a space and Herdr's leading-emoji rule) and `space-style-view.js` (the emoji marks and the Color and emoji menu item of the sidebar copy). `argus-claude-usage`, `argus-issues`, `argus-pull-requests` and `argus-tsk` import `ui.js`, `menu.js`, `icons.js`, `pane.js`, `gate.js`, `sync.js`, `follow.js` and `paths.js`; `argus-agents` imports `ui.js`, `menu.js`, `icons.js`, `gate.js`, `sync.js`, `agent-accounts.js`, `agent-accounts-view.js`, `agent-holds.js`, `argus-file.js`, `checks.js`, `duration.js` and `paths.js`; `argus-claude-usage` and `argus-pull-requests` also import `accounts.js` and `profile-io.js`; `argus-issues` and `argus-pull-requests` also import `pool.js` and every forge board and worktree module; `argus-toolbar` imports `order.js`, `argus-file.js`, `paths.js`, `tab-width.js`, `ui.js`, `menu.js`, `browser-registry.js` and `markdown-target.js`; `argus-pull-requests` also imports `argus-file.js`; `argus-browser` imports `browser-registry.js`, `file-view.js`, `mod-switch.js`, `pane.js` and `ui.js`; `argus-settings` imports `argus-file.js`, `paths.js`, `ui.js` and `menu.js`; `argus-space-groups` imports `space-groups.js`, `ui.js`, `menu.js`, `pane.js` and `icons.js`; `argus-space-style` imports `ui.js`, `menu.js`, `pane.js` and `space-emoji.js`; `argus-jobs` imports `argus-file.js`, `agent-choices.js`, `accounts.js`, `profile-io.js`, `worktree.js`, `follow.js`, `paths.js`, `sync.js`, `gate.js`, `duration.js`, `ui.js`, `menu.js`, `icons.js` and `pane.js`; `argus-pull-requests` also imports `agent-choices.js` and `checks.js`; `argus-dev-servers` imports `follow.js`, `pane.js`, `icons.js`, `mod-switch.js`, `space-servers.js` and `timeout.js`; `argus-artifacts` imports `ui.js`, `menu.js`, `icons.js`, `pane.js`, `sync.js`, `agent-accounts.js`, `duration.js`, `file-view.js`, `mod-switch.js`, `paths.js`, `process-tree.js`, `tab-width.js` and `timeout.js`; `argus-preview` imports `ui.js`, `menu.js`, `pane.js`, `icons.js`, `forge-cli.js`, `tab-width.js`, `mod-switch.js`, `file-view.js`, `markdown-open.js` and `markdown-target.js`; every mod except `argus-stay-awake` also imports `values.js`; `argus-stay-awake` imports no lib file. A lib file can import another lib file, and a mod then carries both. Herdr loads a mod's files from its own folder only, so each mod carries a copy of the lib files it imports; a test fails when a copy differs. `sync-lib.mjs` also reports a copy that no module of the mod imports: `--check` fails on it, and the copy mode prints a warning.
- A mod gets a toolbar button by declaring `"panel": { "label": "Usage", "icon": "icons/chart-line.svg" }` in its `mod.json`.

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC, `mods/argus-claude-usage/icons/LICENSE-Lucide.txt`).
- Fonts: the Geist Medium, SemiBold, Bold, Italic and BoldItalic faces from [vercel/geist-font](https://github.com/vercel/geist-font) (SIL Open Font License 1.1, `mods/argus-toolbar/fonts/LICENSE-Geist.txt`).
- The `get_usage` approach in `argus-claude-usage` follows [VladTemp27/herdr-mods](https://github.com/VladTemp27/herdr-mods) `usage-limits`, which credits [jmalicki/herdr-mod-ai-usage](https://github.com/jmalicki/herdr-mod-ai-usage). No code is copied.

## License

[MIT](LICENSE)
