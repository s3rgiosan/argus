# Argus space style

A popup that sets the color and the emoji icon of a space. In the Argus layout, right-click a space in the sidebar and pick "Color and emoji…"; that item takes the place of Herdr's Color item. From the command palette, "Space color and emoji…" styles the shown space. The top of the popup shows how the icon looks.

- Color: click one of Herdr's 6 theme colors or one of 16 swatches, or type a color as `#rrggbb` and press Enter or Set. Automatic removes the color, and the sidebar picks one of Herdr's colors again. The color goes to Herdr's own space colors, so every Herdr sidebar and the space picker show it.
- Emoji: click one in the grid, or type in the search field and press Enter to take the first match. You can also paste any single emoji into the search field. The tabs above the grid pick a category. No emoji removes it.

The emoji is the space's icon: it does not change the space's name. It is kept in the shared value `argus-space-style.emojis`. The Argus sidebar draws it as the space's mark, in place of the first letter or the color dot. Herdr's own sidebar and the space picker do not show it. A space whose name starts with an emoji shows the stored emoji instead.

The popup stays open after a pick, so you can set both. Esc closes it.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-space-style
node scripts/build-layout.mjs
```

The layout build adds the sidebar hooks to the Argus sidebar. It needs Herdr 0.1.19's sidebar (`sheet-side`).
