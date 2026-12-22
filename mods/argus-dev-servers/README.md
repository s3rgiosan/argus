# Dev servers

A block at the bottom of the sidebar that starts, stops and restarts the dev servers of the project you work in, and opens the page each one serves.

<img src="../../screenshots/dev-servers.png" alt="Sidebar block with one running script and two stopped ones" width="268">

## What each part does

| Part | What it does |
|---|---|
| Sidebar rows | One per dev script: start, stop, restart and open its page. |
| Space dots | Show which spaces have a running server, and its state. |
| `watch: <folder>` pane | The terminal the script runs in. |
| Open dev URL… | Lists the pages of every running server. |

## Sidebar rows

- The block shows one row per dev script of the focused terminal's project, at most 4. With no dev script, the block takes no space.
- Start: opens a pane below the focused terminal, names it `watch: <folder>`, and runs the script there.
- A running row shows Stop, a dot, a restart button and, once the server prints a local URL, an open button with the port.
- When the server stops in its pane, for example after Ctrl-C, the row shows Start again. Start runs the command again in the same pane.
- When a person has an unfinished line in the terminal, Herdr holds the command back. The row shows "Waiting for the terminal…" and does nothing on a click, so the command runs only once. The row clears when the command runs. After two minutes it shows an error: finish or clear the line in the terminal.
- Stop closes the pane. Restart closes it, waits one second for the port to free up, and starts it again.

The dot shows the server's state, and its tooltip says it in words:

| Dot | State |
|---|---|
| Green | The server's port answers. |
| Amber | The port does not answer. |
| Dim | The server starts. |
| Red | The last lines show an error. |
| Blue | Running with no web page, such as `tsc --watch`: no local URL and no error for 20 seconds. |

## Space dots

In the Argus sidebar, a space row ends with a dot when a dev server runs in that space. It has the same colors as the row's dot. With several servers in one space, the dot shows the worst state: red, then amber, then dim, then blue, then green. A stopped server shows no dot. When the sidebar is folded to its narrow rail, the space rows show no dot. The block reads the servers of the focused project every 5 seconds, and the other servers on this computer every 15 seconds, up to 8 at a time.

## Open dev URL…

<img src="../../screenshots/dev-servers-urls.png" alt="Open dev URL popup with two running servers" width="420">

In the command palette. It lists the local URLs of every running `watch: …` pane whose server answers, in every space on this computer. With one URL it opens that page at once.

## Which scripts it finds

The block looks in the terminal's folder and then in each folder above it, up to your home folder. The first folder with a dev script wins. A script counts when its name is `dev`, `watch`, `start`, `serve` or `api`, or starts with one of them and a colon, such as `dev:web`.

| File | Command |
|---|---|
| `package.json` scripts | `npm run <name>`, or `pnpm`, `yarn` or `bun`: the nearest `packageManager` field in this or a parent `package.json` first, then the nearest lockfile |
| `deno.json` or `deno.jsonc` tasks | `deno task <name>` |
| `composer.json` scripts | `composer run <name>` |
| `GNUmakefile`, `makefile` or `Makefile` targets (the first that GNU make reads) | `make <name>` |
| `justfile` recipes | `just <name>` |
| `bin/dev` beside a `Gemfile` or a `Procfile.dev` (Rails) | `bin/dev` |
| `manage.py` (Django) | `python3 manage.py runserver`, or through `uv run` or `poetry run` when the folder has their lockfile |

The rows sort by name: `dev`, `watch`, `start`, `serve`, then `api`. Django's `runserver` sorts with `serve`. A script name with a space or a shell character is quoted in the command.

A row counts a pane as its server when the pane has the row's name and runs in the project folder or a folder inside it. So two projects with the same folder name keep their own rows.

## Pane names

A pane is named like the `herdr-watch` script names its panes, so agents and scripts can find it:

- `watch: <folder>` for the first `dev` script;
- `watch: <folder> <name>` for any other script;
- `watch: <folder> <tool> <name>` when an earlier row has the same name, for example `watch: shop composer dev` next to `pnpm run dev`.

Inside a linked git worktree, `<folder>` is `<repo>@<folder>`. The terminal also gets the label `watch=<pane name>`, so `hc ls --label "watch=watch: shop"` finds it.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-dev-servers"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the sidebar block takes no height, and the space rows show no dots. The mod stops following the focused project and reading its watchers. Turned on, it reads the servers again at once, up to 8 of other projects, and the dots come back. With more servers, the rest come back 8 at a time every 15 seconds. Dev servers that run keep running in their panes. Open dev URL… in the command palette shows a toast that says the mod is off, because Herdr lists palette entries from `mod.json`.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-dev-servers
node scripts/build-layout.mjs
```

The layout script places the block above the footer of Herdr's sidebar when the mod is installed. It also adds the dots to the space rows of the Argus sidebar. Run the layout script again after you install the mod, or the space rows show no dots.

## Limits

- The mod needs `nc` to check that a server's port answers. It connects without an HTTP request, so the check adds no line to the server's log. macOS `nc` and the OpenBSD `nc` of Debian and Ubuntu work. Other versions, such as Ncat or BusyBox `nc`, may leave the dot amber.
- Spaces on another machine show no rows and no dot, and "Open dev URL…" leaves out their servers.
