# Claude usage

A panel with Claude plan usage for every Claude Code account on this computer, one section per account: session, weekly and per-model limits with reset times and pace, this week's usage by surface, and extra usage. It finds the accounts by itself, so a work account in its own `CLAUDE_CONFIG_DIR` shows next to the personal one.

## What you see

- Opens from the Usage button of `argus-toolbar` in the `Argus` layout (`mod.json` declares `"panel": { "label": "Usage", "icon": "icons/chart-line.svg" }`) as a panel in the `argus-panel` column (size, min and max copied from Herdr's `panel` block: 368 px, 280 to 900 px today), as a popup (`mod.open`, 360 × 640 from `mod.json` `overlay`, opened from the command palette through the `palette` entry "Claude usage" in `mod.json`), or as a pane (`pane.split { direction: "right", mod: "argus-claude-usage" }`); the popup's pane button opens the pane and closes the popup.
- `mod.json` `"place": "none"`: Herdr docks it nowhere by itself.
- Drawn with `ui.js` (a copy of the repo's `lib/ui.js`), in the sizes of Herdr's own panels: a frame with 10 px corners on `background` with a 1 px `border`, 13 px text; a 42 px header (14 px side padding, semibold title, bottom border) with 26 px icon buttons (14 px icons: refresh, open as pane in the popup only, settings; the refresh icon turns while a read runs). Icons Herdr ships with the same drawing (chevron-left, settings, panel-right) load from Herdr's `mods/workspace-chrome/` folder when it exists, probed once in `init` with `readTextFile`; the Lucide copies in `icons/` show otherwise; a scroll area with 6 px padding and Herdr's scrollbar; a bottom bar (top border) with Status page (status.anthropic.com) as a 28 px row.
- One section per account, in discovery order, separated by a 1 px `border`:
  - A 7 px-radius row (hover `hover`, click folds): the account title, semibold; the email under it at 11 px `dim`, unless the email is the title; plan on the right, 12 px `muted`.
  - "Updated N ago", 11 px `dim`, with a small turning refresh icon in front while that account reads.
  - One block per limit, 12 px: "Session 16% used" (semibold) / "Resets in 2h 26m" (`muted`), a 6 px meter (track `border`, fill `accent`, width = % used, like the surface rows) with a 1 px `foreground` tick at the share of time used (fill past the tick = deficit), then the pace line at 11 px `muted`: "33% in reserve · Lasts until reset", "12% in deficit · Runs out in 1h 5m", "On pace · …" or "Ran out". Limits: Session (5 h), Weekly (7 d), then per-model weeklies by name (e.g. "Fable").
  - "This week by surface" (a section title), then 22 px rows: label, meter, percent (rows at 0 % left out). Only when the account sends a breakdown.
  - "Extra usage" "Off", or "Extra usage this month" "0.00 USD of 20.00 USD".
- Toast (`notify`, level warning): `Claude <account title>: session at 85%` / `Resets in 1h 5m`, once per window when session or weekly use reaches 80%. Sent windows are kept in `shared` (`argus-claude-usage.alerts`) until they reset.
- Account title: the Display name set in settings, else the organization name, else the email, else the folder.
- Settings view: same frame; header (14 px side padding) with a back icon and "Settings". Sections titled like Herdr's group headings (11.5 px, medium, `dim`): Accounts (28 px rows: the organization name from Claude (else the email or folder), the folder on the right (`~/.claude-work`) and Herdr's Settings switch (36 × 20 px, `accent` when shown); a Display name row under each: a 12 px semibold label left of a field, its placeholder that name); Added folders (rows with Remove, then a 32 px field with an `accent` border while focused and an Add button, `raised` with a `border`); Refresh every (1 / 5 / 15 min as Herdr's Settings segmented control); Claude command (field; empty = `claude` on PATH, saved on Enter or when focus leaves).

## How it behaves

- Every open copy draws the usage kept in `shared` (`argus-claude-usage.data`). Every 30 s each copy checks whether the data is older than the interval (default 5 min) or a refresh was asked for; the copy that takes the lock (`argus-claude-usage.lock`, 2 min, renewed per account) finds the accounts and asks Claude Code for each one's usage, one at a time. At most one `claude` process runs. A copy that closes gives the lock back.
- Data older than twice the interval plus a minute is not shown (after a restart, say).
- A fetch stores its entry through `mergeEntry(previous, reply, now, maxAge)` (`usage.js`), with `maxAge` twice the interval plus a minute. A good reply replaces the entry. An error reply keeps a previous `ok` reply that is not older than `maxAge` and records `lastError { message, at }` beside it; the section shows `Last refresh failed · <message> · <ago>` (`errorLine`) right under the "Updated N ago" line. Without such a previous reply, the error reply replaces the entry.
- Discovery runs again only when `force` is set, the extra folders changed (`extraKey`) or the last discovery found no profile (a failed read gives none), or the last discovery is `DISCOVERY_TTL`, 1 hour, old; else the profiles of the last discovery are used.
- Account states: usage; "Open Claude with this account to sign in" (Claude Code has no usable sign-in there); "No plan limits for this account"; "Usage unavailable · <reason>", where the reason is "No usage reply" (no reply in 15 s), "Claude Code not found", "Could not run Claude Code", "usage.sh exited with N", "Unreadable usage reply", or "Claude Code: <its error text>".
- Clicking an account's header row folds it; folds and settings persist in `shared` (`argus-claude-usage.folded`, `argus-claude-usage.settings`).
- Hiding a folder removes it and stops its requests; when another folder is signed in to the same Claude account, that folder shows instead (one section per account, the first visible folder). Added folders must be absolute (`~` allowed); adding one checks it for a profile at once.
- A limit toast is keyed by account, window and reset minute: Claude reports the same reset with a different fraction of a second on each fetch.
- A copy re-checks the lock before and after each `claude` run and writes only while it holds it; before a run it writes the lock again only when less than half of its time is left (`lockNeedsRenewal`); `finally` and `close()` clear `fetching` and free the lock when this copy holds it; `init` clears a `fetching` mark that no live lock covers (`staleFetching` in `usage.js`); `writeData` and the alerts write store a value only when its JSON differs.
- Off switch: `createModSwitch` (`mod-switch.js`) follows `mods.disabled`. While `argus-claude-usage` is off, `render` gives an empty `div` and `startSync` returns at once. A fetch that runs checks the switch before each account and stops. A popup closes with `offToast("Claude usage")`, also when it opens from the palette while the mod is off. Turned on, the copy starts a sync.

## Built from

- `mod.json`: `{ "place": "none", "title": "Claude usage", "overlay": { "width": 360, "height": 640 }, "panel": { "label": "Usage", "icon": "icons/chart-line.svg" }, "palette": [{ "title": "Claude usage", "command": "mod.open", "args": { "name": "argus-claude-usage" }, "words": "claude plan limits session weekly" }] }`.
- Copies of the files in `lib/`: `gate.js` and `sync.js` (one run at a time; which copy holds the lock), `ui.js` and `menu.js`, `icons.js`, `pane.js` (the Status page link opens with `cx.open_url` through `openInBrowser`; `createInputs`), `follow.js`, `paths.js`, `accounts.js` and `profile-io.js` (the profile search), and `values.js`.
- `main.js`: the `View`; `exec`, `home`, `appHome`, `readTextFile`, `checking`, `theme`, `shared`, `setShared`, `props`, `closeOverlay`, `notify` from `herdr`; `randomUUID` from `crypto`; the UI from `ui.js`. Every `cx.spawn` body starts with `await cx.sleep(0)`.
- `accounts.js`: `discover` lists `~/.claude` (label file `~/.claude.json`) and each `~/.claude-*` folder or added folder with a `.claude.json`, label from its `oauthAccount`; `visibleProfiles` drops hidden folders, then keeps the first folder per `accountUuid`.
- `settings.js` (`normalizeSettings`, `isHidden`, `toggleHidden`, `addExtra`, `removeExtra`, `setName`, `pendingMoves`, `INTERVALS`), `alerts.js` (`dueAlerts`, the near-limit toasts), `title.js` (`accountTitle`, the name an account shows) and `format.js` (`formatDuration`, `formatAgo`): the mod's own pure modules, tested with `node --test`.
- `usage.sh`: runs `claude -p --safe-mode --no-session-persistence --input-format stream-json --output-format stream-json --verbose`, writes `{"type":"control_request","request_id":"argus-claude-usage","request":{"subtype":"get_usage","skip_behaviors":true}}` to its stdin through a FIFO, prints the first `control_response` line. Exit 0 / 1 (no reply) / 127 (no `claude`). It removes only the stale `argus-claude-usage.*` temp folders (older than 60 minutes) that the current user owns (`find -user`), and checks for the reply twice a second until the timeout. Run through `/usr/bin/env -u CLAUDE_CONFIG_DIR` for the default profile and `/usr/bin/env CLAUDE_CONFIG_DIR=<folder>` for the others, because `exec` sets neither stdin nor environment.
- `usage.js`: reads `rate_limits.limits[]` (`session`, `weekly_all`, `weekly_scoped` + `scope.model.display_name`), falls back to `five_hour` / `seven_day`, `seven_day_breakdown.rows[]`, `spend`. Pace: margin = % left − % of time left; `timeUsed` = 100 − % of time left, for the tick; run-out from the current rate.
- `mod-switch.js`: a copy of `lib/mod-switch.js` (`createModSwitch`), with the copies of `argus-file.js`, `paths.js` and `values.js` that it imports.

## Watch out

- `get_usage` is not a documented Claude Code API; an update can change it.
- Run the default profile with `CLAUDE_CONFIG_DIR` unset. Set to `~/.claude`, Claude Code uses another Keychain entry.
- Asking a profile whose sign-in is dead can leave its stored tokens empty; Claude Code does that, not the mod. Only real profile folders are asked.
- Herdr app 0.1.16 does not load a symlinked mod folder: copy it.
- Herdr 0.1.16 does not dock a new mod into its shipped `main` layout (tested with `"place": "right"`), and its footer and tab bar have no extension points. The `Argus` layout (`scripts/build-layout.mjs`) gives it a toolbar button and a panel.
- `moveOldKeys` does not run while `checking()` is true (`herdr-app check`).
- Toasts appear only while a copy runs (the panel, a pane, even in a hidden tab, or the popup).
- Props reach the mod through `props()` from `herdr`, not through `init`'s first argument.
- macOS and Linux only.
- Credit: the `get_usage` approach and the helper's steps follow [VladTemp27/herdr-mods](https://github.com/VladTemp27/herdr-mods) `usage-limits`, which credits [jmalicki/herdr-mod-ai-usage](https://github.com/jmalicki/herdr-mod-ai-usage). No code is copied.
