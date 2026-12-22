<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/argus-dark.png">
    <img src="assets/argus.png" alt="Argus icon" width="128" height="128">
  </picture>
</p>

# Argus

Mods and tools for the [Herdr](https://herdr.dev) desktop app, built on Herdr's mod API. Named after Argus, the hundred-eyed watchman of Greek myth.

<img src="screenshots/argus.png" alt="Herdr with the Argus layout: grouped spaces and dev servers in the sidebar, an agent in the middle and the Overview panel on the right">

## Mods

Each README shows its panes and says what every part does.

### Panels

Open from the buttons beside the tab bar. One shows at a time, on the right.

| Mod | What it does |
|---|---|
| [Overview](mods/argus-agents/README.md)<br>`argus-agents` | Agents that wait on you, failed or finished, as cards. Answer a permission prompt, snooze or close an agent. |
| [Artifacts](mods/argus-artifacts/README.md)<br>`argus-artifacts` | Plans, reports and pages that Claude Code agents wrote. Read each one, mark it reviewed or send feedback. |
| [Usage](mods/argus-claude-usage/README.md)<br>`argus-claude-usage` | Claude plan limits for every Claude Code account, with pace and time to reset. |
| [Issues](mods/argus-issues/README.md)<br>`argus-issues` | GitHub and GitLab issues, with a pane for each one. Starts a worktree for an issue; writes nothing to the forge. |
| [Jobs](mods/argus-jobs/README.md)<br>`argus-jobs` | One job run by several agents, step by step, from a template. |
| [Pull requests](mods/argus-pull-requests/README.md)<br>`argus-pull-requests` | GitHub and GitLab pull requests by what they need. Review, comment and merge from a pane, or start a review by an agent. |
| [Tasks](mods/argus-tsk/README.md)<br>`argus-tsk` | The [tsk](https://gettsk.sh) board, with quick capture and a pane to edit, answer and review a task. |

### Panes

Open beside your terminals.

| Mod | What it does |
|---|---|
| [Browser](mods/argus-browser/README.md)<br>`argus-browser` | The live Playwright browser of an agent, beside the agent. Watch it or take control. |
| [File preview](mods/argus-preview/README.md)<br>`argus-preview` | Markdown, HTML, text and data files, opened with a Cmd-click in a terminal or a click in the Files panel. |

### Sidebar, tab row and windows

| Mod | What it does |
|---|---|
| [Dev servers](mods/argus-dev-servers/README.md)<br>`argus-dev-servers` | Starts, stops and opens the dev scripts of the focused project, at the bottom of the sidebar. |
| [Space groups](mods/argus-space-groups/README.md)<br>`argus-space-groups` | Named, folding groups of spaces in the sidebar. |
| [Space style](mods/argus-space-style/README.md)<br>`argus-space-style` | Popup that sets a space's color and emoji. |
| [Stay awake](mods/argus-stay-awake/README.md)<br>`argus-stay-awake` | Coffee-cup button that keeps the display awake. |
| [Toolbar](mods/argus-toolbar/README.md)<br>`argus-toolbar` | The buttons beside the tab bar that open the panels. |
| [Settings](mods/argus-settings/README.md)<br>`argus-settings` | Window that turns mods on and off and edits `argus.json`. |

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
- `lib/` holds code shared by mods (see [Shared code](#shared-code)). Edit the file in `lib/`, never the copy in a mod.
- A mod gets a toolbar button by declaring `"panel": { "label": "Usage", "icon": "icons/chart-line.svg" }` in its `mod.json`.

### Shared code

Herdr loads a mod's files from its own folder only, so each mod carries a copy of the `lib/` files it imports, and of the ones those import. `sync-lib.mjs` makes the copies. A test fails when a copy differs, and `--check` also fails on a copy that no module of the mod imports.

| Look | |
|---|---|
| `ui.js` | Panel frame, headers, rows, menus, fields, buttons, meters, Markdown and code views, in the sizes of Herdr's own panels. |
| `menu.js` | Menu sizes, and Up, Down, Enter and Escape in a menu. |
| `icons.js` | Herdr's icon files, with a fallback to a mod's own copy. |
| `pane.js` | Opens a mod's pane, shares its title, opens links, and makes text inputs that track focus. |
| `tab-bar.js` | How the Argus blocks beside the tab row draw. |
| `tab-width.js` | Shares the tab row's width with the toolbar. |
| `order.js` | Sorts the toolbar buttons. |
| `layout-tree.js` | Tells whether a block of the shown layout is on screen. |

| Shared reads | |
|---|---|
| `gate.js` | One run at a time, with one queued. |
| `sync.js` | Which open copy runs a shared read, and its lock. |
| `pool.js` | A cap on how much runs at once. |
| `timeout.js` | Ends the wait for a call that may hang. |
| `follow.js` | Matches the focused space to a project folder; name order. |
| `paths.js` | `~` in paths. |
| `values.js` | Checks for parsed JSON and shared state. |
| `duration.js` | Ages such as "<1m", "5m", "2h", "3d". |
| `file-view.js` | File names, notes for unreadable files, the system's open command, SVG size. |

| Settings | |
|---|---|
| `argus-file.js` | Reads and checks `argus.json`. |
| `mod-switch.js` | Follows `mods.disabled`, so a mod turns off and on. |

| Forge boards | |
|---|---|
| `remote.js` | Git remotes and the project list. |
| `forge-cli.js` | Finds `gh`, `glab` and other programs; error text and reply checks. |
| `forge-settings.js` | Reads and saves the shared `gh` and `glab` commands. |
| `forge-runner.js` | The CLI and folder reads of one mod copy. |
| `forge-board.js` | Scopes, Follow space, groups, notes and kept lists. |
| `board-sync.js` | The board read, its lock and the folder watch. |
| `gh-pause.js` | GitHub searches one at a time, and the pause after a rate limit. |
| `filter-watch.js` | Empties the filter field when the scope or space changes. |
| `checks.js` | The check summary of a pull request row. |
| `worktree.js` | Worktree plans. |
| `worktree-runner.js` | Starts a worktree and opens its space. |

| Agents and accounts | |
|---|---|
| `accounts.js` | Finds the Claude Code account folders. |
| `profile-io.js` | File access for them. |
| `agent-accounts.js` | The account folder of a running agent. |
| `agent-accounts-view.js` | The account icons in agent lists. |
| `agent-choices.js` | The installed agents, for Review with agent and Jobs. |
| `agent-holds.js` | Snoozed agents. |
| `agent-snooze-view.js` | The snooze hook of the sidebar's agents list. |
| `browser-registry.js` | The browsers that Playwright shares, and each one's agent. |
| `process-tree.js` | The processes under a process. |

| Sidebar and preview | |
|---|---|
| `space-groups.js` | The stored groups and their order. |
| `space-groups-view.js` | The group headers in the sidebar. |
| `space-servers.js` | The dev server state of each space. |
| `space-servers-view.js` | The dev server dots in the sidebar. |
| `space-emoji.js` | The stored emoji of a space. |
| `space-clear.js` | The "No color" mark of a space. |
| `space-style-view.js` | The emoji marks and the Color and emoji menu item. |
| `markdown-target.js` | Which files the preview shows, and where. |
| `markdown-open.js` | Opens a file in the preview. |

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC, `mods/argus-claude-usage/icons/LICENSE-Lucide.txt`).
- Fonts: the Geist Medium, SemiBold, Bold, Italic and BoldItalic faces from [vercel/geist-font](https://github.com/vercel/geist-font) (SIL Open Font License 1.1, `mods/argus-toolbar/fonts/LICENSE-Geist.txt`).
- The `get_usage` approach in `argus-claude-usage` follows [VladTemp27/herdr-mods](https://github.com/VladTemp27/herdr-mods) `usage-limits`, which credits [jmalicki/herdr-mod-ai-usage](https://github.com/jmalicki/herdr-mod-ai-usage). No code is copied.

## License

[MIT](LICENSE)
