# Space style

A popup that sets a space's color and emoji icon. The color goes to Herdr's shared `space.colors`, which Herdr's sidebars and space picker read. The emoji goes to the shared `argus-space-style.emojis`, and the Argus sidebar copy draws it as the space's mark. The space's name does not change. In the Argus sidebar, the space menu's "Color and emoji…" item opens the popup in the place of Herdr's Color item.

## What you see

- `mod.json`: `"place": "none"`, title "Space style", an overlay of 340 × 500 px, and a palette entry "Space color and emoji…" that runs `mod.open {name: "argus-space-style"}`.
- A title row: a 22 px preview of the icon (the stored emoji, else the name's whole leading emoji, else the first letter, on the space's color) and the space name in `muted`. The fill and the text color follow Herdr's sidebar: `markFill` and `markText` in `space-style.js`.
- "Color" (`fieldLabel`): first a row of Herdr's 6 theme colors (`THEME_COLORS`, stored as names such as `ansi6`, each with its name as a tooltip and drawn with `markFill`), then two rows of 8 round 22 px hex swatches. The swatch of the stored color (compared with `normalHex`, so case does not count) has a `foreground` ring. Under them: a 20 px dot that shows the typed hex color while the field has the keyboard, else the stored color (through `markFill`), a `field` with `#rrggbb` as the placeholder, a Set `button` and an Automatic `button`. A bad hex value shows an `errorLine`: "Type a color as #rrggbb.".
- "Emoji" (`fieldLabel`) with a small No emoji `button` on the right, enabled when the space has an emoji. A `field` "Search emoji". A row of 10 category tabs (26 px, the category's emoji, its name as the tooltip, `selected` when shown) on a 1 px `dim` line, stronger than `border` so the tabs read apart from the grid. Under it, an 11 px `dim` heading: the category's name, or `Results for "<search>"`, as the headings of Herdr's `new-menu`. A grid of 32 px emoji cells, 9 per row, in a `v_flex` with `overflow_y_scrollbar()`. The current emoji is `selected`. A search with no match shows "No emoji found.".
- A closed space shows "This space was closed.".

## How it behaves

- The space is `props().space` when given, else the shown space. The sidebar's menu item opens the popup as a 340 × 500 dialog with `props: { space }`.
- A swatch, Set or Enter in the hex field writes `space.colors` once (`colorPlan`). Automatic deletes the entry; Herdr's sidebar then gives the space a palette color again. Each of these also fills the field from the saved color (`hexText`: the hex color, else empty). A bad hex value sets the error and calls `cx.notify()`, because nothing shared changes.
- Shared key `argus-space-style.emojis`: per space id, one whole emoji. An emoji pick writes it once (`emojiPlan`), and No emoji removes the space's entry. Each write drops values that are not one whole emoji. It keeps the entries of spaces that `spaces()` does not list, because a space on an offline or loading machine is missing from it for a while. `emojiOf` reads one space's emoji.
- A color set somewhere else while the popup is open (Herdr's Color menu, another copy) reaches the field through `followColor`: `render` sees a stored color other than the one the field was filled from, and starts one `cx.spawn` that fills the field again. When the person typed in the field, the typed text stays.
- Search (`findEmoji`): every typed word must start one of the emoji's words. A search that is one whole emoji gives that emoji, also one the list does not have, so a pasted emoji can be picked. Enter takes the first match.
- The search field takes the keyboard on open, and again after 300 ms, as Herdr's picker does.
- The popup stays open after a pick. Esc closes it (Herdr).

## Built from

- `main.js`: the `View`, with `field`, `button`, `fieldLabel`, `errorLine` and `mutedText` from `ui.js` and `createInputs` from `pane.js`; `spaces`, `shared`, `setShared`, `theme`, `props`, `checking` from `herdr`; `View`, `div` from `gpui-kit`; `v_flex`, `h_flex` from `gpui-base`.
- `space-style.js`: the emoji list (`CATEGORIES`), the swatches, `THEME_COLORS`, `markFill`, `markText`, `gridRows`, `findEmoji`, `normalHex`, `hexText` and `colorPlan`. It passes on `leadingEmoji`, `emojiPlan` and `emojiOf` from `space-emoji.js`. Pure, tested with `node --test` (`tests/space-style.test.js`).
- `space-emoji.js` (from `lib/`): `EMOJI_KEY`, Herdr's leading-emoji rule (`leadingEmoji`), `emojiOf`, `emojiPlan` and `styledName`. The sidebar copy uses the same file.
- `ui.js`, `menu.js`, `pane.js`, `values.js` and `space-emoji.js` are copies of the files in `lib/`.
- The sidebar hooks: `scripts/space-style.mjs` patches the `argus-sheet-side` copy when this mod is installed. `addStyleMenu` puts `argusStyleItem(id)` in the place of Herdr's Color item in `menus.js`. `addStyleMarks` adds `w = argusStyled(w)` at the top of `row` (not for a worktree row) and `compact` in `spaces.js`. `lib/space-style-view.js` holds both hooks. Tested in `tests/space-style-patch.test.js` and `tests/space-emoji.test.js`.

## Watch out

- The grid scrolls with `overflow_y_scrollbar()`, as Herdr's `new-menu` popup does. With `scrollArea` from `ui.js`, which lays a `Scrollbar` over the list, and with one wrapping row, the emoji cells took no clicks in the popup.
- `leadingEmoji` uses Herdr's own regular expression from `mods/spaces` and `mods/picker`. The popup uses it to accept only one whole emoji, as Herdr would draw it. A test checks that every emoji in the list passes.
- The swatches are hex values, not `theme()` colors. They are colors a person stores, as Herdr's sidebar stores hex values in `space.colors`, and they must look the same in every theme. Theme `ansi` colors can be too pale under the white letter of a space mark.
- The theme colors keep their names, so they follow the theme. With letter marks, Herdr draws each one in a strong color of its hue (`STRONG` in sheet-side's `spaces.js`), and `markFill` copies that table. `markText` copies Herdr's `letterMark` rule: white, or `#1b1b1b` on a light custom color. Recheck both against `spaces.js` after a Herdr update.
- Herdr 0.1.19's sidebar (`sheet-side`) has its own Color item in the space menu, with Herdr's 6 palette colors. The copy replaces it, because the popup writes the same `space.colors` and offers the same 6 theme colors, more hex colors and the emoji. With the Color item gone, the menu's swatch row never shows.
- Herdr's sidebar draws a space's mark from the leading emoji of its name (`EMOJI.exec(w.name)` in `row`, `compact` and `letterMark`). `argusStyled` hands those methods the space with the stored emoji at the start of its name (`styledName`), so the copy draws the emoji with Herdr's own code, in both mark styles. A worktree row draws a branch icon, so it keeps the plain name.
- Herdr's sidebar, the space picker and the tab titles do not read `argus-space-style.emojis`. Herdr's space menu cannot take items, so only the sidebar copy can open the popup from it.
- When a hook's anchor changes in a Herdr update, `build-layout.mjs` writes the copy without these hooks and prints a warning.
