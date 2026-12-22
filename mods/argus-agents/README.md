# Overview

A board of the agents that need you: waiting on you, failed or finished, as cards with what each agent asks or did. Working agents show as one line each, and the rest go in folded lists. Panel on the right.

<img src="../../screenshots/agents.png" alt="Overview panel with cards for a waiting, a failed and two finished agents" width="376">

Herdr's own Agents list shows every agent with its status, pins and next agent. This board puts the agents to act on first, keeps a finished agent until you deal with it, and lets you snooze or close one.

## What each part does

| Part | What it does |
|---|---|
| Needs you, Failed, Finished | One card per agent to act on: what it asks, why it failed or what it did. |
| Working | One line per agent that runs, with its last action and a Stop button. |
| Idle, Older, Snoozed | Folded lists for the rest. |
| Snooze menu | Hides an agent until a time, or until it changes. |

## Sections and cards

- Open sections with counts: Needs you (the agent waits on you), Failed (the agent reported an error) and Finished (the agent finished its work). The header shows how many cards are in them. On the right it shows how many agents are working and how long agents waited on you in the last 2 hours, for example "2 working · waited on you 38m". Time in which several agents waited at once counts once.
- Cards: each agent in these sections gets a card. The top line shows the agent's icon, its space and tab name, and a pill with the state and its time ("Waiting 4m", "Failed 2m", "18m ago"). Under it:
  - The last prompt you gave a Claude Code agent, on one line after a "›" mark. On a card that a sub-agent moved, it is the sub-agent's task.
  - Needs you: the question and its answers, with the tool line above it for a permission prompt. The answers of a permission prompt show one per line: click one to answer the agent from the card. Overview reads the screen again first and presses the answer's number only when the agent still shows the same prompt, with the same command or file preview; else it shows a warning and does not answer. Other answers show on one line, for example "1. No, exit  2. Yes, I trust this folder". Another program shows "Waiting for you".
  - Failed: the last 3 lines of the screen.
  - Finished: the recap, or else the start of the last reply.
  - The agent's sub-agents, one line each with a status dot and word.
  - A strip of the last 2 hours, with now on the right, colored by state.
  - Chips: the branch, the job and step of an agent that Jobs started ("<job> · <step>", when Jobs is installed), the lines added and deleted in the folder (`git diff HEAD`), and the open pull request with its checks, from the Pull requests panel when it is installed. The Open button on the right shows the agent.
- Only Claude Code screens are read, so the question, the failed lines and the finished text show only for a Claude Code agent. A card leaves out what it cannot read for sure. Text read before the agent's last change does not show.
- Working: an open section with one line per agent: icon, space and tab name, the last action of a Claude Code agent, the job and step chip of a Jobs agent, a small strip and the time. Its sub-agents show under it. On hover, the time gives way to a Stop button, which presses the agent's stop key (`hc interrupt`). The line shows "Stopping…" until the stop is done.
- Sub-agents: a sub-agent shows under its parent, never on its own. When a sub-agent waits on you, its parent moves to Needs you, also from Failed. When a sub-agent fails, a parent that does not wait or fail moves to Failed. The card then shows the sub-agent's question or its last lines. A snoozed parent comes back while a sub-agent raises it. Click the bright sub-agent line to show the sub-agent; a click anywhere else on the card shows the parent. The card's strip shows the sub-agent's states.
- Folded lists after them, closed at first, each with a count: Idle, Older and Snoozed. A click on the title opens or closes one.
- Rows in the folds: the agent's icon (the account's icon for a Claude Code account that `agents.accounts` in `argus.json` maps), its space and its tab name (or its title, when the tab has no name), and how long it has been in that state. Cards and lines show the same icon and names. Pinned agents come first, then the newest change. The focused agent's card or row is highlighted.
- Click a card, a line or a row: Herdr shows the agent's pane. A failed helper without a pane opens in a peek.

### When an agent counts as finished

- A finished agent stays under Finished after you look at it, until it works again or you snooze it. Herdr's "done" turns "idle" once you look, so Finished also counts an idle agent that was working before.
- An agent that finishes while its pane is the focused pane and Herdr is in front (you were watching it) goes to Idle, not Finished. Herdr's "done" means you were not looking, so a done agent goes to Finished. An agent that finished while you looked elsewhere stays Finished, also after you focus it.
- A finished row older than 1 hour moves from Finished to Older. Snooze and Reopen work on it as before.

## Snooze and close

<img src="../../screenshots/agents-snooze.png" alt="Snooze menu: 1 hour, 3 hours, Tomorrow morning, Until it changes" width="250">

- Snooze: the clock button on a card or a row (shown on hover) opens a menu: 1 hour, 3 hours, Tomorrow morning (09:00 today before 09:00, else the next day) or Until it changes. Up and Down move, Enter picks, Esc closes. A snooze ends at its time, or sooner when the agent's state changes (for example, a waiting agent gets an answer and works again). On a card that a sub-agent moved, the snooze is for the sub-agent, and the card goes to Snoozed until that snooze ends.
- Snooze in the sidebar: in the Argus layout, the sidebar's Agents list shows a snoozed agent as idle until the snooze ends. It moves to the Idle section, which is folded at first, or keeps its place in the by-space view, and it shows no attention mark. Herdr's next agent order follows the list. The sidebar also ends the snooze when the agent's state changes while this board is not open. With this mod turned off, the sidebar shows Herdr's states.
- Snoozed: snoozed rows go to the Snoozed list at the bottom. Each row shows when its snooze ends. The Reopen button (on hover) puts the row back in its section. For a parent that sits in Snoozed because its sub-agent is snoozed, Reopen removes the sub-agent's snooze. Working lines and Idle rows have no snooze.
- Close: the × button next to Snooze or Reopen (shown on hover) ends the agent: it closes the agent's pane, as the pane's own close button does, or ends its terminal when it has no pane. Sub-agents that depend on it end too. On a card that a sub-agent moved, or a Snoozed row that a sub-agent's snooze holds, Close ends only that sub-agent. Herdr can ask you to confirm before it closes the pane. Use it when an agent is done and you no longer need it. Working lines and Idle rows have no close button.

## Reads and limits

- Live: the board looks at Herdr's agents every second. It reads the screens of waiting and working Claude Code agents every 5 seconds, and the git changes of each card's folder on this computer every 30 seconds. Snoozes, the remembered states, the 2-hour history and the read screens are kept in Herdr's shared state, so they survive a restart and every open copy shows the same.
- Failed shows only agents whose program reports an error status to Herdr. An agent that exits does not show, because Herdr closes its pane.

## Open it

In the `Argus` layout: the Overview button beside the tab bar.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-agents"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Overview button and panel go away, and the mod reads no terminal screens and no git diffs. Turned on, it reads at once. The account icons in the agents list and the tab bar stay, because they come from `agents.accounts` in `argus.json`, not from this mod. To drop them, remove `agents.accounts`.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-agents
node scripts/build-layout.mjs
```

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC, `icons/LICENSE-Lucide.txt`).
