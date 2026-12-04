# Argus dev servers

A block at the bottom of the sidebar, above Herdr's sidebar footer. It lists one row per dev script of the project that the focused terminal is in. A row starts, stops and restarts its watcher pane and opens the page the server serves. Opened as an overlay, the same mod lists the local URLs of every running `watch: …` pane.

## What you see

- A 1 px top `border`, 6 px top padding, 8 px side padding, then one 28 px row per script with a 2 px gap. The look copies the machines button in the footer of Herdr's `sheet-side`: text 12.5 px, `muted`, radius 7, 15 px icon, 9 px gap; hover gives `hover` background and `foreground` text.
- Idle row: the Lucide `play` icon and `Start <command>`, for example `Start pnpm run dev`. With a single row, the pane name base shows on the right in `dim` 12 px.
- Running row: the `square` icon (Herdr's `workspace-chrome` file through `lib/icons.js`, else the mod's copy) and `Stop <command>`, a 7 px dot, a 26 px `refresh-cw` button (tooltip `Restart`) and, once a URL is known, an `external-link` button with the port number (tooltip `Open <url>`). The small buttons are `dim`.
- Stopped row: the watcher pane is open but its shell is back at its prompt, for example after Ctrl-C. The row looks like an idle row: `play` and `Start <command>`, with no dot and no small buttons.
- While a start or a restart runs, the row text is `Starting…` or `Restarting…`, and the dot and the restart button hide.
- Dot colors: `ansi2` (the URL's port answers), `dim` (starting, no URL yet), `ansi3` (the port does not answer), `ansi1` (an error in the last 15 lines).
- When the sidebar is narrower than 160 px (Herdr's rail), each row is only its 28 px toggle icon, centered, with a 6 px dot at its top right.
- The row tooltip is the row text and the project folder.
- With no project, the view is an empty `div` and the block is 0 px tall.
- Overlay: `Open dev URL` in `muted` 12 px, then one 32 px row per URL with the pane name (without `watch: `), the space name in `dim` when it differs, and the URL without its scheme in `muted`. While reading: `Looking for running dev servers…`. With none: `No running dev server has printed a local URL.`

## How it behaves

- Project: `followFolder` (`lib/follow.js`) gives the focused folder, or null for a space on another machine. `findProject` in `dev.js` reads `PROJECT_FILES` with `readTextFile` in that folder and each parent, and stops before the home folder and `/`. The first folder with entries wins. A read that rejects counts as a missing file.
- Entries, in this order per folder: `package.json` scripts, `deno.json` or `deno.jsonc` tasks (comments and trailing commas allowed), `composer.json` scripts, the targets of the first of `GNUmakefile`, `makefile` and `Makefile` (GNU make's order), justfile recipes, `bin/dev` when the folder also has a `Gemfile` or a `Procfile.dev`, and `manage.py runserver`. Names match `^(dev|watch|start|serve|api)(:|$)`. A name with characters outside `[A-Za-z0-9_:.@/+-]` goes into the command through `shellQuote`.
- `pickEntries` sorts by that name order, keeps the file order for ties, and takes at most 4. Django's `runserver` ranks as `serve`.
- The package manager (`findRunner`): the nearest `packageManager` field that names npm, pnpm, yarn or bun, from the project folder up to below home; else the nearest folder's first lockfile in `LOCKFILES`; else npm. A lockfile counts when its read rejects, because `bun.lockb` is binary. Every runner uses `<pm> run <name>`.
- Django runs through `uv run python` with `uv.lock`, `poetry run python` with `poetry.lock`, else `python3`.
- Pane names (`labelEntries`): `watch: <base>` for the first `dev`, `watch: <base> <name>` otherwise, `watch: <base> <tool> <name>` when an earlier row has the same name. `<base>` is the folder name, or `<repo>@<folder>` in a linked worktree (`git rev-parse --path-format=absolute --git-common-dir --git-dir`, once per folder).
- Timers: every 1 s the view checks whether the focused folder changed, and detects again when it did; every 10 s, while the window is visible, it detects again anyway. A detection that a newer one replaced is dropped. The block height is set with `run("layout.resize", { id: "argus-dev-servers", px })` when it changes: `10 + 30 × rows`, or 0.
- Running = a terminal pane whose name equals the row's pane name and whose `cwd` is the project folder or inside it (`ownsPane`), unless its health is `stopped`.
- Stopped: `hc get <terminal> --json` reports the terminal's `pid` and its `foreground` process. While a server runs, the foreground is the server's own process. When the shell is back at its prompt, `foreground.pid` equals `pid` (`shellIdle`). Start on a stopped row types `cd '<dir>' && <command>` into the same pane with `hc send`, then waits up to 3 s for the foreground to change, so the next poll does not see the idle shell.
- Start splits the focused terminal pane down (else a terminal pane in the focused tab; else a toast `Focus a terminal to start a dev server below it`). Launches run one at a time through a promise chain, so two quick starts never take the same new pane. A launch splits the pane it was given only while that pane is open, else the focused terminal. A launch finds the new pane by comparing `panes()` before and after, for up to 3 s. It names the pane, gives focus back, sets the terminal label `watch=<pane name>` with `hc label`, and types `cd '<dir>' && <command>` with `hc send`. A failure shows an error toast `Could not start <command>` (`Could not restart <command>` for a restart).
- Stop: `pane.close` on the pane. Restart: picks another terminal pane in the same tab (else the focused one), closes the pane, waits 1 s, and starts again from that pane. With no other terminal to split, a toast says `Focus another terminal to restart this dev server below it`.
- A click on a busy row does nothing.
- Every 5 s, when the window is visible, each running pane's last 80 lines are read with `hc read`. `findUrl` takes the last `http(s)://` URL on `localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]` or `[::]` with a port, and makes a listen-all host `localhost`. The last one wins, so a server that restarts on another port in the same pane shows its new URL. When the lines hold no URL, the URL found before is kept, first in the instance and then in the shared key `argus-dev-servers.urls` (terminal → URL). The key keeps a URL after it scrolls out of the read lines and after the mod starts again. `storeUrls` writes it once per change through `mergeUrls`, which also drops closed terminals. `nc -z -w 2 <host> <port>` checks the port (`portTarget` gives both, without IPv6 brackets). It opens a TCP connection and sends no HTTP request, so a server that logs each request writes nothing. A stopped pane gets no port check. Exit code 0 answers. All running panes are read in one spawned task. A poll does not start while the previous one runs, so an older poll never writes over a newer one. `hc()` has no timeout, so every call races `cx.sleep` through `withTimeout`: 5 s for `read`, `get` and `label`, 15 s for `send` (it waits while a person has an unfinished draft in the terminal). A call that times out counts as a failure: a poll skips that pane, and a start or restart ends with the error toast and clears the row's busy text. `healthOf` gives the health: `stopped` first, then the dot colors.
- The open button calls `openInBrowser` (`lib/pane.js`, `cx.open_url`).
- Overlay: reads every `watch: …` terminal pane once in `init`, except panes in a space on another machine. A pane whose last 80 lines hold no URL uses its URL in `argus-dev-servers.urls`. The URLs the overlay finds go into that key too. The overlay lists a URL only when `nc` finds its port open, so a server that stopped does not show. With exactly one URL it opens it and closes the overlay. A click on a row does the same for that row.

## Built from

- `mod.json`: `{ "place": "none", "title": "Dev servers", "overlay": { "width": 420, "height": 240 }, "palette": [{ "title": "Open dev URL…", "command": "mod.open", "args": { "name": "argus-dev-servers" }, "words": "server localhost watcher dev url" }] }`.
- `scripts/build-layout.mjs` adds block `{ "id": "argus-dev-servers", "type": "block", "size": { "px": 0 }, "min": 0, "content": { "mod": "argus-dev-servers", "props": { "part": "sidebar" } } }` to the `sidebar` column, before `sidebar-footer` (last when there is no footer), when the mod is installed.
- `dev.js`: detection, entries, pane names, `ownsPane`, `findUrl`, `portTarget`, `mergeUrls`, `shellIdle`, `healthOf`, `stripAnsi`, `shellQuote`, `sidebarNarrow`, `rowsHeight`, `parseJson`, `withTimeout`. No Herdr imports; tested in `tests/dev-servers.test.js`.
- `main.js`: the view, the timers and the overlay. It tells the two apart by `props().overlay`.
- `lib/` copies: `follow.js`, `pane.js`, `icons.js`, `values.js`.
- `herdr`: `appHome`, `checking`, `closeOverlay`, `exec`, `focused`, `hc`, `home`, `layout`, `notify`, `panes`, `props`, `readTextFile`, `run`, `setShared`, `shared`, `spaces`, `theme`, `window`. Commands: `pane.split`, `pane.rename`, `pane.focus`, `pane.close`, `layout.resize`.
- Programs: `git`, `nc`, and the project's own tools.
- `icons/play.svg`, `icons/square.svg`, `icons/refresh-cw.svg`, `icons/external-link.svg` (Lucide) and `icons/LICENSE-Lucide.txt`.

## Watch out

- `run()` returns nothing, so the new pane is found in `panes()` after the split. Wait with `cx.sleep`, not a busy loop.
- The `argus-dev-servers` layout block must exist, or `layout.resize` does nothing and the block stays 0 px.
- Each timer and task uses the `cx` it is given. Never keep one.
- Never check the URL with an HTTP request. Servers such as Django `runserver` and Rails `bin/dev` log each request, so a check every 5 s fills the pane.
- `setShared` re-renders every mod. Write `argus-dev-servers.urls` only when a URL changes or a terminal closes, never on every poll.
- Never build a shell string from a folder name without `shellQuote`. The command typed into the pane is the only shell string.
- The overlay and the sidebar block are the same mod. Herdr's `mod.open` passes no props, so `props().overlay` is the only sign.
- `herdr-app check` renders the first state only, and the timers do not start there.
