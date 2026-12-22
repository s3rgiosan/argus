# Artifacts

The files that Claude Code agents write, ready to review in Herdr. The panel lists each plan, report, page or picture that an agent created or wrote over, and a pane shows it beside the terminals. You mark a file reviewed, or send feedback to the agent that wrote it.

## What each part does

| Part | What it does |
|---|---|
| Artifacts panel | Lists the files to review, sent back and reviewed. |
| File pane | Shows one file, with a bar to mark it reviewed or send feedback. |
| Settings | Picks which files show and how long an ended agent's files stay. |

## Artifacts panel

<img src="../../screenshots/artifacts.png" alt="Artifacts panel with four files to review" width="376">

- Panel sections, newest file first in each:
  - To review: files you have not reviewed, and files written again since your review, which carry a "Changed" chip.
  - Feedback sent: files whose feedback went to the agent and that have not changed since.
  - Reviewed: files you marked reviewed. This section starts folded.
- The count beside the title is the number of files to review.
- Row: the file name and how long ago it was written; then the agent and the file's folder. "Ended" shows when the agent's session has ended.
- Scope button in the header: This space (the default) lists the files of the agents in the focused space; All spaces lists every agent's files.
- Refresh reads every transcript again. Without it, the panel looks for new files every 5 seconds and checks every listed file every 30 seconds, so a file changed outside the agent shows as changed within 30 seconds.
- Click a row: the file opens in a pane on the right of the current tab, or the tab's open file pane shows it.

## File pane

<img src="../../screenshots/artifacts-pane.png" alt="File pane with a rendered Markdown plan and the review bar" width="631">

- Header: the agent and the folder, the file's place in the panel's order (`3 of 9`) with ↑ and ↓ for the previous and next file, an open button (the app that the system sets for the file type, through `open` on macOS and `xdg-open` on Linux; a file that is not a document, such as a script, opens in the text editor on macOS and has no open button on Linux, so it never runs), and a button that copies the file's path. Then the file name, its review status, and when it was written and reviewed.
- Markdown renders, and its http and https links open in the browser. An SVG whose root has a valid `viewBox` draws as a picture with its source under it; any other SVG, or one that Herdr cannot copy to its cache, shows its source as code. HTML shows a note, an Open in browser button and its source, because Herdr cannot show web pages. Any other file shows as code.
- A file over 1 MiB, or one that is not text, shows a note, and the open button when the system has an opener for the file.
- The pane reads the file again when the panel sees its checksum change.

### Review bar

- Feedback box and Send to agent: pastes `Review of <path>:` and your text, on a new line, into the terminal of the agent that wrote the file, with `hc send`, and presses Enter. ⌘Return in the box sends too. The file then moves to Feedback sent. When the agent writes it again, it moves back to To review with a "Changed" chip.
- When the agent's terminal has a line that you typed and did not send, the feedback waits until you send or clear that line, for at most about a minute after your last key. Then it goes in on a line below your text, and the agent gets both.
- A send that fails, for example while the agent asks for a permission, shows why and keeps your text. Text you typed and did not send stays with its file while the pane is open.
- When the agent has ended, the box and the button are gone and a line says so.
- Mark reviewed records the file's checksum. Mark not reviewed takes the review back.
- Reviews are kept in Herdr's shared state. A review whose file the panel no longer lists goes after 90 days.

## Which files show

- Where the list comes from: each live Claude Code terminal on this computer. The mod finds the agent's account folder (`~/.claude` or the folder in `CLAUDE_CONFIG_DIR`), its session in `<account>/sessions/<pid>.json`, and its transcript in `<account>/projects/`. It lists every file that a Write call created or wrote over, by the agent or by one of its subagents. An edit to a part of a file never counts.
- Which files show: documents by default. Documents are Markdown (`.md`, `.markdown`, `.mdx`), text (`.txt`, `.text`, `.log`, `.rst`, `.adoc`, `.org`), HTML (`.html`, `.htm`), SVG, and CSV or TSV files. In Settings, All files adds every other file, such as the code that agents create. Claude Code's own files (memory, settings, transcripts) in an account folder never show, but its plans in `<account>/plans/` do. A file that no longer exists does not show.
- Only Claude Code agents on this computer are read. Agents on another machine, and other agents such as Codex, do not show.

## Settings

<img src="../../screenshots/artifacts-settings.png" alt="Artifacts settings: Files and how long to keep the files of ended agents" width="376">

Gear icon in the header. Every copy of the panel shares these settings.

- Files: Documents (the default) or All files.
- Keep the files of ended agents for: 1, 7 (the default) or 30 days. The files of a session that `/clear` ended stay the same way.

## Picture cache

The pictures the pane draws are copied to `argus-cache/artifacts/` in Herdr's app folder, because Herdr loads pictures from there. Copies not used for 30 days are deleted.

## Open it

In the `Argus` layout: the Artifacts button beside the tab bar.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-artifacts"` to `mods.disabled` in `argus.json`. It turns on the same way. Off, the panel and the pane draw nothing and no read runs.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-artifacts
node scripts/build-layout.mjs
```
