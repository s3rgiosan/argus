# Argus Markdown preview

A terminal link handler and a pane. A Cmd-click on a local `.md` or `.markdown` path stores the path for the clicked tab and opens or focuses that tab's one preview pane, split to the right of the clicked terminal. The pane renders the file with `markdown()` from `lib/ui.js`, names itself after the file, and reads the file again when its folder reports a change.

## What you see

- The pane: `frame(t, "argus-markdown")` with `scrollArea("argus-markdown-scroll", [body], { padding: 16 })` from `lib/ui.js`.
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
- Off switch: `createModSwitch` follows `mods.disabled`. Turned off, the pane stops its read and watch and draws nothing. Turned on, the next render loads the path again.

## Built from

- `mod.json`: `{ "place": "none", "title": "Markdown preview", "link_handlers": [{ "kind": "file", "pattern": "(?i)\\.(md|markdown)$" }] }`.
- `preview.js`: `MOD`, `FILES_KEY`, the notes, `isMarkdownPath`, `clickTarget`, `withFile`, `fileName`, `folderOf`, `touchesDoc`, `resolveDocLink`, `readState`. No Herdr imports; tested in `tests/markdown-preview.test.js`.
- `link.js`: tested in `tests/markdown-link.test.js`. `main.js`: tested in `tests/markdown-pane.test.js`.
- `lib/` copies: `ui.js` (`frame`, `scrollArea`, `markdown`) with `menu.js`, `pane.js` (`openInBrowser`), `mod-switch.js` with `argus-file.js` and `paths.js`, and `values.js`.
- `herdr`: `appHome`, `checking`, `panes`, `props`, `readTextFile`, `run`, `setShared`, `shared`, `theme`, `watchFolder`. Commands: `pane.split`, `pane.focus`, `pane.rename`.
- `scripts/build-layout.mjs` writes the layout's root `link_handlers` with `linkHandlersFor` (`scripts/layout-build.mjs`): the names the current layout lists whose mod is installed, then each installed Argus mod whose `mod.json` has `link_handlers`.

## Watch out

- A mod pane gets no `props().pane`. The pane finds itself in `panes()` by `mod` and `tab`, so a tab has at most one preview pane.
- `run("pane.split")` returns null. The handler does not wait for the new pane; the pane names itself on its first load.
- `readTextFile` throws `Text file exceeds 1 MiB` for a larger file. `readState` matches that text.
- Never compare watch paths in full: the paths in a batch can differ from the clicked path by a resolved symbolic link or by letter case.
- `watchFolder` works on this computer only. Remote paths come with `link.path` null and pass.
- Herdr adds a link mod to a personal layout only the first time it sees it. Without `linkHandlersFor`, a layout rebuild drops the handler for good.
- The mod runs in Herdr, not Node: `preview.js` joins and normalizes paths by hand, with no `node:path`.
