# Issues

GitHub and GitLab issues in Herdr. Board in a panel on the right, one issue in a pane beside the terminals. The mod writes nothing to GitHub or GitLab. New worktree in the pane starts a git worktree for an issue in your local checkout.

## What each part does

| Part | What it does |
|---|---|
| Issues panel | The board: issues in groups, with a scope button and a filter. |
| Scope list | Picks whose issues show, from which repos, and how they group. |
| Issue pane | One issue with its description and comments, and New worktree. |
| Settings | The CLI commands, the refresh interval and the comment order. |

## Issues panel

<img src="../../screenshots/issues.png" alt="Issues panel grouped by repo" width="376">

- Groups: one per repo by default, with a count, A to Z. Newest update first inside a group.
  - Group by Assignee: one group per assignee. An issue with several assignees shows under each one, and issues with none show under "No assignee", the last group.
  - Group by Label: one group per label name (in any case). An issue with several labels shows under each one, and issues with none show under "No label", the last group.
- Row: number, title, age of the last update; then the author and the labels, and the assignees on the right (the first login and how many more).
- Filter field at the bottom: matches the title, the number (`#12` or `12`), the author, a label and an assignee. It empties when the scope or the focused space changes, and when the panel shows again. Above it, a line says when a read last gave data ("Read 5m ago"). A read where every call fails does not count. It turns red and asks for a refresh once the board is older than twice the refresh interval, so a board whose reads stopped or keep failing does not look current.
- Click a row: the issue opens in a pane on the right of the current tab, or the tab's open issue pane shows it.

### Scope list

Opens from the scope button in the header. It has three separate choices; Show and In rows have counts.

- Show: Assigned to me, Created by me, Mentions me or All open. All open lists every issue the board holds: the ones of the other choices and the open issues of the projects in your spaces.
- In: Follow space, All repos or one project (each project is indented under All repos).
- Group by: Repo, Assignee or Label.
- The list stays open after a pick, so you can set all three; Escape or a click outside closes it.
- With many projects, Show and In scroll and Group by stays at the bottom of the list.
- Assigned to me, Created by me and Mentions me search every repo you can see on GitHub, and on each GitLab host of your projects, not only the projects in your spaces. Issues from other repos show in All repos.
- Follow space uses the project that holds the focused space's folder. A new space shows "Reading this space…" until the board knows its folder.
- The default is Assigned to me in All repos. A project is a GitHub or GitLab repo found in an open space.
- Mentions me is GitHub only: GitLab has no search for mentions. When the scope holds a GitLab project, a line says so.

## Issue pane

<img src="../../screenshots/issues-pane.png" alt="Issue pane with labels, description, comments and New worktree" width="631">

- Header: repo and number, its place in the board's list (`3 of 9`) with ↑ and ↓ to show the previous or next issue (the filter does not apply here; an issue in several groups counts once, at its first place), and Open in browser. Then the title, the state (Open, or Closed with GitHub's reason: completed, not planned or duplicate), "confidential" on a confidential GitLab issue, and who opened it and when it changed last.
- Assignees, labels and the milestone.
- Folding sections: Description and Comments. Both start open; your choice stays per issue while the pane is open.
- Comments: name, age and the text rendered as Markdown. Names are display names when the forge gives one, with the login as a tooltip. A link opens in the browser through Herdr; only http and https links open.
- A comment that GitHub hid (for example as spam) shows "Hidden by GitHub as spam." and no text. A GitLab internal note has an "internal" chip. GitLab system notes (label and state changes) are left out.
- When GitLab has more comments than one read returns, a line says so and points to Open in browser.
- The pane reads the issue again when its row on the board changes (update time, state, title, comment count, labels or assignees). When no board copy reads, it reads again once each refresh interval. A failed read again keeps the issue and shows the error under the header.
- Footer: New worktree. It starts a worktree for the issue in the local checkout of its repo and opens its space. The branch is the issue number and a slug of the title. A worktree that holds the branch already opens as it is; a local branch or a branch on the remote of that name is used; else the branch is cut from the fetched default branch. Only that last case reads the default branch; a name that git rejects or that starts with `-` counts as unknown. The worktree folder comes from Herdr's `worktrees.directory` setting, used without its surrounding spaces. One start runs at a time; the button shows "Starting…" meanwhile. A git error or a note shows above the button.
- Without a local checkout of the issue's repo in an open space, the footer says "No local checkout of this repo is open, so no worktree can start here." and the button is off.

## Refresh, notes and errors

- Live: the board reads when it opens, every 3 minutes by default, and within about 5 seconds after a space with a new project opens. One open copy reads at a time.
- Notes in the panel: `gh` or `glab` missing, a failed read with the CLI's message (for example signed out or rate limited), a pause after a GitHub rate limit, and lists cut at 100 issues. A cut list's note shows only in a scope that shows that list. The refresh icon reads again and looks for `gh` and `glab` again. A missing `gh` or `glab` is also looked up again after 60 seconds. After GitHub refuses a read for a rate limit, the Issues and Pull requests panels make no GitHub reads for 5 minutes, also when you press refresh, and for longer when it happens again. Until then the lists stay as they were, and one note says when the GitHub reads start again.
- A project whose issue list fails keeps its issues from the last good read for up to 15 minutes, and the failure note shows.
- A GitHub repo that has issues turned off has no issues on the board and gets no note.
- An empty list says "No issues could be read. See the messages above." only when a read for the scope failed and no read that fills the scope worked. Each GitHub search (Assigned to me, Created by me, Mentions me) is its own read, so a failed search shows this text for its own Show even when another search worked. A GitLab host gives Assigned and Created in one read. The project lists fill All open. A GitHub search that fails keeps its last GitHub issues, and a GitLab host whose user read fails keeps its last issues of that host, each for 15 minutes after its last good read, then shows none. Issues of a read that worked come from that read.
- A GitLab host other than `gitlab.com` needs a glab login. Without it, the note "<host>: no glab login for this host" shows, the repos of that host leave the board until a read finds a login. A check that fails for another reason, for example a network error, keeps the repos on the board, and their own reads show what fails. A host without a login, or a failed check, is checked again on the next read.
- A folder that is not a repo, or has no remote, is probed again on each scheduled read. A repo is probed again after 10 minutes.

## Reads

- GitHub: `gh search issues` with `--assignee=@me`, `--author=@me` and `--mentions=@me`, open issues in repos that are not archived, newest update first, 100 each. `gh issue list` for the open issues of each GitHub project, 100 each. `gh issue view` for the pane.
- GitLab: `glab api graphql` on each host of your GitLab projects. Your username, then the open issues assigned to you and opened by you (GitLab's `issues` query, which GitLab marks as an experiment), then the open issues of each GitLab project, 100 each. One more query for the pane.
- No tokens: `gh` and `glab` carry your sign-in.

## Settings

<img src="../../screenshots/issues-settings.png" alt="Issues settings" width="376">

Gear icon in the header:

- gh command: empty uses `gh` from PATH, else the usual install folders. A set command that fails also falls back to the bare name on PATH and the usual install folders.
- glab command: empty uses `glab` from PATH, else the usual install folders. A set command that fails falls back the same way.
- The gh and glab commands are shared with `argus-pull-requests`: a change in one mod shows in the other.
- Refresh every: 1, 3, 5, 10 or 15 minutes.
- Conversation: Oldest first (the default) or Newest first, for the comments in the pane.

The reads were checked with `gh` 2.105.0 and `glab` 1.131.0, signed in. You need `gh`, `glab` or both.

## Open it

In the `Argus` layout: the Issues button beside the tab bar.

## Turn it off

Turn the mod off in the Mods tab of Argus settings, or add `"argus-issues"` to `mods.disabled` in `argus.json`. It turns on the same way. The change takes effect at once, with no layout rebuild. Off, the Issues button and panel go away, issue panes draw nothing, and no `gh` or `glab` read starts. A read that runs ends first. Turned on, the board reads when it is due.

## Install

From the repo root:

```sh
sh scripts/install.sh argus-issues
node scripts/build-layout.mjs
```

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC, `icons/LICENSE-Lucide.txt`).
