# Argus settings

A Settings window for the Argus mods. The Mods tab turns each Argus mod on and off. The `argus.json` tab shows `~/.config/herdr-app/argus.json` in Herdr's code editor, so you can change the Argus settings without leaving Herdr.

## Mods tab

The window opens on the Mods tab. It has one switch per installed Argus mod, in the look of Herdr's Settings. A switch saves at once: it writes `mods.disabled` in `argus.json`, and the mods follow within a second.

- A mod that is off draws nothing and stops its work. The [README](../../README.md#settings-file) lists what stays.
- `argus-toolbar` and this window have no switch. They always stay on, so you can always turn the other mods back on.
- A switch rewrites `argus.json` as JSON with 2-space indents. The other settings stay as they were.
- A switch saves through the same check and safe write as Save. When the file has another problem, the problem shows under the switches and nothing is written.
- With unsaved edits in the `argus.json` tab, a switch writes nothing and asks you to save or revert them first.
- The window follows the file. When another program changes `argus.json`, the switches and the editor show the new text, unless the editor has unsaved edits. A switch that still meets a change it has not seen loads the file and asks you to click the switch again.
- The window lists the mods with a `mod.json` in Herdr's mods folder. When it cannot read that folder, it lists every Argus mod.

## argus.json tab

- Save checks the text first, with the same rules the mods use when they read the file. For text that is not JSON, or a setting with a wrong value, the window shows the problem under the editor (the first one of each section), and the file stays as it was.
- Save writes only when the file on disk is still the text the window last read. When another program changed it, the window says "argus.json changed on disk. Revert to load it, or copy your edits first." and writes nothing.
- Revert reads the file again. With unsaved changes, the first click asks and the second click discards them.
- Without `argus.json`, the window shows a short template with the default toolbar display. Save creates the file.
- Use the Save button to save.

The settings that `argus.json` holds are listed in the [README](../../README.md).

## Install

From the repo root:

```sh
sh scripts/install.sh argus-settings
```

## Open it

Open the command palette (⌘⇧P) and pick **Argus settings**; typing `argus` finds it.

The `mod.open` command opens the window, and runs again to close it. To open it with a key, add a line to the `global` section of `~/.config/herdr-app/keys.json` (⌘, is Herdr's own Settings):

```json
"cmd-shift-,": "mod.open:argus-settings"
```

From a terminal:

```sh
herdr-app do mod.open '{"name":"argus-settings"}'
```

The install script does not change your `keys.json`.
