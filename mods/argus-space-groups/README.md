# Space groups

Named groups of spaces in the Argus sidebar. Groups such as "Personal" or "Work" sort the spaces into folding sections, so spaces of different work are easy to tell apart.

<img src="../../screenshots/space-groups.png" alt="Sidebar with the groups Shop, Docs and No group" width="268">

The mod holds the popups; the group headers are part of the Argus sidebar (`argus-sheet-side`, or `argus-spaces` in a layout made before Herdr 0.1.19).

## What each part does

| Part | What it does |
|---|---|
| Group header | Names and folds a group; right-click opens its menu. |
| New group | Makes a group. |
| Group menu | Adds spaces, renames, moves or deletes the group. |

## Groups

<img src="../../screenshots/space-groups-name.png" alt="New group name field" width="260">

- New group: the folder-plus button in the sidebar's title row opens a name field. Enter saves. A name is 1 to 40 characters, and no two groups share a name (case does not count). "No group" is kept for the spaces without a group.

<img src="../../screenshots/space-groups-menu.png" alt="Group menu: Add spaces, Rename, Move down, Delete group" width="218">

- A group header shows the name, a fold chevron and, on hover, an options button. A right-click on the header opens the same menu: Add spaces…, Rename, Move up, Move down and Delete group.
- Add spaces… lists the open spaces of that machine, one row per repo. A tick marks the ones in this group; a row in another group shows that group's name. A click puts a row in this group or takes it out.
- A drag of a space onto a group header, or onto a space in another group, puts it in that group. The No group header takes a space out of its group.
- Delete group asks nothing first. Its spaces go to No group.
- A group belongs to the repo, not to the space: every worktree space of a repo is in its group, and a repo that you open again comes back in its group. A space outside any repo is grouped on its own, until it closes.
- With no groups, the sidebar is Herdr's, plus the New group button.

## Order

- Herdr's space order follows the groups, so the numbers on the narrow rail match the sidebar.
- The order of the spaces inside each group is saved. When Herdr starts again, for example after an update, the sidebar puts the spaces back in that order. A drag or any other move of a space after that is saved too.

The groups are kept in Herdr's shared state, so they survive a restart. Each Herdr app keeps its own groups.

## Open it

In the `Argus` layout: the sidebar's New group button and its group headers.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-space-groups"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Argus sidebar shows Herdr's plain space list: no group headers, no New group button, and Herdr's own space order. The groups stay saved and come back when you turn the mod on.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-space-groups
node scripts/build-layout.mjs
```

The layout build adds the groups to the sidebar only when this mod is installed. After you remove the mod, run `node scripts/build-layout.mjs` again to take the groups and the New group button out of the sidebar.

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC, `icons/LICENSE-Lucide.txt`).
