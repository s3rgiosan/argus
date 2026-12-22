# Browser

Live view of agent's Playwright browser, in a pane beside the agent. Opens by itself when the agent starts a browser. Watch it, or take control to click, scroll and type.

<img src="../../screenshots/browser.png" alt="An agent's terminal on the left and its live browser page in the Browser pane on the right" width="800">

## What each part does

| Part | What it does |
|---|---|
| Browser pane | Shows the page the agent's browser is on, live. |
| **Take control** / **Release** | Sends your mouse and keyboard to the page, or stops. |
| **Open in browser** | Opens the address in your default browser. |
| Agent browser setup | Popup from the command palette with the `--bind` setup. |

## Setup

Playwright shares a browser only when its MCP server starts with `--bind`. Add it to the server's `args` in each Claude Code account, then restart the agents:

```json
"args": ["@playwright/mcp@latest", "--headless", "--bind"]
```

Argus never edits agent config. Without `--bind`, no pane opens. "Agent browser setup" in the command palette shows these steps.

`--bind` lets any program that runs as you connect to the agent's browser, not only Argus.

<img src="../../screenshots/browser-setup.png" alt="Agent browser setup popup with the args line" width="460">

## Browser pane

- Pane opens right of the agent and is named Browser. Focus stays where it was.
- Pane starts in watch mode: nothing you type or click reaches the page. Click **Take control**, or press Ctrl+], to send mouse and keyboard to the page. **Release** or Ctrl+] ends it. The agent keeps working meanwhile, so both can act on the page at once. Control also ends when the pane moves to another page by itself, for example a new tab or a popup, so what you type never lands on a page you did not pick.
- Ctrl with a letter goes to the page as Cmd on macOS, so Ctrl+A selects all. Ctrl+H is Backspace, Ctrl+I is Tab, and Ctrl+J and Ctrl+M are Enter, because a terminal sends the same byte for both.
- With more than one page open, top row lists them. The pane follows the newest page until you pick one.
- **Open in browser** opens the address in your default browser. That browser has none of the agent's logins.
- Browser closed: last picture stays, and the pane moves to the agent's next browser. Agent ended: the pane closes.
- Close the pane and it stays closed for that browser. The agent's next browser opens it again.
- Agent in a hidden tab, or behind a zoomed pane, gets its pane once it shows.
- One pane per agent. When an agent has two browsers at once, the pane shows one of them.

## Limits

- Chromium browsers only (Chrome, Edge, Chromium). Firefox and WebKit are skipped.
- Agents on this computer only, on macOS or Linux. Checked on macOS only.
- Needs `lsof` and `ps`, and the Argus toolbar (`argus-toolbar`), which opens the pane.
- On Linux, a custom `XDG_CACHE_HOME` is not followed.
- `--bind` and the file it writes are not a documented API (checked with `@playwright/mcp` 0.0.88). A file that Argus cannot read opens no pane.
- The browser must run on Node, from an installed `playwright-core` package. Argus opens no pane for another program or library, because the pane runs both. The check goes by name and path only: a program that runs as you and can write to Playwright's folder can still get past it.
- Pictures go straight to the terminal, at most 10 a second. Nothing is written to disk.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-browser"` to `mods.disabled` in `argus.json`. Open browser panes close, and come back when you turn it on again if their browser still runs. A pane you closed yourself stays closed.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-browser argus-toolbar
```
