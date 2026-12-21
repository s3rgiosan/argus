# Argus Browser

Live view of agent's Playwright browser, in a pane beside the agent. Opens by itself when the agent starts a browser. Watch it, or take control to click, scroll and type.

## Setup

Playwright shares a browser only when its MCP server starts with `--bind`. Add it to the server's `args` in each Claude Code account, then restart the agents:

```json
"args": ["@playwright/mcp@latest", "--headless", "--bind"]
```

Argus never edits agent config. Without `--bind`, no pane opens. "Agent browser setup" in the command palette shows these steps.

`--bind` lets any program that runs as you connect to the agent's browser, not only Argus.

## Use

- Pane opens right of the agent and is named Browser. Focus stays where it was.
- Pane starts in watch mode: nothing you type or click reaches the page. Click **Take control**, or press Ctrl+], to send mouse and keyboard to the page. **Release** or Ctrl+] ends it. The agent keeps working meanwhile, so both can act on the page at once.
- Ctrl with a letter goes to the page as Cmd on macOS, so Ctrl+A selects all.
- With more than one page open, top row lists them. The pane follows the newest page until you pick one.
- **Open in browser** opens the address in your default browser. That browser has none of the agent's logins.
- Browser closed: last picture stays, and the pane moves to the agent's next browser. Agent ended: the pane closes.
- Close the pane and it stays closed for that browser. The agent's next browser opens it again.
- Agent in a hidden tab, or behind a zoomed pane, gets its pane once it shows.
- One pane per agent. When an agent has two browsers at once, the pane shows one of them.
- Turn it off in Argus settings, under Mods. Open browser panes close.

## Limits

- Chromium browsers only (Chrome, Edge, Chromium). Firefox and WebKit are skipped.
- Agents on this computer only, on macOS or Linux. Checked on macOS only.
- Needs `lsof` and `ps`, and the Argus toolbar (`argus-toolbar`), which opens the pane.
- On Linux, a custom `XDG_CACHE_HOME` is not followed.
- `--bind` and the file it writes are not a documented API (checked with `@playwright/mcp` 0.0.88). A file that Argus cannot read opens no pane.
- Pictures go straight to the terminal, at most 10 a second. Nothing is written to disk.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-browser argus-toolbar
```
