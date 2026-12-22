# Argus toolbar

Buttons beside Herdr's tab bar, styled like Herdr's Files and Changes buttons, that open this repo's panel mods in a panel on the right. A click opens the mod's panel; a click on the open one closes it. The panel column takes its width and drag limits from Herdr's own `panel` block in `main.json` (368 px, 280 to 900 px today).

<img src="../../screenshots/toolbar.png" alt="Toolbar with one button per panel mod" width="645">

## What each part does

| Part | What it does |
|---|---|
| Panel buttons | Open and close the panel of each mod. |
| `N ›` chip | Lists the buttons that do not fit. |
| Browser watch | Opens the live browser of an agent, for `argus-browser`. |

## Order and look

Set both in `~/.config/herdr-app/argus.json`. The toolbar follows the file as you save it, and its block resizes to fit.

```json
{ "toolbar": { "order": ["argus-tsk", "argus-claude-usage"], "display": "both" } }
```

- `order`: the listed buttons come first, in that order. The others follow, A to Z by label.
- `display`: `"icons"` (the label is a tooltip), `"labels"`, or `"both"` (the default). With `"both"`, the toolbar shows icons only when the window is too narrow for the labels, like Herdr's Files and Changes buttons.
- In every mode, a "N ›" chip replaces the buttons that do not fit, like Herdr's hidden-tabs chip. A click on it lists them.
- A bad value for one setting leaves the other setting as it is. When the file is not valid, a toast says so and the defaults show.
- When the file cannot be read, a toast with the title "argus.json could not be read; using the default settings" and the body "The file is too large or is not a file." shows once, and the defaults show.

## Add a button

`scripts/build-layout.mjs` places the toolbar in the `Argus` layout with one button for each installed mod that declares a panel in its `mod.json`:

```json
{ "panel": { "label": "Usage", "icon": "icons/chart-line.svg" } }
```

`icon` is a path inside the mod's folder. Run `node scripts/build-layout.mjs` again after installing a mod to add its button.

## Browser panes

Unless `argus-browser` is off, the toolbar also watches for Playwright browsers that agents start and opens the live view beside the agent. Without `argus-browser` installed, no pane opens. See the [`argus-browser` README](../argus-browser/README.md).

## Fonts

Herdr embeds only the regular face of Geist, its font for mods, so bold and italic text drew as regular text: `<strong>` and `<em>` in HTML, `**bold**` and `*italic*` in Markdown, and semibold titles. The toolbar carries the Geist Medium, SemiBold, Bold, Italic and BoldItalic faces in `fonts/` (SIL Open Font License, `fonts/LICENSE-Geist.txt`). Herdr loads them when it starts, for every layout. Restart Herdr once after you install them.

## Turned-off mods

A mod that is off in `mods.disabled` has no button. When its panel is open, the panel closes. The toolbar itself cannot be turned off, so the Settings window stays in reach.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-toolbar
node scripts/build-layout.mjs --switch
```
