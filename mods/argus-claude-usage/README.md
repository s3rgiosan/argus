# Claude usage

Claude plan usage for every Claude Code account on this computer, one section per account.

<img src="../../screenshots/claude-usage.png" alt="Claude usage panel with the limits of two accounts" width="376">

## What the panel shows

- Session, weekly and per-model limits (for example Fable), each with time to reset ("Resets soon" once the reset time has passed) and pace: how much is in reserve or in deficit, and whether it lasts until the reset.
- This week's usage by surface (Claude Code, Chats, Cowork), when the account reports it.
- Extra usage: off, or spent of the monthly limit.
- A toast when an account's session or weekly use reaches 80%, once per window.
- The mark on a limit's bar is the even pace: how much of the window has passed. Use left of it is in reserve, use past it is in deficit.
- Status page, at the bottom, opens Claude's status page.

## Accounts and settings

<img src="../../screenshots/claude-usage-settings.png" alt="Claude usage settings: accounts, added folders, refresh interval and command" width="376">

The mod finds the accounts by itself: `~/.claude` and every `~/.claude-*` folder that holds a `.claude.json`. Folders signed in to the same account show once. In settings (the gear icon) you can:

- hide a folder (when another folder is signed in to the same account, that one shows instead);
- give it a display name, shown instead of the organization name from Claude;
- add a profile folder with another name or place (an absolute path, or one starting with `~`);
- set the refresh interval (1, 5 or 15 minutes);
- point to another `claude` command.

## Open it

- In the `Argus` layout: the Usage button beside the tab bar opens a panel on the right. It takes its width and drag limits from Herdr's own `panel` block in `main.json` (368 px, 280 to 900 px today).
- As a popup: run "Claude usage" from the command palette. Its pane icon opens it as a pane beside your terminals.

Usage refreshes while the mod is open. All open copies share one refresh, and at most one `claude` process runs at a time. The accounts found stay in memory for 1 hour. The refresh button, a change of the extra folders and a forced refresh find them again.

When a refresh of an account fails, the account keeps its last good usage and adds the line "Last refresh failed · <reason> · <ago>". A good reply removes the line. A good reply older than twice the interval plus one minute is not kept.

## How it gets the numbers

For each account, the mod runs Claude Code (`usage.sh`) and asks it for usage with the `get_usage` control request. Claude Code signs in by itself; the mod never reads a token. The default account runs with `CLAUDE_CONFIG_DIR` unset, every other account with `CLAUDE_CONFIG_DIR=<folder>`.

- `get_usage` is not a documented Claude Code API. A Claude Code update can change or remove it; the account then shows "Usage unavailable".
- An account whose sign-in no longer works shows "Open Claude with this account to sign in". Asking such an account can leave its stored tokens empty; Claude Code does that, not the mod.
- macOS or Linux (`sh`, `mkfifo`).

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-claude-usage"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Usage button and panel go away and no Claude Code run starts. A fetch that runs stops after the account it reads now. Claude usage in the command palette shows a toast that says the mod is off, because Herdr lists palette entries from `mod.json`.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-claude-usage
node scripts/build-layout.mjs
```
