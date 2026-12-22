# Space style

A popup that sets the color and the emoji icon of a space.

<img src="../../screenshots/space-style.png" alt="Color and emoji popup of a space" width="340">

## Open it

- In the Argus layout: right-click a space in the sidebar and pick "Color and emoji…" ("Color" with color marks). That item takes the place of Herdr's Color item.
- From the command palette: "Space color and emoji…" styles the shown space.

## What the popup does

The top of the popup shows how the icon looks.

- Color: click one of Herdr's 6 theme colors or one of 12 more colors, or type a color as `#rrggbb` and press Enter or Set. With letter marks, No color (a ring with a red bar) draws the mark with no fill and the letter in the text color. Herdr's own color stays for color marks, Herdr's sidebar and the space picker. Automatic removes the color, and the sidebar picks one of Herdr's colors again. The color goes to Herdr's own space colors, so every Herdr sidebar and the space picker show it.
- Emoji: click one in the grid, or type in the search field and press Enter to take the first match. You can also paste any single emoji into the search field. The tabs above the grid pick a category. No emoji removes it.

What the popup offers depends on Settings › Look › Space marks. The Argus layout calls the Letter choice "Letter or icon". With Color, the space menu's item reads "Color", the popup shows only the colors, and the sidebar shows only each space's color. With Letter or icon, it shows the colors, No color and the emoji.

The popup stays open after a pick, so you can set both. Esc closes it.

## Where the emoji shows

The emoji is the space's icon: it does not change the space's name. It is kept in the shared value `argus-space-style.emojis`. With letter marks, the Argus sidebar draws it as the space's mark, in place of the first letter. Herdr's own sidebar and the space picker do not show it. A space whose name starts with an emoji shows the stored emoji instead.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-space-style"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Argus sidebar draws Herdr's own space marks, and the space menu shows Herdr's own Color item. The emoji stay saved and come back when you turn the mod on. A color set with the popup is Herdr's own space color, so it stays. Space color and emoji… in the command palette shows a toast that says the mod is off, because Herdr lists palette entries from `mod.json`.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-space-style
node scripts/build-layout.mjs
```

The layout build adds the sidebar hooks to the Argus sidebar. It needs Herdr 0.1.19's sidebar (`sheet-side`).
