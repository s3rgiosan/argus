# Argus Browser

A terminal program that shows an agent's live Playwright browser with Kitty graphics and sends the mouse and keyboard to it, opened beside the agent by a watcher in `argus-toolbar`. The mod's own view is only the setup help.

## What you see

- Row 1, the bar (`drawBar` in `bar.js`): `Take control` or `Release (ctrl-])` in inverse, the page tabs when there are two or more (20 cells each, the current one bold), the address in dim, and `Open in browser` in inverse for an `http` or `https` address. With no browser: `Browser closed` in dim. A part that does not fit is left out with the parts after it.
- Below it, the page picture, in its own proportions and centered (`fitPage` in `kitty.js`).
- The pane is named `Browser`.
- `main.js`: a 460 x 290 window with the `--bind` steps and its risk, from the palette entry "Agent browser setup".

## How it behaves

- Discovery: Playwright writes `<cache>/ms-playwright/b/<guid>` for each browser of an MCP server with `--bind`: `browser.guid`, `browser.browserName`, `endpoint` (a socket path) and `playwrightLib`. `registryDir` and `parseDescriptor` read it. Text that is not JSON is `"partial"` and read again. A browser that is not Chromium or not on a socket is null, and so is a file whose `guid` is not its name or whose `playwrightLib` is not a `node_modules/playwright-core` folder.
- Owner: `lsof -Fpn -- <sockets>` gives the process of each socket, and `agentOf` finds the terminal whose foreground process is that process or an ancestor (`descendantPids` over `ps -A -o pid=,ppid=`). A socket with no process is an ended browser. Argus never deletes a file there.
- Watcher (`createBrowserWatch` in `mods/argus-toolbar/browser-watch.js`): `watchFolder` on the registry folder, 300 ms after a batch, or a look each 15 s when the folder cannot be watched. When `lsof` or `ps` fails, the browsers stay new and the watcher looks again after 15 s, also when nothing changes in the folder.
- Opening: `pane.split` to the right with the viewer's argv, then `pane.focus` with `focusBack(focused())`, then `pane.rename` once `viewerPanes` finds it. The Node is the program file of the browser's owner (`lsof -a -p <pid> -d txt -Fn`), so no PATH lookup is needed; a program whose name is not Node (`isNode`) opens nothing. Each opened browser goes in the shared key `argus-browser.seen` as `{ guid, agent }` (the last 100) before the split, and a browser already there is not opened.
- A browser whose agent is not in the shown tab, or whose tab has a zoomed pane, waits. The toolbar's `render` calls `shown(cx)`, which opens it when the shown tab changes, after one `lsof` drops the browsers that ended meanwhile (`dropEnded`).
- Viewer (`view.mjs --agent --pid --browser`): connects with the descriptor's `playwrightLib`, follows `context` and `page` events, and starts `Page.startScreencast` with `format: "png"` on a CDP session of the shown page. The frame's acknowledgement goes to the browser only after the terminal confirmed the picture (or 1 s) and 100 ms passed, so the browser never runs ahead. `createFrames` (`frames.js`) also acknowledges a picture that a newer one replaces: Chromium stops sending while too many are open.
- Input: `parseInput` turns terminal bytes into events. `createControl` (`control.js`) sends page input in one promise chain, in order; mouse moves collapse to the newest. `follow(page, picked)` ends control when the shown page changes without a pick. Typed text uses `keyboard.type`, pasted text `keyboard.insertText`. Only with control on.
- Each 2 s the viewer checks that the agent's process lives, and with no browser looks for one: the browser in `--browser` first, then the agent's newest (`chooseBrowser` in `choose.js`). It gives up on a browser after three failed connections.
- Off: the toolbar stops the watch runs `pane.close` on each viewer pane, and takes the browsers of those agents out of `argus-browser.seen`, so their panes come back when the mod is on again.

## Built from

- `mod.json`: `{ "place": "none", "title": "Browser", "overlay", "palette" }`.
- `kitty.js`, `input.js`, `bar.js`, `control.js`, `frames.js`, `choose.js`: no Node or Herdr imports; tested in `tests/browser-viewer.test.js`.
- `lib/browser-registry.js` and `lib/process-tree.js`, shared with the toolbar; tested in `tests/browser-registry.test.js`. `openCommand` comes from `lib/file-view.js`. The watcher is tested in `tests/browser-watch.test.js`.
- `view.mjs` has no packages: Playwright comes from the descriptor.

## Watch out

- Herdr app 0.1.21 takes a Kitty picture inline only. A file (`t=f`) gives `EINVAL: unsupported medium`. Kitty takes PNG, not JPEG, so Playwright's own `page.screencast` (JPEG) does not fit.
- Herdr runs a pane's argv through a login shell that stays after the program ends. `quit(true)` sends SIGHUP to that shell, only when its command line names the viewer, so the pane closes.
- `program.agent` in `terminals()` is true only after the program reports a status. Do not use it to find agents here.
- A page chooses its title and address: `cleanText` removes control and direction characters before they reach the terminal.
- While Herdr's window is covered, panes keep an old size until a frame draws. `herdr-app shot` forces that frame, so the first shot after a resize shows the viewer one step behind; take a second one.
- `--bind` is needed since a Playwright MCP release after 1.66.0-alpha-2026-11-18; before it, browsers were shared without the flag.
