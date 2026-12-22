# Changelog

All notable changes to Argus will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.32.1] - 2026-12-22

### Added

- Argus has an icon, an open eye inside a ring, at the top of the README.

### Changed

- Every mod README shows screenshots of its panes and says what each part does. The main README has a shorter mods table grouped by where each mod shows, and a table of the shared `lib/` files.

## [1.32.0] - 2026-12-22

### Added

- A new mod, `argus-browser`, shows the live Playwright browser of an agent in a pane that opens beside the agent. The pane starts in watch mode; Take control sends the mouse and keyboard to the page. It moves to the agent's next browser, closes with the agent, and stays closed for a browser when you close it. Playwright MCP must start with `--bind`, and only Chromium browsers on this computer show. `argus-toolbar` opens the pane.
- The `argus-pull-requests` pane shows who opened the pull request under its title: the display name, with the login as a tooltip.

### Fixed

- The name tooltip of a bot in `argus-pull-requests` and `argus-issues` shows its login without the `app/` prefix that `gh` adds, for example `@renovate`.

## [1.31.0] - 2026-12-21

### Changed

- An approved pull request that cannot merge says why in its `argus-pull-requests` row, for example "approved · 1 unresolved thread" or "approved · 2 required checks not passed", and "approved · blocked" when the cause is not known. Before, the row said "approved" while the pull request stayed in Waiting on review. On GitHub, one extra `gh api graphql` call per read finds the causes, only when an approved pull request is blocked; GitLab gives them in its list. The pull request pane names the same causes as the merge block, and its generic text for a blocked merge no longer says only reviews or checks.

## [1.30.1] - 2026-12-21

### Fixed

- Bold and italic text draws in Herdr's mods. Herdr embeds only the regular face of Geist, its font for mods, so `<strong>` and `<em>` in the `argus-preview` HTML view, `**bold**` and `*italic*` in Markdown, and semibold titles drew as regular text. `argus-toolbar` now carries the Geist Medium, SemiBold, Bold, Italic and BoldItalic faces in its `fonts/` folder, and Herdr loads them for every layout. Restart Herdr once after the install.

## [1.30.0] - 2026-12-21

### Added

- `argus-preview` opens HTML, text and data files too. HTML (`.html`, `.htm`) renders as rich text, and a button switches to its source. `.txt`, `.log`, `.json`, `.yaml`, `.yml`, `.csv` and `.tsv` files show in a read-only code view with syntax colors, and `.mdx` renders as Markdown. A Cmd-click in a terminal opens all of them; the Files panel opens Markdown and HTML files in the preview and shows the others as before. The copy button names the text it copies.

### Changed

- `argus-markdown` is now `argus-preview`. `install.sh` removes the folder or link it made under the old name, `mods.disabled` still takes `argus-markdown`, and `build-layout.mjs` keeps the link handler in its place in `link_handlers`. A preview pane that is open during the update shows "argus-markdown did not load"; close it and Cmd-click the file again.

### Fixed

- `build-layout.mjs` rebuilds the Argus layout after Herdr adds a new link mod to it. Herdr writes the layout again at that time and drops the `generated_by` marker, so the build used to refuse the layout as one it did not write.

## [1.29.0] - 2026-12-21

### Added

- The Settings view of `argus-pull-requests` has a Bot approvals choice: Ignore (the default) or Count. With Ignore, a pull request that only bots approved stays in Waiting on review and does not show as approved. The pull request pane still lists the bot under Reviews, marked as a bot.
- An agent snoozed on the `argus-agents` board shows as idle in the sidebar's Agents list of the Argus layout until the snooze ends. It goes to the folded Idle section and shows no attention mark. With `argus-agents` turned off, the sidebar shows Herdr's states.

## [1.28.2] - 2026-12-18

### Fixed

- The Argus sidebar saves the order of the spaces inside each group in `argus-space-groups` and puts it back when Herdr starts again. Before, the groups came back after a Herdr update, but the spaces inside each group could be in a different order.

## [1.28.1] - 2026-12-18

### Fixed

- The Open in default app button in `argus-markdown` and `argus-artifacts` shows an external-link icon. The pencil icon it had before reads as edit.

## [1.28.0] - 2026-12-18

### Added

- A new mod, `argus-artifacts`, lists the files that Claude Code agents write, for review in Herdr. Its Artifacts panel reads the transcripts of the live agents on this computer and lists each document that a Write call created or wrote over, in To review, Feedback sent and a folded Reviewed section, for the focused space or all spaces. A click shows the file in a pane: Markdown rendered, an SVG drawn, HTML with an Open in browser button and its source, other text as code. The pane marks a file reviewed, or sends your feedback to the agent that wrote it with `hc send`. When two live agents wrote the same file, the feedback goes to the one that wrote it last. When the agent's terminal has a half-typed line, the pane says so, and the feedback goes in on a line of its own once that line is sent or cleared, or about a minute after the last key. A send that fails puts the text back in the box, and text typed while a send runs stays there. A file written again after its review goes back to To review with a Changed chip. Settings add every written file, not only documents, and set how long the files of an ended agent stay.

### Changed

- The file helpers of the Markdown preview (`openCommand`, `readState`, `svgSize`, `fitSize`) moved to `lib/file-view.js`, where `openCommand` can now open a file as text, and the time limit of the dev servers block moved to `lib/timeout.js`, so the Artifacts pane uses them too. The lookup of a process's Claude Code account folder moved to `accountFolderOf` in `lib/agent-accounts.js`, shared by the Agents panel and the Artifacts panel. Nothing changes for the person.

### Fixed

- After Herdr reloads a mod, for example after an update or a reinstall, the Agents overview, Claude usage, tsk, Pull requests and Issues mods read again at once. Herdr reloads a mod on any change to its files, and it does not let the old version give back its read lock, so the new version waited for that lock to run out: up to 2 minutes, or 20 seconds for the Agents overview. A lock now carries the version that took it, through `ownerId` and `lockOfBuild` in `lib/sync.js`, and the lock of an older version counts as free. An older version that still runs can no longer take the lock back from a newer version. Jobs still waits for the lock of an older version to run out, so a step that the older version is starting never starts twice.

## [1.27.0] - 2026-12-16

### Added

- The Markdown preview has an open button beside the copy button. It opens the shown file in the app that the system sets for Markdown files, with `open` on macOS and `xdg-open` on Linux, and shows an error toast when that fails.
- A click on a local Markdown file in Herdr's Files panel opens it in the Markdown preview pane, as a Cmd-click in a terminal does. `build-layout.mjs` makes `argus-files`, a copy of Herdr's Files panel with this one change, when `argus-markdown` is installed. The focus stays on the pane or terminal that had it, so the Files panel keeps its folder. When another pane of the tab is zoomed, the click ends the zoom so that the preview shows. Other files, and files in a space on another machine, show in the Files panel as before. When Herdr's Files panel changes so that the click change no longer fits, the build prints a warning and the layout uses Herdr's own panel.

## [1.26.0] - 2026-12-14

### Added

- The Settings window shows which Argus version runs. Its Mods tab has a Version group with the installed version and commit, the mods installed from another version, and whether a newer release exists, with the `update.sh` command to run. `install.sh` now records the version, commit, local changes and clone path in each copied mod's `.installed-from-argus` file. Mods installed before this release have no record until the next install.

## [1.25.1] - 2026-12-14

### Fixed

- The Pull requests and Issues boards no longer keep their refresh icon turning forever when a read never finishes, for example when the computer sleeps during it. After 2 minutes without progress the read counts as stopped, the board says that the last read did not finish, and it reads again within seconds.

## [1.25.0] - 2026-12-14

### Added

- The new `argus-markdown` mod shows a Markdown file rendered in a pane beside the terminal when you Cmd-click its path. Each tab has one preview pane, the pane reads the file again when it changes, and links to other Markdown files open in the same pane. A button copies the file's raw Markdown, and Mermaid blocks draw as diagrams when `mmdc` (`@mermaid-js/mermaid-cli`) is installed.
- `uninstall.sh` also removes the `argus-cache` folder, where `argus-markdown` keeps drawn diagrams.
- `build-layout.mjs` now writes the layout's `link_handlers`, so a rebuild keeps the link mods that the layout already lists and adds the Argus mods that handle links.

## [1.24.1] - 2026-12-08

### Fixed

- With several Overview boards open, a board that loses the shared read lock no longer writes an older screen or diff over a newer one. It keeps the reads it already made, and it no longer drops the screen of an agent that appeared while it read.
- A Claude Code permission prompt with 5 to 9 options now shows every option on its Overview card, and each one can be answered from the card. Before, the card showed only the first 4. A prompt with more than 9 options shows its first 4 and is answered in the agent.
- The Overview board no longer reads the screen of a finished or failed Claude Code agent every 5 seconds when that read keeps failing. It tries again every 30 seconds, and stops 10 minutes after the agent finished or failed.
- A sub-agent of a sub-agent now shows on the Overview board, as a sub-agent of the top agent. When it waits on you or fails, it moves that agent's card up like any sub-agent. Agents whose parents point at each other now get their own rows instead of being hidden.
- A click between Snooze and Close on an Overview card no longer opens the agent. The Overview docs no longer say that Close never asks first, because Herdr can ask before it closes the pane.

## [1.24.0] - 2026-12-08

### Added

- The Overview board has a Close button on each card and on each Snoozed row, shown on hover next to Snooze or Reopen. It closes the agent's pane, or ends its terminal when it has no pane, so you can get rid of an agent you no longer need without opening it. On a card that a sub-agent moved, it ends only that sub-agent.

### Changed

- Argus needs Herdr 0.1.21 or later.
- The Argus tab bar follows Herdr 0.1.21: when tabs overflow, it shows how many tabs are hidden on each side instead of a scrollbar. The popup that lists the hidden tabs shows each agent's account icon, like the tab row. The Settings button's update dot also shows an available update, except while Herdr downloads it automatically. Run `node scripts/build-layout.mjs` after you update so the layout gets the change.
- The popup that lists the hidden tabs shows each agent's account icon as soon as it opens. Every agents list now shares the accounts it has found, so a new list does not show the Claude icon first or run `ps` again for the same process. Props to [@kdo](https://github.com/kdo) for this fix ([#70](https://github.com/s3rgiosan/argus/pull/70)).
- The Argus toolbar now adapts to the room, like Herdr's Files and Changes buttons. With `toolbar.display` set to `"both"`, it shows icons and labels while the tab bar has room, then icons only with tooltips when the window gets narrow, and its block shrinks to match. `"icons"` and `"labels"` stay as set. Run `node scripts/build-layout.mjs` after you update so the tab row shares its width. When the window is too small for every button, the toolbar shows a "N ›" chip that lists the buttons that do not fit, like Herdr's hidden-tabs chip. Props to [@kdo](https://github.com/kdo) for this feature ([#68](https://github.com/s3rgiosan/argus/pull/68)).

## [1.23.2] - 2026-12-07

### Fixed

- The Pull requests and Issues panels no longer trip GitHub's secondary rate limit as easily. Each panel now runs its GitHub searches one after the other instead of together. When GitHub still refuses a call for a rate limit, both panels stop their GitHub calls for 5 minutes, also when you press refresh, and longer if it happens again. Their lists stay as they were until the pause ends. They show one short note with the time the GitHub reads start again, in place of GitHub's long error.
- A failed GitHub search no longer empties Needs my review or Mine in the Pull requests panel. The panel keeps the last results for up to 15 minutes, as the Issues panel already did, and updates them from the repo lists it could still read. A kept list also keeps its "Showing the first 100" note in both panels.

## [1.23.1] - 2026-12-07

### Fixed

- Argus panels no longer draw their own rounded corners and border. The panel column now draws the corners, as Herdr does for its Files and Changes panels. With pane gaps off, the panels are square and line up with the rest of the window. Run `node scripts/build-layout.mjs` after you update so the panels get the change.
- Argus panel headers in the panel column now have Herdr's bare panel look: 32 px high, 12.5 px text, a medium title and no line beneath. Switching between Files or Changes and an Argus panel no longer changes the header height. Settings views in a panel use the same header.

## [1.23.0] - 2026-12-04

### Added

- You can turn Argus mods off and on while Herdr runs. The setting is `mods.disabled` in `argus.json`, a list of mod names. `argus-toolbar` and `argus-settings` always stay on, so you can always turn the others back on.
- `argus-settings`: the window opens on a Mods tab with one switch per installed Argus mod, in the look of Herdr's Settings. A switch saves at once, with the same check and safe write as Save. The editor moves to the `argus.json` tab.
- A mod that is off draws nothing and stops its timers, reads and watches. Its tab-row or sidebar block takes no space. Turned on again, it starts its work again without a layout rebuild.
- `argus-toolbar`: a mod that is off has no button, and its panel closes when it is open, also when it was open before Herdr started.
- `argus-stay-awake`: turned off, it stops keeping the display awake. The last `caffeinate` run ends within 120 seconds.
- `argus-jobs`: turned off, the Jobs engine starts and moves no step. Agents that run keep running in their tabs.
- `argus-space-groups` and `argus-space-style`: turned off, the Argus sidebar shows Herdr's plain space list, marks and Color item.
- `lib/mod-switch.js` reads `mods.disabled` and follows it in each mod copy. `lib/ui.js` has `settingsGroup` and `settingRow`, copied from Herdr's Settings. `createBoardSync` in `lib/board-sync.js` takes a `paused` check.
- `argus-dev-servers`: in the Argus sidebar, a space row ends with a dot when a dev server runs in that space. The dot has the colors of the dev servers block. With several servers in one space, it shows the worst state: red, then amber, then dim, then blue, then green. The narrow rail shows no dot. `build-layout.mjs` adds the dot only when `argus-dev-servers` is installed. While `argus-dev-servers` is off, the space rows show no dot.

### Changed

- The command palette still lists "Claude usage", "Open dev URL…" and "Space color and emoji…" while their mod is off, because Herdr reads palette entries from `mod.json`. Picking one shows a toast that the mod is off.
- `argus-dev-servers`: a server that prints no local URL and no error for 20 seconds, such as `tsc --watch`, gets a blue dot with the tooltip "Running, no web page". Before, its dot stayed dim as if it were still starting.
- `argus-dev-servers` also reads the `watch: …` panes of other projects on this computer: up to 8 of them every 15 seconds. It stores the state of each space in the shared key `argus-dev-servers.spaces`.

## [1.22.1] - 2026-12-04

### Changed

- `argus-jobs`: Mark done ends the step's agent before the next steps start.
- `npm test` runs `tests/*.test.js`, so Node 22 runs the tests too.
- The notes for Herdr app 0.1.20 say that it loads a symlinked mod folder, that `readTextFile` throws for a file over 1 MiB and that `localeCompare` still sorts names case-sensitively.

### Fixed

- `argus-dev-servers`: a send that times out no longer fails the row. The row shows "Waiting for the terminal…" and ignores Start until the command runs, or for 2 minutes, so the command cannot run twice.
- `argus-jobs`: a result file over 1 MiB stops its step with the note "The result is over 1 MiB.", because `readTextFile` throws for such a file.

## [1.22.0] - 2026-12-04

### Changed

- `lib/ui.js` has `textLink`, a small accent text link for a row. The checks "Show" and "Hide" link, the merged worktrees "Review" link and the worktree "Change" link in `argus-pull-requests` use it.
- `build-layout.mjs` takes mods that `install.sh --link` installed as symbolic links to folders.
- `build-layout.mjs` removes the files from its copies that no step writes any more.
- `uninstall.sh` keeps a layout when `herdr-app` is missing, its status cannot be read or the switch to the main layout fails. It prints why and the command that removes the layout by hand.
- `install.sh` keeps the old copy of a mod beside `mods/` while it installs the new copy, so Herdr never sees it as a mod.
- `herdr-version.mjs` prints a warning when `herdr-app --version` holds no version number.
- `herdr-diff.mjs` keeps the herdr-app clone in a per-user cache folder (`$XDG_CACHE_HOME`, `~/Library/Caches` or `~/.cache`) and stops when that folder belongs to another user.
- `herdr-diff.mjs` and its `TRACKED` list follow only the files of Herdr's main layout.
- `argus-claude-usage` has a "Claude usage" entry in the command palette.

### Fixed

- `argus-dev-servers`: each `hc` call times out, after 5 seconds for a read, a get or a label and after 15 seconds for a send, so a stuck call ends as a failure.
- `argus-dev-servers`: a hidden window skips the detection that runs every 10 seconds.
- `argus-dev-servers`: Restart splits the focused terminal when the pane it started from has closed.
- `argus-space-groups`: renaming a group that another window deleted shows "This group was deleted." and saves nothing.
- `argus-jobs`: an agent that cannot end no longer drops the other queued actions. A Clean up that follows keeps the folders with a note.
- `argus-jobs`: a Clean up that waits for ended agents is saved on the job, so whichever window holds the lock finishes it.
- `argus-jobs`: the default folder of a new job is the focused terminal's folder only when that terminal is on this machine.
- `argus-jobs`: a result file of 1 MiB or more ends its step as "needs you" with the note "The result is over 1 MiB."
- `argus-tsk`: every open window follows a new store folder that one window saved.
- `argus-tsk`: a closed window no longer reads the store again after a watch restart.
- `argus-pull-requests`: Review with agent and Check out fetch the pull request head into a ref of their own and delete it afterwards, so parallel fetches in the same clone cannot cause a false refusal.
- `argus-pull-requests`: the branch lists and the review threads (by file path) sort case-insensitively.
- `argus-pull-requests`: a merged list reply from `gh` that is not a list is reported as an unexpected reply and no longer counts as zero.
- `argus-pull-requests`: the README and the RECIPE state the right time after which a Review with agent start that has not finished is reported (about 22 minutes).
- `argus-issues`: an issue pane that failed to load reads the issue again on each poll.
- `argus-issues`: a failed read keeps its last lists per provider, for GitHub and for each GitLab host, and no longer shows the issues of another provider.
- `argus-claude-usage`: the shared data and alert state are written only when they change, so an unchanged read no longer renders every mod.
- `argus-claude-usage`: a "fetching" mark that a quit left behind clears when the mod starts.
- `argus-agents`: the read timers of closed agents and folders are removed.
- A new worktree of a known project is followed at once by Follow space.
- A signed-out GitLab host shows the failure text for its repos.
- An `argus.json` whose `pullRequests`, `pullRequests.review` or `agents` section is not an object is reported as an error.
- The account icons keep the accounts of the last good read when a read fails.
- A JSON read that a size limit cut falls through to the next reader of an account file.
- Space groups keep the members of a space on a machine that is not ready until that machine lists its spaces.
- A GitLab default branch read checks its reply the same way as the other GitLab reads, so an error shows the standard note.
- `check-commits.mjs` prints one line for a usage error or a range error.

### Removed

- `build-layout.mjs` no longer writes `argus-spaces`, `argus-agent-list`, `argus-tabs` and `argus-pane`, the copies of Herdr's older mods. It removes those folders when each is a real folder with the Argus marker in its `mod.json`.

## [1.21.0] - 2026-12-04

### Added

- `argus-dev-servers`: a block at the bottom of the sidebar with one row per dev script of the focused project. It finds scripts in `package.json` (with npm, pnpm, yarn or bun), `deno.json`, `composer.json`, a Makefile, a justfile, Rails' `bin/dev` and Django's `manage.py`. A row starts the script in a `watch: <folder>` pane below the focused terminal, stops and restarts it, shows a dot for whether its URL answers, and opens that URL. "Open dev URL…" in the command palette lists the URLs of every running server. The Argus layout places the block above the sidebar footer when the mod is installed. Props to [@kdo](https://github.com/kdo) for this feature ([#51](https://github.com/s3rgiosan/argus/pull/51)).
- A "Folder in pane headers" switch in Settings › Look for the Argus layout. Off, the pane headers leave out the folder and git branch.
- A "Branch in space rows" switch in Settings › Look for the Argus layout. On, the sidebar shows the repo and git branch after each space's name again. It is off by default, as before.
- A new mod, `argus-space-style`, sets the color and the emoji icon of a space from the command palette ("Space color and emoji…"). It offers Herdr's 6 theme colors, 12 more colors, a `#rrggbb` field and Automatic, and an emoji picker with search and categories. The color goes to Herdr's own space colors, so every Herdr sidebar and the space picker show it. The emoji is kept apart from the space's name, in the shared value `argus-space-style.emojis`, for a sidebar to draw as the space's icon. Props to [@kdo](https://github.com/kdo) for this feature ([#50](https://github.com/s3rgiosan/argus/pull/50)).
- In the Argus layout, with letter marks, the sidebar draws a space's emoji as its mark, and the space menu has "Color and emoji…" in the place of Herdr's Color item. The item opens the Space style popup for that space. `build-layout.mjs` adds these hooks to `argus-sheet-side` when `argus-space-style` is installed.
- With `argus-space-style`, Settings › Look › Space marks in the Argus layout reads "Letter or icon" for letter marks. In that mode the popup also offers No color, which draws the mark with no fill and keeps Herdr's color for color marks. With color marks, the space menu's item reads "Color" and the popup shows only the colors.

### Changed

- Review with agent creates the review worktree at the pull request head. Start fetches the head from origin and refuses when it is not the head commit that it read, so the worktree holds the pull request code that the agent can run and test. The built-in review prompt tells the agent that the worktree's HEAD is the head commit and lets it read the files in the worktree.
- Remove worktree, the Merged worktrees view and the board-read sweep delete a review branch with `git branch -D` when its reflog has one entry, because the branch did not move after Start made it. Any other review branch still gets `git branch -d`, so a branch with commits of its own stays.
- Argus needs Herdr 0.1.19 or later.
- The Argus layout follows Herdr 0.1.19's new main layout. `build-layout.mjs` writes `argus-sheet-side`, `argus-sheet-tabs` and `argus-sheet-pane`, copies of Herdr's new `sheet-side` sidebar, `sheet-tabs` tab row and `sheet-pane` pane header, with the same changes as before: no repo or branch text on space rows, space groups, account icons for Claude Code agents and tabs, and mod titles in pane headers. Each copy takes every file of Herdr's mod. Props to [@kdo](https://github.com/kdo) for this change ([#49](https://github.com/s3rgiosan/argus/pull/49)).
- The Argus panel column sits right after Herdr's Files and Changes panel, inside the rounded sheet, and takes that panel's look. The Pane gaps choices in Settings › Look change both panels the same way.
- Beside Herdr 0.1.19's tab row, the toolbar and the keep-awake button sit on the tab row's button line, with Herdr's button size and no line under the row. `lib/tab-bar.js` has `tabBarLook`, which reads the `tabRow` prop that the layout passes.
- `node scripts/herdr-diff.mjs` follows Herdr's main layout and the `sheet-side`, `sheet-tabs` and `sheet-pane` files, and checks the patches of the new copies.

### Fixed

- The Pull requests board deletes each `argus/review-*` branch that no worktree holds, with `git branch -d`, on every read. A review worktree removed with Herdr's Remove worktree no longer leaves its branch behind. A branch with commits of its own stays, and nothing is deleted while a review starts.

## [1.20.1] - 2026-12-03

### Fixed

- The Usage panel's limit bars fill with the share used, like the "This week by surface" bars, and the label reads "16% used". The tick marks the share of the window's time that has passed, so a fill past the tick means the limit runs ahead of the clock. Props to [@kdo](https://github.com/kdo) for the report.

## [1.20.0] - 2026-12-02

### Changed

- The Pull requests and Issues panels empty their filter field when the scope changes, when the focused space changes, and when the panel shows again after it was hidden or another panel was shown. A filter typed for one project no longer hides the rows of the next one.
- `lib/filter-watch.js` has `createFilterWatch`, which runs that check for a board. `lib/forge-board.js` has `clearsFilter`, and `lib/layout-tree.js` has `modShown`, which tells whether a mod's block is on screen in the shown layout.

## [1.19.0] - 2026-12-02

### Added

- The Pull requests and Issues panels show when the board was last read, in a line above the filter ("Read 5m ago"). The line turns red and asks for a refresh once the board is older than twice the refresh interval, so a board that stopped reading no longer looks current. The age counts from the last read that gave data, so reads that all fail (offline, `gh` signed out) do not make the board look current. Props to [@kdo](https://github.com/kdo) for this feature ([#39](https://github.com/s3rgiosan/argus/pull/39)).
- `lib/forge-board.js` has `readAgeLine`, `intervalLabel`, `workedAtOf` and `normalizeWorkedAt`, the boards keep `workedAt`, and `lib/ui.js` has `readAgeRow`, which draws that line.

### Fixed

- New worktrees made by Argus (`argus-issues` New worktree, `argus-pull-requests` New worktree, Check out and Review with agent, and `argus-jobs` worktree steps) go in a folder named after the owner and name of the origin repo, for example `<worktrees>/example-org/example-site/<branch>`, not after the checkout folder. Two checkouts with the same folder name, such as two `wp-content` repos, or a fork and its upstream, no longer share a worktree folder and clash on a branch name. A GitLab subgroup gives one folder per group. Without an origin, the checkout folder's name is used as before. Worktrees made earlier keep working where they are. Props to [@kdo](https://github.com/kdo) for this fix ([#38](https://github.com/s3rgiosan/argus/pull/38)).
- The Argus sidebar shows the New group button and the group headers only when `argus-space-groups` is installed. Without that mod the button opened nothing. Props to [@kdo](https://github.com/kdo) for this fix ([#37](https://github.com/s3rgiosan/argus/pull/37)).

## [1.18.0] - 2026-11-30

### Added

- The Overview panel shows each agent in Needs you, Failed and Finished as a card. A card shows the question and answers of a waiting Claude Code agent, the last screen lines of a failed Claude Code agent, or the recap or last reply of the last turn of a finished Claude Code agent. The panel reads only the screens of Claude Code agents.
- Each card has a strip of the agent's states in the last 2 hours, and chips for the branch, the lines added and deleted in its folder, and its open pull request with its checks. An Open button shows the agent.
- The Overview header shows how long agents waited on you in the last 2 hours, next to the number of working agents.
- Sub-agents show under their parent in the Overview panel. A parent whose sub-agent waits on you moves to Needs you, also from Failed or Snoozed, and its card shows the sub-agent's question. A parent whose sub-agent fails moves to Failed, also from Snoozed, when the parent does not wait or fail.
- A Claude Code card in Needs you shows the answers of a permission prompt one per line, and a click answers the agent. Overview reads the screen again first and answers only when the agent still shows the same prompt.
- Working lines in the Overview panel show a Stop button on hover, which presses the agent's stop key. The Stop icon is Herdr's own icon when Herdr ships it.
- A snooze on a card that a sub-agent moved applies to the sub-agent and puts the parent in Snoozed. Reopen on that row removes the sub-agent's snooze.
- Overview cards of Claude Code agents show the last prompt you gave the agent, or the sub-agent's task on a card that a sub-agent moved.
- Only one open copy of the Overview panel reads the agent screens and git folders. Its read lock lasts 20 seconds, so a new copy reads within 20 seconds after Herdr restarts.
- A new Jobs mod runs one job with several agents from a template in `argus.json` (`jobs.templates`). Each step's agent starts in its own tab of the job's space, and its result file passes to the steps after it. Steps can run at the same time, each in its own git worktree, and the job stops after the steps marked `wait` until you send it on.
- The Jobs panel shows each job with a line per step, and buttons to open a step, open and edit its result, send it on, retry a step, mark it done, pause, stop and clean up the job. Open shows only while the step's terminal has a pane. Clean up ends the job's agents that are still open and waits until Herdr shows them ended before it removes the folders, and it keeps a worktree with uncommitted changes. A step whose agent waits for you, for example at Claude Code's folder trust prompt, shows in Needs you until you answer it.
- Claude Code asks to trust a job folder once per account and per repository, and a worktree of a trusted repository does not ask. Jobs never answers the prompt for you.
- The Settings window checks `jobs.templates` and refuses a template with repeated step ids, an unknown `after` step, a cycle, an unknown key, or an `account` that is not an absolute or `~/` folder or that sits on a step whose agent is not `claude`.
- Overview cards and working lines show a chip with the job and step of an agent that Jobs started.
- The generated layout adds a block with no size, `argus-jobs-engine`, to the tab row when the Jobs mod is installed. The block starts the Jobs engine with the window, also when the Jobs panel never shows.

### Changed

- Working agents in the Overview panel show in an open section, one line each, with their last action and a small state strip.

## [1.17.2] - 2026-11-26

### Fixed

- The Pull requests and Issues panels show a "Showing the first 100 …" note only in a scope that shows the cut list. Before, the note of one repo showed in the scope of every other repo.

## [1.17.1] - 2026-11-25

### Fixed

- Review with agent shows a Claude Code account once when `agents.accounts` maps it to a `programs.json` agent. The account's tile shows that agent's icon and starts with its command, and the account's review settings still apply.

## [1.17.0] - 2026-11-25

### Added

- The tab bar of the Argus layout uses `argus-tabs`, a copy of Herdr's `tabs` row. A tab led by a Claude Code agent on an account that `agents.accounts` maps shows that account's icon, as the agents lists do.

### Changed

- Buttons in every Argus mod stop the left mouse press, so a press on a button does not reach the element under it. The Back button of each Settings page has a tooltip.
- The icon buttons of the Tasks panel and pane have tooltips.

### Fixed

- A checkout or a review worktree removal running in one Pull requests view shows in the others, which do not start it again.
- The Tasks pane reads "In Review" right after Request Review, not "Blocked".
- Runs after names the real reason when a task cannot be added: the task itself, or a task already in the list.
- The Tasks pane does not write a picked status while `herdr-app check` runs.
- The New worktree view reads the Branch list again on every open, so the "worktree" marks show on every tab.
- Remove worktree in the Review agent section refuses a worktree that a space has open.
- A GitLab GraphQL reply with errors counts as a failed read in the merged worktrees count and view.
- A review start or a pull request action with slow CLI or git runs is no longer reported as stuck before its timeouts end.
- The issue pane uses Herdr's icons when Herdr ships them.
- Open as a pane in the Usage popup focuses the Usage pane that the tab already has.
- `usage.sh` ends with "No usage reply" when Claude Code exits at once.
- Closing the Settings window while it reads `argus.json` leaves no editor behind.
- `scripts/uninstall.sh` and `install.sh --prune` remove the links that `install.sh --link` made.
- The commit hook says so when `node` is missing.

## [1.16.0] - 2026-11-24

### Added

- `scripts/update.sh` pulls the clone and runs `install.sh`. It stops when the clone has local changes.
- `scripts/uninstall.sh` removes the Argus mods, the copies of Herdr's mods and the Argus layouts, and keeps `argus.json`.
- `install.sh --prune` removes installed Argus mods that the repo no longer has.

### Changed

- `install.sh` checks the Herdr version against `herdr` in `package.json` and stops when Herdr is older. With no mod names, it also builds the Argus layout, and shows it on the first install; `--no-layout` copies the mods only.

## [1.15.0] - 2026-11-24

### Added

- A new mod, `argus-settings`, adds a Settings window that shows `argus.json` in Herdr's code editor. Open it with `mod.open:argus-settings`, for example from a key in `keys.json`. Save checks the text with the rules the mods use and shows what is wrong. It does not overwrite a change made to the file by another program, and Revert reads the file again.
- The command palette has an **Argus settings** entry that opens the Settings window.
- The new `agents.accounts` setting in `argus.json` maps a Claude Code account folder to a `programs.json` entry. The Argus agents list in the sidebar (`argus-agent-list`, a copy of Herdr's `agents` list) and the Overview board show that entry's icon for the account's agents.

### Changed

- Argus needs Herdr 0.1.18 or later.
- The `argus.json` checks of `argus-toolbar` and `argus-pull-requests` moved to `lib/argus-file.js`, with no change in behavior.
- The review agent of `argus-pull-requests` may now post a comment, an approval or a change request, after the person approves the exact text, where it goes and the review event in the agent's conversation. Commit, push and merge stay banned.
- The review agent may write report files in the dot folders that the new `pullRequests.review.reportFolders` setting in `argus.json` names, for example `.drafts`. The setting refuses `.git`, `.github`, `.gitlab`, `.claude`, `.githooks`, `.husky` and `.vscode`.

### Fixed

- A scroll up in the Spaces list of the Argus sidebar no longer runs away past the top. The list still brings the active space into view when you switch spaces, and when the list gets shorter.
- In `argus-tsk`, Follow space no longer shows the desk tasks when the focused space is in no tsk project. The board shows "No tasks for this space", and a captured task starts a project at the space's git repo root.

## [1.14.0] - 2026-11-23

### Added

- The Argus sidebar has space groups, such as "Personal" and "Work". A New group button in its title row makes one, and each group gets a header that folds. Spaces without a group show under "No group".
- A new mod, `argus-space-groups`, holds the group popups. The options button on a group header (or a right-click) opens Add spaces…, Rename, Move up, Move down and Delete group.
- A drag of a space onto a group header, or onto a space in another group, puts it in that group.
- A group belongs to the repo of a space, so worktree spaces stay with their repo and a repo that opens again comes back in its group. A space outside any repo is grouped on its own until it closes.
- Herdr's space order follows the groups, so the rail numbers match the sidebar. When two Herdr apps with different groups move the same spaces back and forth, the sidebar stops sorting that machine until the groups or its spaces change.
- `scripts/build-layout.mjs` prints "the sidebar has no groups" and writes the sidebar copy without groups when the group hooks no longer fit Herdr's sidebar.
- `scripts/herdr-diff.mjs` shows what changed in Herdr between two versions: the release notes, the changed shipped files, the diff of each file Argus follows, and whether the `argus-pane` and `argus-spaces` patches still apply.

### Changed

- Argus needs Herdr 0.1.17 or later.
- The Overview board of `argus-agents` keeps a leading emoji in an agent's title, and drops the status marks ✋ and ⏳, as the agents list of Herdr 0.1.17 does.

### Fixed

- The pane header of a pull request, issue or task pane shows a name given with Rename in Herdr's pane menu, in place of the item title.

## [1.13.0] - 2026-11-22

### Added

- A new mod, `argus-issues`, shows GitHub and GitLab issues in an Issues panel. It reads through `gh` and `glab` and writes nothing to GitHub or GitLab.
- The scope list of `argus-issues` has three choices. Show picks Assigned to me, Created by me, Mentions me or All open. In picks Follow space, All repos or one project of your open spaces. Group by picks Repo, Assignee or Label.
- The `argus-issues` board groups issues by repo by default. Grouped by assignee or label, an issue shows under each of its assignees or labels, and issues without one show under "No assignee" or "No label". Each group heading has a count, issues show newest update first, and the filter field matches the title, number, author, labels and assignees.
- Mentions me in `argus-issues` is GitHub only, because GitLab has no search for mentions. A line says so when the scope holds a GitLab project.
- A click on a row of `argus-issues` opens the issue in a pane beside the terminals. The pane shows the state, who opened it and when, the assignees, labels and milestone, and folding Description and Comments sections rendered as Markdown.
- Comments that GitHub hid show without their text in the `argus-issues` pane, and GitLab internal notes get an "internal" chip. Links open with Herdr's `cx.open_url`, only for http and https.
- The `argus-issues` pane header shows the issue's place in the list, with arrows for the previous and next issue, and Open in browser.
- New worktree in the `argus-issues` pane footer starts a worktree on the issue's branch (its number and a title slug) in the local checkout of its repo, and opens its space, as the Issue tab of the `argus-pull-requests` New worktree view does. Without a local checkout of the repo, the footer says so and the button is off.
- `argus-issues` takes its `gh` and `glab` commands from the shared `argus.forge` key, and keeps its refresh interval and Conversation order in `argus-issues.settings`.

- New mod `argus-agents`, labeled Overview: a board of the agents that need you, in sections for Needs you, Failed and Finished, with counts and the time each agent has been in its state. A click on a row shows the agent.
- A finished agent stays on the board after you look at it, until it works again or you snooze it. An agent that finishes while its pane is the focused pane and Herdr is in front goes to Idle instead. Failed lists agents whose program reports an error status.
- The Overview board has folded lists after the open sections, each with a count: Working, Idle, Older and Snoozed. A finished row older than 1 hour moves from Finished to Older.
- Snooze a row for 1 hour, 3 hours, until tomorrow morning (09:00, or 09:00 the same day when you pick it before 09:00) or until the agent changes. A snooze also ends when the agent's state changes. Snoozed rows wait in the Snoozed list with their end time, and Reopen puts a row back.

### Changed

- The built-in review prompt of `argus-pull-requests` puts the title, author and branches between `<<<pull-request>>>` and `<<</pull-request>>>` lines. The quoted values also write `<`, `>` and some invisible and control Unicode characters as `\uXXXX`.
- The built-in review prompt checks the head commit before and after the review, reads the pull request only at that commit, forbids git commands that change the worktree except `git fetch`, and stops without a review when a check or a command fails.
- On GitHub, `{{viewCommand}}` of `argus-pull-requests` also asks for `baseRefOid`.
- The `argus-pull-requests` board shows "1 merged worktree" or "N merged worktrees", without "can be removed".
- The `argus-pull-requests` board puts a GitHub pull request in Needs work when a reviewer's latest review requests changes, and its row shows "changes requested". GitLab board lists carry no reviewer data.
- The pull request pane of `argus-pull-requests` reads again when its board row changes. When no board copy reads, it reads on its own once each refresh interval.
- The merged worktree count of `argus-pull-requests` reuses its merged pull request list for up to 15 minutes while the set of worktrees stays the same. The refresh button reads it again.
- The Merged worktrees view of `argus-pull-requests` runs at most 4 commands at once and makes fewer forge calls, because the merged list of the project answers where it can.
- A folder that was not a repo, or had no remote, is probed again on each scheduled read of `argus-pull-requests`. A repo is probed again after 10 minutes. A probe that timed out is tried again once each refresh interval.
- A GitLab host other than `gitlab.com` needs a glab login in `argus-pull-requests`. Without it, the note "<host>: no glab login for this host" shows, the repos of that host leave the board until a read finds a login.
- A GitHub remote needs exactly `owner/repo` in `argus-pull-requests` and `argus-issues`, made of the clean path parts. A host or a path part that starts with `-`, or a path part `.` or `..`, is not a project. `github.com` with a port other than the default of its protocol is not a project (`ssh.github.com` allows 22 and 443).
- The GitLab discussion limit note in `argus-pull-requests` reads "Showing the first 100 discussions.".
- An account in `argus-claude-usage` keeps its last good usage after a failed refresh and adds the line "Last refresh failed · <reason> · <ago>". A good reply removes the line. A good reply older than twice the interval plus one minute is not kept.
- `argus-claude-usage` keeps the accounts it found for 1 hour, but looks for accounts again on the next refresh when the last search found none. The refresh button, a change of the extra folders and a forced refresh find them again.
- `argus-toolbar` reads `argus.json` each time it starts a new watch, so a save between two watches is not missed.
- `scripts/install.sh` copies a mod into a temporary folder beside `mods/` and then swaps it in, so a failed copy, or a failed move into place, keeps the earlier install. It fails on a partial file list and gives the installed folders the normal mode, not 0700.
- `scripts/sync-lib.mjs --check` fails on a lib copy that no module of the mod imports. The copy mode prints a warning.
- The `gh` and `glab` commands of `argus-pull-requests` live in the shared-state key `argus.forge`, so other forge mods use the same commands. While that key is missing, the commands come from `argus-pull-requests.settings`, and the next save of the fields writes `argus.forge`.
- Links in `argus-pull-requests` and `argus-claude-usage` open with Herdr's `cx.open_url`. The `open` and `xdg-open` commands are gone, and a link that does not open shows no error line.
- The GitLab username for the New worktree Issue tab of `argus-pull-requests` is read once and kept until the refresh button.
- `argus-claude-usage` writes its read lock again only when less than half of its time is left.
- Shared code moves to `lib/`: the git remote and project helpers (`remote.js`), the `gh` and `glab` helpers (`forge-cli.js`, `forge-settings.js`, `forge-runner.js`), the forge board helpers and board sync (`forge-board.js`, `board-sync.js`), worktree planning and creation (`worktree.js`, `worktree-runner.js`), home path helpers (`paths.js`), the profile file access (`profile-io.js`), the process limiter (`pool.js`), the lock renewal and release (`sync.js`), and the popup menu, settings field, pane and row blocks (`menu.js`, `ui.js`, `pane.js`). `argus-pull-requests`, `argus-tsk` and `argus-claude-usage` use them in place of their own copies.
- `scripts/sync-lib.mjs` also copies the lib files that a used lib file imports.
- `argus-pull-requests` loads Herdr's own chevron-right and plus icons when Herdr ships them, and `lib/icons.js` lists clock for the mods that use it.
- `lib/forge-board.js` also holds the board settings (refresh interval and Conversation order), the 15-minute keep time of failed lists, the item groups by several values, and the item pane title. `lib/forge-cli.js` also holds the string list check. `argus-pull-requests` uses them in place of its `locate.js` and its own copies. The pane order of `shownOrder` counts an item that shows in several groups once.

### Fixed

- Approve and Request changes on GitHub in `argus-pull-requests` read the head commit of the pull request first, then post the review through the REST API on the commit you saw (`commit_id`). GitLab Request changes reads the head commit too. When it moved, they stop with "The pull request has new commits. Review them, then try again.". When the read fails, they stop with "Could not read the head commit of the pull request.". Comment is not checked.
- A repo of `argus-pull-requests` whose list fails keeps its pull requests from the last good read for up to 15 minutes, and the failure note still shows.
- An unexpected read error in `argus-pull-requests` shows as the note "Could not read the pull requests: …".
- The pane of `argus-pull-requests` clears the Start request from shared state when it takes it.
- `argus-tsk` keeps its last rows and shows the error "tsk printed output that is not a JSON task list." when `tsk` exits with 0 and prints something else.
- `argus-tsk` uses the first tsk install that is new enough, and reports "too old" only when none is.
- `argus-tsk` refuses a project title that starts with a dash with "A title cannot start with a dash.".
- The store change check of `argus-tsk` tries GNU `stat` first, so it works on Linux.
- `usage.sh` in `argus-claude-usage` removes only the stale temp folders of the current user, and checks twice a second with the same timeout.
- The old-key move of `argus-claude-usage` does not run during `herdr-app check`.
- `scripts/build-layout.mjs` writes its files, and the preview image, atomically and refuses an `argus-pane` or `argus-spaces` folder that is a symbolic link.
- The `argus-stay-awake` README gives the right time the display stays awake after the last agent finishes: up to about 2 minutes.
- The refresh and settings buttons of `argus-pull-requests` and the icon buttons of `argus-claude-usage` have tooltips.
- Every task that `argus-tsk`, `argus-claude-usage` and `argus-toolbar` start with `cx.spawn` waits one tick first, as Herdr app 0.1.16 needs.
- `tildePath` keeps a path as it is when there is no home folder, and ignores a trailing slash on the home folder, in every mod.
- A GitHub repo that has issues turned off shows no issues in `argus-issues` and adds no failure note.
- An empty list in `argus-issues` and `argus-pull-requests` says that the issues or pull requests could not be read only when no read that fills the scope worked. When one repo fails and the other reads work, the list shows "No open issues here" or "No pull requests here" under the failure note.
- The pane header of `argus-issues`, `argus-pull-requests` and `argus-tsk` shows the number and title of the picked item as soon as the pane switches to it. The title comes from the board row, so it shows while the item loads.
- The snooze menu of `argus-agents` is 250 px wide, as Herdr's new-tab menu, so "Tomorrow morning" shows in full next to its wake time.
- Group by in the `argus-issues` scope list stays at the bottom of the list, and Show and In scroll above it, so Group by shows with many projects in the open spaces. `menuPopup` in `lib/ui.js` takes `head` and `foot` parts that stay in view around the scrolling list.
- The Issue tab of the `argus-pull-requests` New worktree view shows an empty list for a GitHub repo that has issues turned off, with no error.
- Threads and Assignees in the `argus-tsk` scope list stay at the bottom of the list, and In scrolls above them, so they show with many projects. Long Threads and Assignees lists scroll on their own and leave In room for three rows.
- A glab login check that fails for a reason other than a missing login, such as a network error, keeps the GitLab repos of that host on the boards of `argus-issues` and `argus-pull-requests`. A signed-out host or a failed check is checked again on the next read.
- Merged worktrees in `argus-pull-requests` offers nothing for a repo whose default branch cannot be read, and shows a note that names the repo.
- The merged worktree count of `argus-pull-requests` falls back to GitHub or GitLab when git cannot name the default branch, and keeps no failed read until Refresh. Refresh also clears the cached merge methods.
- A Read again in New worktree of `argus-pull-requests` that you press during a running read runs once more, so the list shows the newest result.
- Each GitHub search in `argus-issues` (Assigned, Created, Mentions) has its own read. A failed search shows the failure text for its own Show even when another search worked, and keeps its last issues for 15 minutes.
- `argus-agents` drops an entry 7 days after the agent was last seen, not after its last change. A second finish within one refresh counts as a new finish, and shows in Idle when the agent is watched.
- A missing `gh` or `glab` is looked up again after 60 seconds in `argus-pull-requests` and `argus-issues`. The first save of the fields writes `argus.forge`, even when the values equal the fallback.
- New worktree in `argus-pull-requests` and `argus-issues` checks the default branch name (`git check-ref-format --branch`, no leading `-`) and counts an invalid one as unknown. Its fetch uses `--`. It reads the default branch only when it cuts a new branch, so opening an issue worktree or reusing a local branch needs no default branch. A branch name of only dots gets a hash folder name, and `worktrees.directory` is used without its surrounding spaces.
- The commit check (`scripts/check-commits.mjs`) ignores the diff below the `git commit -v` scissors line, treats only real trailers as trailers (a body line `Note: text` passes and a wrapped trailer is refused), and accepts `Revert "…"` subjects.

### Security

- Review prompt values of `argus-pull-requests` cannot close the pull request data block, because `<` and `>` are escaped in them.

## [1.12.0] - 2026-11-20

### Added

- Review with agent in `argus-pull-requests` takes settings for each Claude Code account under `pullRequests.review.accounts` in `argus.json`, keyed by the account folder, such as `~/.claude-work`.
- The `instructions` of an account pre-fill the Extra instructions field when the dialog opens and when you pick another agent. The field changes only while it is empty or still holds the last pre-filled text, so text you typed stays.
- The `promptFile` of an account replaces the global `promptFile` for reviews started with that account. An error about a prompt file names the setting that holds it.
- An account key that is empty, not an absolute or `~/` folder, `__proto__`, or the same folder as another key stops the pre-fill, and Start fails with an error that names the key.

## [1.11.0] - 2026-11-20

### Added

- The `argus-pull-requests` board notices merged worktrees on its own. When the scope has some, the top of the list says how many can be removed, with a Review link that opens Merged worktrees. Each board read checks one list of merged pull requests per repo that has worktrees, and nothing is removed without the view's confirm list.

## [1.10.0] - 2026-11-20

### Added

- The `argus-pull-requests` board has a `+` button ("New worktree") right of the filter field. It opens a view that starts a git worktree, and its Herdr space, from a remote branch, a pull request or an issue, for GitHub and GitLab.
- The view shows one repo, the followed space's repo or else the first, until you pick another. A scrolling list shows the repos, and a repo that leaves the scope gets a note.
- The Branch tab lists the remote branches without the default branch. A branch that has a worktree shows "worktree" and a pick opens its space. Any other pick checks the name, fetches the branch and adds a worktree. A local branch of the same name moves up to the remote when it is only behind, and a note tells how far it is ahead or behind otherwise.
- A new branch from a remote branch gets its upstream set after the worktree exists, and a single-branch clone gets a fetch refspec. A failed create deletes the branch it made.
- The Pull request tab lists the open pull requests of the repo on the board and a pick runs Check out in a worktree.
- The Issue tab lists the open issues assigned to you, up to 50. A pick adds a worktree on a new branch named after the issue number and title, cut from the fetched default branch, or uses the branch when it exists locally or on the remote.
- Pull request and Issue rows show "worktree" when a worktree for their branch exists in the Branch list of the repo.
- The filter field narrows the list, shows "Nothing matches the filter" when it hides every row, and Enter picks the only row left.
- One create runs at a time across the tabs. Read again keeps the old rows while it reads, and it is hidden on the Pull request tab.
- The view reads only from GitHub and GitLab, and writes nothing to them.

## [1.9.0] - 2026-11-20

### Added

- The `argus-pull-requests` panel has Merged worktrees, opened from Settings under Worktrees. It lists the worktrees of the repos in scope whose pull request is merged and ticks those that may go. It greys the rest with a reason: locked, changes, submodules, unsaved commits, open in a space, an open pull request, a merge into another branch, or newer commits. A worktree with ignored files starts unticked, with the files in its tooltip.
- Remove checks each worktree again just before it goes, removes it without force, and deletes the local branch only when its last commit is the one the pull request merged. The row being removed shows "removing…", and each row ends with its result in a colour. The results stay until Done.
- Merged worktrees takes keyboard focus when it opens. Escape goes back to the board, and Enter removes the ticked worktrees.

### Changed

- The shared `row` block in `lib/ui.js` takes a `hover` option, which is on by default.

## [1.8.0] - 2026-11-20

### Added

- The `argus-pull-requests` pane shows file comments under their review, with the file, the line and whether the thread is open or resolved, for GitHub and GitLab.
- The pane header shows the pull request's place in the board's list, with arrows to move to the previous or next one.
- Merge ▾ lists the merge methods the repo allows, with your default marked.
- Comments, file comments and the description render as Markdown, and people show by their display name.
- `pullRequests.review.promptFile` in `argus.json` replaces the built-in review prompt with your own file, with placeholders for the pull request.
- The review dialog shows a help line under each field.
- A check in the pull request pane opens its run or job page in the browser.

### Changed

- The built-in review prompt lets the agent create new files for its report, but not in folders whose names start with a dot, and the agent must not run the files it creates. It still forbids editing or deleting the repository's files, commits, pushes, comments, approvals, requests for changes and merges.
- The pane leads with a verdict in the board's words (Ready to merge, Needs work, Waiting on review, Draft, or Merged and Closed) and the reasons in one line.
- The pane's checks, reviews, review agent, description and conversation are folding sections. Sections that need you open by themselves, and your choice stays per pull request.
- A footer holds Review with agent, Merge ▾ and a ⋯ menu with Comment, Approve, Request changes, Check out in a worktree and Open in browser.
- Every review shows in the conversation with its state, also an approval without text. A comment review with no text and no file comments of its own is left out, because its replies show in their threads.
- GitLab merge requests read their discussions in place of their notes.
- The verdict names a draft and a merge state that is not known yet, uses display names, counts one check in the singular, and gives a line of its own when a group other than Ready to merge has no reason. A reviewer's open request for changes moves a pull request that is not a draft to Needs work.
- The Reviews summary counts reviewers who only commented.
- A section you folded opens again when its default changes, for example when a check fails after you closed Checks while all checks passed.
- The area above the pane footer is at most 260 px tall and scrolls, and the footer stays in view.
- A name in the pane is cut short when it is long, and its tooltip shows the login. Markdown ids follow the content, not the list position.
- A link in a comment or the description opens in the browser.
- The panel's empty-list message points to the notes only when a failed read belongs to the scope you look at.
- Start refuses a repo or host with characters that the review prompt cannot put in a shell command. A prompt file without `{{base}}` skips the base branch check, and `promptFile` must be an absolute or `~/` path, without a NUL character and at most 100000 characters.
- Placeholder names in a prompt file are case-sensitive, and `{{head_sha}}` or `{{base-branch}}` are refused as unknown.
- A check link with whitespace is dropped, and a GitLab check link keeps the origin of the merge request's own web URL.
- Secondary buttons have the size of primary buttons (32 px high, `input` border), and icon buttons in the pull request pane use the shared 26 px button.
- Field labels are 12 px semibold and help lines are 11 px dim in the review dialog, the Block and Request Review forms, and the settings views. Text boxes use 12 px text.
- The scope and status dropdowns, the review check chips and the error lines look the same in every Argus panel, and the Tasks header follows the Pull requests header.
- The review dialog uses the padding and the title and text sizes of Herdr's dialogs, and notes in the pull request pane use 11 px text.

### Fixed

- A login such as `constructor` or `__proto__` keeps its display name and no longer returns an Object property.
- The ⋯ menu closes after Open in browser, and an earlier error clears at once.
- The Review agent summary and its default state ignore a run that you removed.
- The folder watch runs its git probes four at a time, and the board read keeps folders that the watch added while it ran.
- The review dialog message for a stuck start points to the Review agent section.
- An empty pull request list after a failed read says "No pull requests could be read. See the messages above." in place of "No pull requests here".
- With Follow space, a new space shows "Reading this space…" until the board knows its folder, in place of "This space is not a GitHub or GitLab repo." while its pull requests load.

## [1.7.0] - 2026-11-20

### Added

- The `argus-pull-requests` pane has Review with agent. Its dialog starts an installed coding agent in a new worktree from the main checkout, with a read-only review prompt that checks the pull request with `gh` or `glab` before it reads the changes.
- Claude Code shows once per account in the dialog, with the names from the Usage panel, and takes a model.
- `pullRequests.review.instructions` in `argus.json` adds instructions to every review prompt.
- A board row shows a dot when a review agent worktree exists for it, and the pane lists those worktrees with Open space and Remove worktree.
- The `argus-pull-requests` settings have a Conversation choice, Oldest first or Newest first, for the comments in the pull request pane.

### Changed

- The keep-awake button shows a full coffee cup while it keeps the display awake, and an empty cup while it is off.
- Claude Code account discovery moved to `lib/accounts.js`, shared by `argus-claude-usage` and `argus-pull-requests`.

## [1.6.0] - 2026-11-19

### Added

- The Argus layout uses `argus-spaces`, a copy of Herdr's sidebar that `scripts/build-layout.mjs` writes again on every run. A space row shows no repo or branch text after its name, and the ahead and behind counts stay. When the copy cannot be made, the script says why and the layout keeps Herdr's sidebar.

### Changed

- `scripts/build-layout.mjs` writes the pane header copy and the sidebar copy through one writer, with the same checks for both.

### Fixed

- In the `argus-pane` header, a long title shrinks and truncates, so the split, zoom and close buttons show on hover in a narrow pane.

## [1.5.0] - 2026-11-19

### Added

- The Argus layout uses `argus-pane`, a copy of Herdr's pane header that `scripts/build-layout.mjs` writes again on every run. A pull request pane shows "#12 · <title>" and a task pane shows "T12 · <title>" in place of the mod name. When the copy cannot be made, the script says why and the layout keeps Herdr's header.

## [1.4.1] - 2026-11-19

### Fixed

- On GitLab, Request changes lists your pending review comments first, because a publish sends all of them. It refuses when other comments are pending, so a comment is never posted twice and a comment you left on GitLab is not sent with it.
- After a failed publish on GitLab, a Submit publishes the kept comment only when the comment box still has the same text, and refuses a changed text.
- Merge sends the head commit that the confirm showed, so commits pushed after the confirm opened make the merge fail.
- A review action runs once per pull request across all panes, and its buttons are off in every pane while it runs.
- After any review action, failed or not, the board reads again.
- After a successful comment, the comment box keeps text you typed while the action ran.
- A comment that was sent no longer comes back when you switch pull requests while it runs.
- The pane reads your GitHub login again after 5 minutes, so `gh auth switch` reaches the own pull request check, and a failed read is not repeated before every detail read.
- In the scope popups, a click moves the keyboard highlight to the clicked row, and a picked project without pull requests or tasks keeps its row and tick.
- In the Tasks scope popup, the keys work again when the project being renamed leaves the list.

## [1.4.0] - 2026-11-19

### Added

- The `argus-pull-requests` pane has Approve, Request changes, Comment and Merge buttons for an open pull request, run through `gh` or `glab`. The pane reads the pull request again after each action and shows the CLI's message when one fails.
- Request changes and Comment open a comment box, and an empty comment is not sent.
- Approve and Request changes are off on a GitHub pull request you opened, with a note that says why.
- Merge asks first, naming the pull request, the base branch and the merge method. On GitHub it uses your default method when the repo allows it, else the first allowed of merge commit, squash and rebase. On GitLab it sends no method flag, only `--squash` when the merge request is set to squash.
- Merge, and Approve on GitLab, go through only when the pull request head is still the commit the pane shows.
- The `argus-pull-requests` scope has two separate choices: Show (Needs my review, Mine or All open) and In (Follow space, All repos or one project). For example, you can list the pull requests that need your review in the focused space's repo. A saved scope carries over.
- The `argus-tsk` scope has three separate choices: In (Follow space, Desk, All Projects or one project), Thread and Assignee. For example, you can list one assignee's tasks in the focused space's project. A new task gets the scope's thread and assignee. A saved scope carries over.
- The scope popups of `argus-tsk` and `argus-pull-requests` stay open after a pick, so you can set each choice. Follow space is the first In row, and the projects are indented under All Projects or All repos.
- `lib/ui.js` has a shared multi-line text box, used by `argus-tsk` and `argus-pull-requests`.

## [1.3.1] - 2026-11-19

### Changed

- The `argus-panel` column copies its width and its drag limits from the `panel` block in Herdr's `main.json` layout, and falls back to 368, 280 and 900 px when that block is missing. The expand button of `argus-tsk` still goes to the column's maximum and returns to the saved width, else to 368 px.
- The toolbar measures its rendered buttons and resizes its block to that width, so the block fits any font size or label. Its buttons stop the left mouse-down like Herdr's own buttons.
- The keep-awake button is Herdr's square 26 px icon button and toggles on click. When on, it uses the highlight of Herdr's open Files and Changes buttons.
- Section titles use Herdr's group heading style (11.5 px, medium, `dim`) and sentence case in every mod, for example "Needs you", "In motion", "On deck" and "Ready to merge".
- Count badges in the Pull requests and Tasks headers use the pill from Herdr's Changes header.
- Settings pages share one sub-header with Herdr's 14 px side padding, Herdr's Settings switch for toggles, and Herdr's Settings segmented control for "Refresh every".
- Secondary buttons use Herdr's raised style with a border and a hover, and text fields use 12 px text.
- The scope and status popups use Herdr's menu metrics and an accent check tick for the chosen row. Up and Down move the highlight, Enter picks the row and Escape closes the popup.
- A refresh in progress turns the refresh icon, as Herdr turns its own spinner, in place of the "updating" text.
- The chevron, settings, panel, check, x and square-pen icons load from Herdr's `workspace-chrome` mod when the app folder has them, and from each mod's bundled copy otherwise. The project rename button in `argus-tsk` uses `square-pen`.
- The `argus-tsk` header uses 14 px side padding like Herdr's headers.

## [1.3.0] - 2026-11-19

### Added

- The `argus-pull-requests` mod shows GitHub and GitLab pull requests in a Pull requests panel, grouped into Ready to merge, Needs work, Waiting on review and Draft, with a scope picker for Needs my review, Mine, Follow space and each project.
- A filter at the bottom of the `argus-pull-requests` panel matches the title, number, author and branch.
- Clicking a pull request in `argus-pull-requests` opens a pane with its checks, reviews, merge state, description and conversation, with buttons to open it in the browser or check it out in a worktree.
- `argus-pull-requests` reads through `gh` and `glab`, refreshes every 3 minutes by default, reads a project as soon as its space opens, and shows a note when a CLI is missing, signed out or rate limited.
- `lib/follow.js` holds the focused-space helpers that `argus-tsk` and `argus-pull-requests` share.
- The toolbar shows its buttons as icons, labels or both, set with `toolbar.display` in `argus.json` in Herdr's app folder. The default is both. The toolbar block resizes to fit when the value changes.

## [1.2.0] - 2026-11-19

### Added

- The Argus layout has a preview picture in Herdr's Settings under Look, drawn in `layouts/Argus.svg` and copied next to the layout by `scripts/build-layout.mjs`.
- The toolbar reads its button order from `argus.json` in Herdr's app folder, as `{ "toolbar": { "order": ["argus-tsk", "argus-claude-usage"] } }`, and follows the file as it changes. Buttons not in the list follow from A to Z by label.
- The `argus-stay-awake` mod adds a coffee-cup button at the right end of the tab row that keeps the display awake: a click turns it on or off, and a right click keeps it awake until no agent is working.
- `scripts/build-layout.mjs` places the `argus-stay-awake` button in the tab row, right of the toolbar.

### Changed

- The generated layout is named Argus, so Herdr shows it as "Argus" in Settings under Look. `scripts/build-layout.mjs` renames a layout it wrote earlier as `argus.json` and switches to the new name when the old one was shown.

## [1.1.0] - 2026-11-18

### Added

- The `argus-tsk` mod shows the [tsk](https://gettsk.sh) task board in a Tasks panel, with NEEDS YOU, IN MOTION and ON DECK sections and a scope picker for the desk, all projects, projects, threads and assignees.
- `argus-tsk` uses the shared `lib/ui.js` building blocks and Lucide icons.
- `argus-tsk` captures a task from the bottom bar of the panel into the current scope.
- Clicking a task in `argus-tsk` opens it in a pane beside the terminals, where you edit the title, notes, assignee and runs after, set the status, manage steps, block a task or request a review, answer a block, approve or send back a review, mark it done and archive it.
- The `argus-tsk` board and task pane follow the tsk store as it changes, with no manual refresh.
- `argus-tsk` settings set the tsk command and the store folder, and the panel shows a note when tsk is missing or older than 0.13.0.
- `lib/gate.js` and `lib/sync.js` hold the one-run gate and the shared-read lock that `argus-claude-usage` and `argus-tsk` use, and `scripts/sync-lib.mjs` copies the `lib/` files into the mods that import them.
- `argus-tsk` shows each project under its tsk title when it has one, else under its folder name.
- A pencil on each project row of the `argus-tsk` scope list sets or clears the project's title, with tsk 0.14.0 or later.
- While a project is renamed, `argus-tsk` shows its full path under the field, with a hint that an empty field goes back to the folder name.
- In the `argus-tsk` task pane, you pick a status from a dropdown that lists Open, Ready, Started and Done.
- An expand button in the `argus-tsk` board header widens the Tasks panel to 900 px, and a second click puts it back to its earlier width.
- The `argus-tsk` board follows the focused space by default: it shows the tsk project that holds the space's folder, or the desk when no project does or the space is on another machine.

### Changed

- The Argus panel opens 440 px wide, and you can drag it between 280 and 900 px.

## [1.0.0] - 2026-11-18

### Added

- The `argus-claude-usage` mod shows Claude plan usage for every Claude Code account on the computer, found by itself from `~/.claude` and every `~/.claude-*` profile folder.
- Each account shows session, weekly and per-model limits with time to reset and pace, this week's usage by surface, and extra usage.
- `argus-claude-usage` asks Claude Code for usage through its `get_usage` control request, so the mod never reads a sign-in token.
- A toast appears when an account's session or weekly use reaches 80%, once per window.
- `argus-claude-usage` settings hide accounts, set a display name per account, add profile folders, set the refresh interval and point to another `claude` command.
- All open copies of `argus-claude-usage` share one refresh, so at most one `claude` process runs at a time.
- The `argus-toolbar` mod adds buttons beside Herdr's tab bar that open this repo's panel mods in a panel on the right.
- `scripts/build-layout.mjs` writes the `argus` layout from Herdr's current `main` layout, with the toolbar and the panel column added.
- `scripts/install.sh` copies the mods into Herdr's mods folder.
- `lib/ui.js` holds shared building blocks in the sizes of Herdr's own panels, and `argus-claude-usage` uses Lucide icons.

[Unreleased]: https://github.com/s3rgiosan/argus/compare/1.32.1...HEAD
[1.32.1]: https://github.com/s3rgiosan/argus/compare/1.32.0...1.32.1
[1.32.0]: https://github.com/s3rgiosan/argus/compare/1.31.0...1.32.0
[1.31.0]: https://github.com/s3rgiosan/argus/compare/1.30.1...1.31.0
[1.30.1]: https://github.com/s3rgiosan/argus/compare/1.30.0...1.30.1
[1.30.0]: https://github.com/s3rgiosan/argus/compare/1.29.0...1.30.0
[1.29.0]: https://github.com/s3rgiosan/argus/compare/1.28.2...1.29.0
[1.28.2]: https://github.com/s3rgiosan/argus/compare/1.28.1...1.28.2
[1.28.1]: https://github.com/s3rgiosan/argus/compare/1.28.0...1.28.1
[1.28.0]: https://github.com/s3rgiosan/argus/compare/1.27.0...1.28.0
[1.27.0]: https://github.com/s3rgiosan/argus/compare/1.26.0...1.27.0
[1.26.0]: https://github.com/s3rgiosan/argus/compare/1.25.1...1.26.0
[1.25.1]: https://github.com/s3rgiosan/argus/compare/1.25.0...1.25.1
[1.25.0]: https://github.com/s3rgiosan/argus/compare/1.24.1...1.25.0
[1.24.1]: https://github.com/s3rgiosan/argus/compare/1.24.0...1.24.1
[1.24.0]: https://github.com/s3rgiosan/argus/compare/1.23.2...1.24.0
[1.23.2]: https://github.com/s3rgiosan/argus/compare/1.23.1...1.23.2
[1.23.1]: https://github.com/s3rgiosan/argus/compare/1.23.0...1.23.1
[1.23.0]: https://github.com/s3rgiosan/argus/compare/1.22.1...1.23.0
[1.22.1]: https://github.com/s3rgiosan/argus/compare/1.22.0...1.22.1
[1.22.0]: https://github.com/s3rgiosan/argus/compare/1.21.0...1.22.0
[1.21.0]: https://github.com/s3rgiosan/argus/compare/1.20.1...1.21.0
[1.20.1]: https://github.com/s3rgiosan/argus/compare/1.20.0...1.20.1
[1.20.0]: https://github.com/s3rgiosan/argus/compare/1.19.0...1.20.0
[1.19.0]: https://github.com/s3rgiosan/argus/compare/1.18.0...1.19.0
[1.18.0]: https://github.com/s3rgiosan/argus/compare/1.17.2...1.18.0
[1.17.2]: https://github.com/s3rgiosan/argus/compare/1.17.1...1.17.2
[1.17.1]: https://github.com/s3rgiosan/argus/compare/1.17.0...1.17.1
[1.17.0]: https://github.com/s3rgiosan/argus/compare/1.16.0...1.17.0
[1.16.0]: https://github.com/s3rgiosan/argus/compare/1.15.0...1.16.0
[1.15.0]: https://github.com/s3rgiosan/argus/compare/1.14.0...1.15.0
[1.14.0]: https://github.com/s3rgiosan/argus/compare/1.13.0...1.14.0
[1.13.0]: https://github.com/s3rgiosan/argus/compare/1.12.0...1.13.0
[1.12.0]: https://github.com/s3rgiosan/argus/compare/1.11.0...1.12.0
[1.11.0]: https://github.com/s3rgiosan/argus/compare/1.10.0...1.11.0
[1.10.0]: https://github.com/s3rgiosan/argus/compare/1.9.0...1.10.0
[1.9.0]: https://github.com/s3rgiosan/argus/compare/1.8.0...1.9.0
[1.8.0]: https://github.com/s3rgiosan/argus/compare/1.7.0...1.8.0
[1.7.0]: https://github.com/s3rgiosan/argus/compare/1.6.0...1.7.0
[1.6.0]: https://github.com/s3rgiosan/argus/compare/1.5.0...1.6.0
[1.5.0]: https://github.com/s3rgiosan/argus/compare/1.4.1...1.5.0
[1.4.1]: https://github.com/s3rgiosan/argus/compare/1.4.0...1.4.1
[1.4.0]: https://github.com/s3rgiosan/argus/compare/1.3.1...1.4.0
[1.3.1]: https://github.com/s3rgiosan/argus/compare/1.3.0...1.3.1
[1.3.0]: https://github.com/s3rgiosan/argus/compare/1.2.0...1.3.0
[1.2.0]: https://github.com/s3rgiosan/argus/compare/1.1.0...1.2.0
[1.1.0]: https://github.com/s3rgiosan/argus/compare/1.0.0...1.1.0
[1.0.0]: https://github.com/s3rgiosan/argus/releases/tag/1.0.0
