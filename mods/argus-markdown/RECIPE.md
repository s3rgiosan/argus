# Argus Markdown preview

A terminal link handler and a pane, with a copy button and Mermaid diagrams drawn by the person's own `mmdc`. A Cmd-click on a local `.md` or `.markdown` path stores the path for the clicked tab and opens or focuses that tab's one preview pane, split to the right of the clicked terminal. The pane renders the file with `markdown()` from `lib/ui.js`, names itself after the file, and reads the file again when its folder reports a change.

## What you see

- The pane: `frame(t, "argus-markdown")` with `scrollArea("argus-markdown-scroll", [body], { padding: 16 })` from `lib/ui.js`.
- A 34 px bar above the scroll area, only for a document, with one `iconButton` at its right: `icons/copy.svg` (Lucide `copy`) with the tooltip `Copy Markdown`, or for 1500 ms after a click the `check` icon (Herdr's file through `iconResolver`, else `icons/check.svg`) with the tooltip `Copied`.
- Diagrams, when `mmdc` is found and the document has a Mermaid block: a 12 px gap column of parts. Markdown parts through `markdown()` with ids `argus-markdown-doc-<i>`; a drawn diagram as `image(path)` sized by `fitSize(size, width)`, where the width is the root's `on_size_change` width divided by the zoom, less 34 px (32 padding, 2 border); a diagram not drawn yet as `markdown()` of its fence; a failed one as its fence and `Could not draw this diagram` in `dim` 12 px.
- The body: the document through `markdown(t, "argus-markdown-doc", text, onLink)`, or a note in `dim`: `No file`, `Loading…`, `File not found`, `File too large to preview (over 1 MiB)` or `Cannot read this file`.
- The pane header (Argus's `argus-sheet-pane` copy) shows the pane's own name, set with `pane.rename` to the file name, for example `plan.md`.
- While the mod is off, the pane is an empty `div`.

## How it behaves

- `link.js` exports `handleLink(click)`. It returns `"pass"` when the mod is off (`isModOff(shared(DISABLED_KEY), "argus-markdown")`) and when `clickTarget` gives null: the link is not a file, `link.path` is null, `source.machine` is set, `source.pane` or `source.tab` is null, or the path does not end in `.md` or `.markdown` (any case).
- Otherwise it writes the shared key `argus-markdown.files` once (an object from tab id to absolute path) through `withFile`, which keeps only the tabs that have an `argus-markdown` pane plus the clicked tab. Then it runs `pane.focus` on the tab's preview pane, or `pane.split { pane: source.pane, direction: "right", mod: "argus-markdown", props: { tab } }` when the tab has none, and returns `"handled"`.
- `main.js` reads its path from `shared("argus-markdown.files")[props().tab]`. When that path differs from the shown one, `render` calls `show`, which stores the new path first (so it runs once per change) and starts one `cx.spawn` that begins with `await cx.sleep(0)`.
- A load runs `readTextFile` and passes the text or the error to `readState`. The first load of a path renames the pane when its name differs from the file name, so a reload never renames it again.
- The watch loop starts each `watchFolder` on the file's folder before the read it guards, as `herdr.d.ts` asks ("reload when starting a watch"). `touchesDoc` matches a batch by the last part of each path, ignoring case, because macOS reports paths with symbolic links resolved (`/tmp` as `/private/tmp`) and in the case on disk. A batch that names the file or its folder reads again after 300 ms (`SETTLE_MS`). An empty batch or a failed watch reads again after 5 s (`POLL_MS`). Any other batch starts a new watch with no read. A sequence number ends the read and the watch of an older path; `stop` also cancels the watch.
- A `:line` suffix is ignored: Herdr gives the path without it in `link.path`.
- `openLink`: `resolveDocLink` drops `#…` and `?…`, decodes `%xx`, takes `file://` paths, and resolves a relative path against the shown file's folder. `http` and `https` go to `openInBrowser`. A Markdown path is written to the tab's entry in `argus-markdown.files`, and the next render shows it.
- Copy: `copy(cx)` calls `cx.write_to_clipboard` with the raw text and starts `cx.timer.after(1500)` to put the copy icon back.
- Diagrams: after a load gives a document with Mermaid blocks (`splitDoc`), `startDrawing` asks `diagrams.find()` on every loop, then draws each block not in `drawn` (a `Map` by `diagramFile` name) with `dark = isDarkColor(theme().background)`. Each loop takes a number from `drawRun`; a result that comes after the path changed or a newer loop started (a reload, a theme switch) is dropped and the loop stops. `show` clears `drawn`. When `render` sees `isDarkColor(theme().background)` differ from `dark`, it starts one new loop (`redrawFor` keeps it to one), which sets `redrawFor` back to null, clears `drawn` and draws in the new theme. `find` keeps a found command and asks again after 60 s when it found none. When none is found, the pane starts the loop again after 60 s with `cx.timer.after`, unless the path changed or a newer loop started. A reload with no Mermaid blocks still takes a number from `drawRun`, so it stops the older loop.
- The diagram width: `on_size_change` gives window px, so `resized` divides by `zoom()` (`lib/tab-width.js`), then takes off the 32 px padding and the 2 px frame border.
- `diagrams.js` (`createDiagrams`): `find` probes `commandCandidates("", "mmdc", home())`, then each `"${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/mmdc` (listed with `/bin/sh`, newest Node version first, `newestFirst`), with `--version` (10 s). It keeps a found command; a "not found" answer is asked again after 60 s. A command given as a path runs through `env PATH=<its folder>:<the usual folders>` (`withOwnPath`), because `mmdc` starts with `#!/usr/bin/env node`. `draw` runs one at a time through a promise chain: an SVG already in `<appHome>/argus-cache/markdown/` with a `viewBox` is reused; otherwise `mkdir -p`, the source to `<hash>-<theme>.mmd` with `writeTextFile`, `mermaid-config.json` (`htmlLabels: false` at the root and under `flowchart`) (`writeIfChanged` reads a file again when its write is rejected, and goes on when the file now holds the text, because another pane may have written it first), and `mmdc -i <in> -o <out> -t dark|default -b transparent -c <config>` (60 s). Herdr draws SVG with resvg, which skips `<foreignObject>`, where Mermaid puts HTML labels by default. A throw, a non-zero exit, no SVG or no `viewBox` gives `failed`.
- Off switch: `createModSwitch` follows `mods.disabled`. Turned off, the pane stops its read and watch and draws nothing. Turned on, the next render loads the path again.

## Built from

- `mod.json`: `{ "place": "none", "title": "Markdown preview", "link_handlers": [{ "kind": "file", "pattern": "(?i)\\.(md|markdown)$" }] }`.
- `preview.js`: `MOD`, `FILES_KEY`, the notes, `isMarkdownPath`, `clickTarget`, `withFile`, `fileName`, `folderOf`, `touchesDoc`, `resolveDocLink`, `readState`, `CACHE_DIR`, `splitDoc` (CommonMark fences; only a block whose first info word is `mermaid`, in any case, splits), `diagramFile` (FNV-1a of the drawing settings version, the theme and the source), `isDarkColor`, `svgSize`, `fitSize`. No Herdr imports; tested in `tests/markdown-preview.test.js`.
- `diagrams.js`: tested in `tests/markdown-diagrams.test.js`.
- `link.js`: tested in `tests/markdown-link.test.js`. `main.js`: tested in `tests/markdown-pane.test.js`.
- `lib/` copies: `ui.js` (`frame`, `scrollArea`, `markdown`, `iconButton`) with `menu.js`, `icons.js` (`probeIcons`, `iconResolver`), `forge-cli.js` (`commandCandidates`), `tab-width.js` (`zoom`), `pane.js` (`openInBrowser`), `mod-switch.js` with `argus-file.js` and `paths.js`, and `values.js`.
- `herdr`: `appHome`, `checking`, `exec`, `home`, `panes`, `props`, `readTextFile`, `run`, `settings` (through `tab-width.js`), `setShared`, `shared`, `theme`, `watchFolder`, `writeTextFile`. Commands: `pane.split`, `pane.focus`, `pane.rename`.
- `icons/copy.svg`, `icons/check.svg` (Lucide) and `icons/LICENSE-Lucide.txt`.
- `scripts/uninstall.sh` removes `argus-cache`.
- `scripts/build-layout.mjs` writes the layout's root `link_handlers` with `linkHandlersFor` (`scripts/layout-build.mjs`): the names the current layout lists whose mod is installed, then each installed Argus mod whose `mod.json` has `link_handlers`.

## Watch out

- A mod pane gets no `props().pane`. The pane finds itself in `panes()` by `mod` and `tab`, so a tab has at most one preview pane.
- `run("pane.split")` returns null. The handler does not wait for the new pane; the pane names itself on its first load.
- `readTextFile` throws `Text file exceeds 1 MiB` for a larger file. `readState` matches that text.
- Never compare watch paths in full: the paths in a batch can differ from the clicked path by a resolved symbolic link or by letter case.
- `watchFolder` works on this computer only. A click with `source.machine` set passes.
- Herdr adds a link mod to a personal layout only the first time it sees it. Without `linkHandlersFor`, a layout rebuild drops the handler for good.
- Never write the cache inside the mod folder: Herdr reloads a mod when a file in its folder is saved. `data/` belongs to Herdr.
- `exec` has no stdin, so the diagram source goes to a file first.
- Herdr's `exec` gets the PATH of the app, which has no nvm folder when the shell loads nvm lazily (zsh-nvm). That is why `find` lists nvm's folders and why a path runs with its own folder first.
- Keep `htmlLabels` off: with HTML labels, flowcharts draw in Herdr with no text. A change to the drawing settings bumps `DRAWING` in `preview.js`, so cached SVGs drawn the old way are not reused.
- Mermaid cannot run in the mod: it draws through a browser page, and Herdr's mod runtime has no DOM.
- The mod runs in Herdr, not Node: `preview.js` joins and normalizes paths by hand, with no `node:path`.
