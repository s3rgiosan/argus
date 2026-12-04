# Argus settings

A window with two tabs. The Mods tab turns Argus mods on and off through `mods.disabled` in `argus.json`. The `argus.json` tab edits that file in Herdr's code editor. Both check the text before a write and never overwrite a change made on disk.

## What you see

A 640 x 640 window, opened by `mod.open {name: "argus-settings"}` (a second call closes it), with a panel frame (`frame` from `ui.js`) with a 42 px `header`: the title `Settings` and, on the right, a `segmented` control with `Mods` and `argus.json`. On the `argus.json` tab the file path with `~` (`tildePath`), 12 px, `dim`, truncated, sits before the control. At the bottom, a `footer` with a status column (12 px, one line per row, `dim`, or `blocked` for an error or a problem). Before the first read, the body of both tabs is `Loading argus.json…`; a first read that fails shows its reason there.

- Mods tab (the default): a `scrollArea` with 22 px padding holding one `settingsGroup` titled `Mods`, with one `settingRow` per mod from `modRows`: the mod's title, a one-line description in `muted`, and a `toggle` on the right. The caption under the card says that a mod that is off draws nothing and stops its work, and that the toolbar and this window always stay on. The footer has no buttons.
- `argus.json` tab: Herdr's `Editor` fills the space: JSON highlighting with the theme's ANSI colors (as Herdr's `files` mod), line numbers, folding and soft wrap, in `settings().font_family` and `settings().font_size`. The footer has the `Revert` button and the primary `Save` button (`button` from `ui.js`). Save shows `Saving…`. Save and Revert are off while a read or a write runs, and Save is off until an editor exists.

## How it behaves

- Open: `init` spawns a read of `${appHome()}/argus.json` with `readTextFile`. The text, or `TEMPLATE` (`{ "toolbar": { "display": "both" } }`, 2-space JSON and a final newline) when the file is missing, goes into an `EditorState` made in that task (never in render). `base` keeps the text read, null for a missing file.
- Installed mods: a second task reads `${appHome()}/mods/<name>/mod.json` for each name in `SWITCHABLE_MODS`. A file that is there marks the mod installed. When no read works, `installed` stays null and `modRows` lists every mod.
- Rows (`modRows(text, installed)`): one per switchable mod, with the title and description from `MOD_INFO`, sorted with `compareNames`. A row is on unless `modSwitches(text).disabled` lists it. While a switch writes, the rows come from the text being written, so the switch moves at once.
- Switch (`flip`): `switchText({ base, dirty }, name, on)` refuses with `Save or revert your edits in the argus.json tab first.` while the editor has unsaved edits. Otherwise it gives `withModSwitch(base, name, on)` from `mod-switch.js`. Then the same `checkArgusFile` and `write` as Save.
- Status (`statusText`): the ask before a revert, else an error, else the problems of the last save, else `argus.json does not exist yet. Save creates it.` (no file), else `Unsaved changes` (`isDirty`: the editor text differs from `base`, or from `TEMPLATE` when there is no file), else `Saved at HH:MM`, else nothing.
- An edit (the editor's `change` event) clears the ask and the problems.
- Save: `checkArgusFile(text, home())` from `argus-file.js`, at most one problem per section, because each parser stops at its first error. Problems stop the save. Then `write`.
- Write: `writeTextFile(path, text, base)`, which refuses when the file is not `base` (null: refuses when the file exists). On success `base` is the written text, the editor takes that text when it differs, and `setShared("argus.mods.disabled", modSwitches(text).disabled)` tells the sidebar hooks at once. On a refusal the window reads the file again and `saveFailure(expected, onDisk, message)` gives `argus.json changed on disk. Revert to load it, or copy your edits first.` when the file is not the expected text, else `Could not save argus.json (<reason>)`. A switch that finds the file changed, with no unsaved edits, shows the file instead (`show`) and says `MODS_CONFLICT`, because the Mods tab has no Revert.
- Revert (`revertStep`): with unsaved changes, the first click asks (`Unsaved changes will be lost. Click Revert again to discard them.`), the second click reads the file again into the same editor state. Without changes it reads at once.
- `close()` releases the editor state.

## Built from

- `mod.json`: `{ "place": "none", "title": "Settings", "overlay": { "width": 640, "height": 640 }, "palette": [{ "title": "Argus settings", "command": "mod.open", "args": { "name": "argus-settings" }, "words": "argus.json preferences" }] }`. The `palette` entry puts the window in the command palette, in its default "Mod" group. No `panel`, so the Argus toolbar has no button for it. People open it from the command palette.
- `settings-logic.js`: `TEMPLATE`, `CONFLICT`, `MODS_CONFLICT`, `takesDiskText`, `EDITS_FIRST`, `isDirty`, `revertStep`, `saveFailure`, `statusText`, `modRows`, `switchText`. No Herdr imports.
- `main.js`: the view, the reads and the write.
- Copies of lib files: `argus-file.js` (`checkArgusFile`, `modSwitches`, `SWITCHABLE_MODS`), `mod-switch.js` (`withModSwitch`, `DISABLED_KEY`), `follow.js` (`compareNames`), `paths.js`, `ui.js` (`settingsGroup`, `settingRow`, `toggle`, `segmented` and the panel parts), `menu.js` and `values.js`.

## Watch out

- `readTextFile` reads at most 1 MiB. A later read that fails (Revert) shows the reason in the status line and keeps the editor.
- The syntax colors come from the theme when the editor state is made, so a theme change shows when a new copy of the mod starts.
- Follow: a task loops on `watchFolder(appHome())` like the mods' off-switch follower (`waitAfter`, `POLL_MS` from `mod-switch.js`). It reads the file each time a watch starts. When `takesDiskText` says so (the text differs, no read or write runs, no unsaved edits), the window shows the new text in the editor and the switches. With unsaved edits it keeps them, and Save reports the conflict. `close()` cancels the watch.
- A switch rewrites the whole file with `JSON.stringify(data, null, 2)`, so hand formatting is lost. Key order stays.
- The window binds no save key: the Save button saves. Never add a binding to the person's `keys.json`.
- The window has no switch for itself or for `argus-toolbar`: `modSwitches` refuses both, so nothing can lock the person out.
