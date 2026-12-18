// The agents board in Herdr: a card for each agent that waits on you, failed
// or finished, one line for each working agent, and folded lists of the idle,
// older and snoozed ones, with snooze and reopen. One mod with two views,
// picked by `props().view`: the board (the layout's panel) and the snooze
// menu (a popup).

import { View, div } from "gpui-kit";
import { agents, terminals, spaces, theme, shared, setShared, props, openOverlay, closeOverlay, checking, readTextFile, appHome, hc, exec, panes, notify, watchFolder, run } from "herdr";
import { randomUUID } from "crypto";
import {
  SNOOZES,
  advance,
  boardItems,
  boardSummary,
  buildSections,
  closeCommand,
  duration,
  normalizeHolds,
  normalizeTrack,
  pruneHolds,
  reopenHold,
  snoozeHold,
  snoozeUntil,
  untilLabel,
  wakeLabel,
} from "./model.js";
import { normalizeHistory, recordHistory, stripSpans, waitedMs } from "./history.js";
import {
  dueReads,
  dueDiffs,
  screenEntry,
  normalizeScreens,
  normalizeDiffs,
  diffEntry,
  sameDiff,
  newestChange,
  screenChanged,
  mergeScreens,
  mergeDiffs,
  readsNeeded,
  shownParsed,
  placeOf,
  diffFolders,
  prFor,
  jobFor,
  answerPlan,
  sentNotice,
} from "./details.js";
import { createGate } from "./gate.js";
import { BUILD, shouldFetch, takeLock, holdsLock, lockNeedsRenewal, lockOfBuild, ownerId, releasedLock } from "./sync.js";
import { frame, header, badge, row, scrollArea, sectionTitle, note, menuRow, menuPopup, foldTitle } from "./ui.js";
import { probeIcons, iconResolver } from "./icons.js";
import { menuKey, menuHeight } from "./menu.js";
import { argusAccountsInit, argusProgram } from "./agent-accounts-view.js";
import { createModSwitch, offToast } from "./mod-switch.js";
import { card, colorOf, focusRow, line, nameParts, programIcon, rowAction, trackHover } from "./cards.js";

const MOD = "argus-agents";
const TITLE = "Overview";
const TRACK_KEY = "argus-agents.track";
const HOLDS_KEY = "argus-agents.holds";
const HISTORY_KEY = "argus-agents.history";
const SCREENS_KEY = "argus-agents.screens";
const DIFFS_KEY = "argus-agents.diffs";
const LOCK_KEY = "argus-agents.readLock";
// How long the read lock lasts. A copy that ends without close() blocks the reads of the other copies for at most this time.
const READ_LOCK_MS = 20_000;
// The board of the pull requests mod, for the PR chip of a card.
const PR_BOARD_KEY = "argus-pull-requests.board";
// The jobs of the Jobs mod, read only. Without that mod, the key is missing and no chip shows.
const JOBS_KEY = "argus-jobs.jobs";
// How long one git diff may run.
const DIFF_TIMEOUT = 10_000;
// How many screen lines a read takes.
const READ_LINES = "60";
// How long the options of a card stay off after an answer, so a second click does not answer the next prompt.
const ANSWER_HOLD_MS = 5_000;
// How often the tracker looks at the agents, and how often the times redraw.
const TICK = 1_000;
const CLOCK = 30_000;
// Wide enough for the longest label and its wake time on one row.
const SNOOZE_WIDTH = 250;
const SNOOZE_HEIGHT = menuHeight(SNOOZES.length);

// The sections that show cards, in this order.
const SECTIONS = [
  { key: "waiting", title: "Needs you" },
  { key: "failed", title: "Failed" },
  { key: "finished", title: "Finished" },
];

// Folded at first, in this order. A row's dot uses the color of its own kind.
const FOLDS = [
  { key: "idle", title: "Idle" },
  { key: "older", title: "Older" },
  { key: "snoozed", title: "Snoozed" },
];

export default class AgentsBoard extends View {
  init(_props, cx) {
    this.view = props()?.view ?? "board";
    this.found = new Set();
    // The row under the pointer, which shows its snooze or reopen button.
    this.hovered = null;
    // The folds that are open, by key.
    this.open = new Set();
    // The snooze menu's highlighted row; null until a key moves it.
    this.at = null;
    this.handle = cx.focus_handle();
    // The name of this copy in the read lock, and the gate for one read at a time.
    // The two maps hold the last read time of each screen (by address) and diff (by folder).
    // `closed` is true after close() runs, and then this copy starts no read.
    this.closed = false;
    this.owner = ownerId(randomUUID());
    this.gate = createGate();
    this.readAt = {};
    this.diffAt = {};
    // The addresses with an answer or a stop that runs now.
    this.answering = new Set();
    this.stopping = new Set();
    // Turned off in argus.json, the copy draws nothing, reads nothing and gives the read lock back.
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, {
      off: (cx, off) => {
        if (off) this.releaseLock();
        if (off && props()?.overlay) closeOverlay(props().overlay);
        if (off || this.view === "snooze" || checking()) return;
        tick();
        this.startReads(cx);
      },
    });
    // A popup opened while the mod is already off (for example with mod.open) closes at once.
    if (this.modSwitch.off && !checking() && props()?.overlay) {
      notify(offToast(TITLE));
      closeOverlay(props().overlay);
    }

    if (checking()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.found = await probeIcons(readTextFile, appHome());
      cx.notify();
    });
    if (this.view === "snooze") {
      this.handle.focus();
      return;
    }
    argusAccountsInit(this, cx);
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      if (this.modSwitch.off) return;
      tick();
      this.startReads(cx);
    });
    cx.timer.every(TICK, (cx) => {
      if (this.closed || this.modSwitch.off) return;
      tick();
      this.startReads(cx);
    });
    cx.timer.every(CLOCK, (cx) => cx.notify());
  }

  /** Gives the read lock back when this copy goes, so another copy can read at once. */
  async close() {
    this.closed = true;
    this.modSwitch.stop();
    this.releaseLock();
  }

  /** Gives the read lock back when this copy holds it. */
  releaseLock() {
    if (!holdsLock(lockOfBuild(shared(LOCK_KEY), BUILD), this.owner, Date.now())) return;
    setShared(LOCK_KEY, releasedLock(this.owner));
  }

  /** Starts a read in a task. */
  startReads(cx) {
    if (this.closed || this.modSwitch.off) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      await this.reads(cx);
    });
  }

  /**
   * Keeps the read lock for this copy. Returns false when another copy holds
   * it, or when this copy is closed. The lock stays with this copy between
   * runs. This copy writes it again only when less than half of its time is left.
   */
  keepLock() {
    if (this.closed || this.modSwitch.off) return false;
    const now = Date.now();
    const lock = lockOfBuild(shared(LOCK_KEY), BUILD);
    if (!holdsLock(lock, this.owner, now)) {
      if (!shouldFetch({ now, lock, intervalMs: 0, owner: this.owner, force: true })) return false;
      setShared(LOCK_KEY, takeLock(this.owner, now, READ_LOCK_MS));
      return holdsLock(lockOfBuild(shared(LOCK_KEY), BUILD), this.owner, Date.now());
    }
    if (lockNeedsRenewal(lock, this.owner, now, READ_LOCK_MS)) setShared(LOCK_KEY, takeLock(this.owner, now, READ_LOCK_MS));
    return true;
  }

  /**
   * Reads the screens and git diffs that are due and writes them to `shared`.
   * Only the copy that holds the read lock reads; the other copies draw what
   * it wrote.
   */
  async reads(cx) {
    if (checking() || !this.gate.start()) return;
    try {
      const now = Date.now();
      const { sections, folders, live, used } = boardScope(now);
      const screens = normalizeScreens(shared(SCREENS_KEY));
      const diffs = normalizeDiffs(shared(DIFFS_KEY));
      const reads = dueReads(sections, screens, this.readAt, now);
      const folderList = dueDiffs(folders, diffs, this.diffAt, now);
      for (const address of Object.keys(this.readAt)) if (!live.has(address)) delete this.readAt[address];
      for (const folder of Object.keys(this.diffAt)) if (!used.has(folder)) delete this.diffAt[folder];
      // With nothing due, the loop still runs once to drop dead entries.
      if (!readsNeeded(reads, folderList, screens, diffs, live, used)) return;
      if (!this.keepLock()) return;

      const since = newestChange(sections);

      // A copy that loses the lock stops reading and still writes what it read: the merge keeps newer entries.
      let held = true;
      const screenUpdates = {};
      for (const due of reads) {
        held = this.keepLock();
        if (!held) break;
        let reply = null;
        try {
          reply = await hc(["read", "--json", "--lines", READ_LINES, due.address]);
        } catch {
          reply = null;
        }
        const readAt = Date.now();
        this.readAt[due.address] = readAt;
        const entry = screenEntry(reply, due.kind, due.claude, readAt);
        if (entry === null) continue;
        if (screenChanged(screens[due.address], entry, since.get(due.address) ?? 0)) screenUpdates[due.address] = entry;
      }

      const diffUpdates = {};
      for (const folder of folderList) {
        held = held && this.keepLock();
        if (!held) break;
        let reply = null;
        try {
          reply = await exec("git", ["diff", "HEAD", "--numstat", "--no-renames"], { cwd: folder, timeout: DIFF_TIMEOUT });
        } catch {
          reply = null;
        }
        const readAt = Date.now();
        this.diffAt[folder] = readAt;
        const entry = diffEntry(reply, readAt);
        const stored = diffs[folder];
        if (!stored || !sameDiff(stored, entry)) diffUpdates[folder] = entry;
      }

      // Another copy can write and agents can come or go while the reads run, so merge into the current values for the current board.
      if (this.closed || this.modSwitch.off) return;
      const current = boardScope(Date.now());
      const nextScreens = mergeScreens(normalizeScreens(shared(SCREENS_KEY)), screenUpdates, current.live);
      if (nextScreens.write) setShared(SCREENS_KEY, nextScreens.screens);

      const nextDiffs = mergeDiffs(normalizeDiffs(shared(DIFFS_KEY)), diffUpdates, current.used);
      if (nextDiffs.write) setShared(DIFFS_KEY, nextDiffs.diffs);
    } finally {
      const again = this.gate.finish();
      if (again) this.startReads(cx);
    }
  }

  /**
   * Answers option `index` of the prompt that the card of `r` shows. It reads
   * the screen again first and presses the option's number key only when the
   * screen still shows the same prompt. Else it posts a warning.
   */
  answerAgent(r, shown, index, cx) {
    const address = r.read;
    if (this.closed || checking() || this.answering.has(address)) return;
    this.answering.add(address);
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        let reply = null;
        try {
          reply = await hc(["read", "--json", "--lines", READ_LINES, address]);
        } catch {
          reply = null;
        }
        const plan = answerPlan(shown, reply, index);
        if (plan.key === null) {
          notify(plan.notice);
          return;
        }
        let sent = null;
        try {
          sent = await hc(["keys", address, plan.key]);
        } catch {
          sent = null;
        }
        const failed = sentNotice(sent);
        if (failed !== null) {
          notify(failed);
          return;
        }
        await cx.sleep(ANSWER_HOLD_MS);
      } finally {
        this.answering.delete(address);
        cx.notify();
      }
    });
  }

  /** Presses the stop key of the working agent `r`. "Stopping…" shows until hc reports what happened. */
  stopAgent(r, cx) {
    const address = r.address;
    if (this.closed || checking() || this.stopping.has(address)) return;
    this.stopping.add(address);
    this.hovered = null;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        const reply = await hc(["interrupt", address]);
        if (reply.code !== 0) notify({ title: "Could not stop the agent", body: "Open the agent and stop it there.", level: "error" });
      } catch {
        notify({ title: "Could not stop the agent", body: "Open the agent and stop it there.", level: "error" });
      } finally {
        this.stopping.delete(address);
        cx.notify();
      }
    });
  }

  /** Opens the snooze menu for the agent at `address`. */
  snoozeAgent(address) {
    openSnooze(address);
  }

  /** Closes the agent of row `r`: its pane, or its terminal when it has no pane. */
  closeAgent(r, cx) {
    if (this.closed || checking()) return;
    const { command, args } = closeCommand(r);
    run(command, args);
    this.hovered = null;
    cx.notify();
  }

  /** Removes the snooze of the agent at `address`. */
  reopenAgent(address, cx) {
    reopen(address);
    this.hovered = null;
    cx.notify();
  }

  /** The path to load for icon `name`: Herdr's file when it has one, else this mod's copy. */
  icon(name) {
    return iconResolver(MOD, this.found)(name);
  }

  render() {
    if (this.modSwitch.off) return div();
    const t = theme();
    return this.view === "snooze" ? this.renderSnooze(t) : this.renderBoard(t);
  }

  renderBoard(t) {
    const now = Date.now();
    const list = agents();
    const items = boardItems(list, terminals(), spaces());
    // The tracker as the next tick will write it, so the board never lags a change.
    const track = advance(readTrack(), items, now).track;
    const sections = buildSections(items, track, readHolds(), now);
    const count = sections.waiting.length + sections.failed.length + sections.finished.length;

    // Shared state and live lists only: the read loop writes the screens and diffs.
    const history = normalizeHistory(shared(HISTORY_KEY));
    const screens = normalizeScreens(shared(SCREENS_KEY));
    const diffs = normalizeDiffs(shared(DIFFS_KEY));
    const prBoard = shared(PR_BOARD_KEY);
    const jobs = shared(JOBS_KEY);
    const place = placeOf(list, spaces(), panes());

    const summary = boardSummary(sections.working.length, waitedMs(history, now));
    const actions = summary === "" ? [] : [div().flex_none().text_size(11).text_color(t.dim).child(summary)];
    const head = header(t, "Overview", actions, { badge: badge(t, String(count)) });

    const parts = [];
    for (const section of SECTIONS) {
      const rows = sections[section.key];
      if (rows.length === 0) continue;
      const color = colorOf(t, section.key);
      parts.push(sectionTitle(t, `${section.title} · ${rows.length}`).text_color(color));
      for (const r of rows) {
        const { branch, folder, local } = place(r);
        const diff = local && folder !== null ? (diffs[folder] ?? null) : null;
        parts.push(
          card(t, this, r, {
            parsed: shownParsed(r, screens),
            // A raised card shows the history of its urgent sub-agent, as its pill and question do.
            spans: stripSpans(history[r.read] ?? [], now),
            branch,
            job: jobFor(jobs, r.address),
            diff,
            pr: prFor(prBoard, branch, folder),
            now,
            color,
          }),
        );
      }
    }
    if (count === 0) parts.push(note(t, list.length === 0 ? "No agent reports a status yet." : "Nothing needs you now."));
    if (sections.working.length > 0) {
      parts.push(sectionTitle(t, `Working · ${sections.working.length}`).text_color(colorOf(t, "working")));
      for (const r of sections.working) {
        parts.push(line(t, this, r, { parsed: shownParsed(r, screens), spans: stripSpans(history[r.address] ?? [], now), now, job: jobFor(jobs, r.address) }));
      }
    }
    for (const fold of FOLDS) {
      const rows = sections[fold.key];
      if (rows.length === 0) continue;
      parts.push(this.foldHead(t, fold, rows.length));
      if (!this.open.has(fold.key)) continue;
      for (const r of rows) parts.push(this.agentRow(t, r, now, colorOf(t, r.kind)));
    }

    return frame(t, MOD).child(head).child(scrollArea("argus-agents-board", parts, { padding: 6 }));
  }

  /** A fold's heading: a click folds or unfolds its rows. */
  foldHead(t, fold, total) {
    const open = this.open.has(fold.key);
    return foldTitle(t, fold.key, {
      label: `${fold.title} · ${total}`,
      chevron: this.icon(open ? "chevron-down" : "chevron-right"),
      onToggle: (cx) => {
        if (open) this.open.delete(fold.key);
        else this.open.add(fold.key);
        cx.notify();
      },
    });
  }

  /**
   * One agent in a fold: its program icon, space and detail, then the time in
   * its state (or the snooze's end) and a dot in the color of its kind. On
   * hover the time gives way to the snooze button (Reopen on a snoozed row) and
   * the close button.
   */
  agentRow(t, r, now, color) {
    const snoozed = r.until !== undefined;
    const id = `${snoozed ? "snoozed" : r.kind}-${r.address}`;
    const hovered = this.hovered === id;
    const pic = programIcon(argusProgram(this, r), 16, t.foreground);
    const when = snoozed ? untilLabel(r.until, now) : duration(now - r.since);
    const action = rowAction(t, this, r);
    return row(t, id, { selected: r.focused })
      .cursor_pointer()
      .on_hover(trackHover(this, id))
      .on_click(() => focusRow(r))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(nameParts(t, r, { muted: snoozed }))
      .when(hovered && action !== null, (el) => el.child(action))
      .when(!hovered || action === null, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(when)))
      .child(div().size(7).mx(3).flex_none().rounded(4).bg(color));
  }

  /** The snooze menu: one row per choice, with its wake time. */
  renderSnooze(t) {
    const p = props() ?? {};
    const now = Date.now();
    const active = this.at ?? 0;
    const rows = SNOOZES.map((choice, index) =>
      menuRow(t, `snooze-${choice.id}`, {
        label: choice.label,
        count: wakeLabel(snoozeUntil(choice.id, now), now),
        active: index === active,
        tick: this.icon("check"),
        onClick: () => pickSnooze(p, choice.id),
      }),
    );
    return menuPopup(t, {
      id: "argus-agents-snooze",
      listId: "argus-agents-snooze-list",
      handle: this.handle,
      height: SNOOZE_HEIGHT,
      parts: rows,
      onKey: (e, cx) => {
        const next = menuKey(active, e.key, SNOOZES.length);
        if (!next.handled) return;
        this.at = next.at;
        if (next.action === "pick") pickSnooze(p, SNOOZES[next.at].id);
        else if (next.action === "close") closeOverlay(p.overlay);
        cx.notify();
      },
    });
  }
}

/**
 * The board as the read loop sees it at `now`: its sections, the folders of its
 * cards, the addresses on it (`live`) and the folders in use (`used`).
 */
function boardScope(now) {
  const list = agents();
  const items = boardItems(list, terminals(), spaces());
  const track = advance(readTrack(), items, now).track;
  const sections = buildSections(items, track, readHolds(), now);
  const folders = diffFolders(sections, placeOf(list, spaces(), panes()));
  return {
    sections,
    folders,
    live: new Set(items.map((item) => item.address)),
    used: new Set(folders.map((item) => item.folder)),
  };
}

function readTrack() {
  return normalizeTrack(shared(TRACK_KEY));
}

function readHolds() {
  return normalizeHolds(shared(HOLDS_KEY));
}

/**
 * Writes the tracker and the holds when they change. Every open copy runs it;
 * a copy that runs after another reads the written values and writes nothing.
 * Returns the tracker as written.
 */
function tick() {
  const now = Date.now();
  const items = boardItems(agents(), terminals(), spaces());
  const next = advance(readTrack(), items, now);
  if (next.changed) setShared(TRACK_KEY, next.track);
  const history = recordHistory(normalizeHistory(shared(HISTORY_KEY)), next.track, new Set(items.map((item) => item.address)), now);
  if (history.changed) setShared(HISTORY_KEY, history.history);
  const pruned = pruneHolds(readHolds(), next.track, now);
  if (pruned.changed) setShared(HOLDS_KEY, pruned.holds);
  return next.track;
}

function openSnooze(address) {
  openOverlay({ mod: MOD, props: { view: "snooze", address }, kind: "popup", width: SNOOZE_WIDTH, height: SNOOZE_HEIGHT });
}

/** Saves a snooze for the agent in the popup's props, then closes the popup. */
function pickSnooze(p, id) {
  // The tracker is brought up to date first, so the hold gets the agent's current change count.
  const track = tick();
  const next = snoozeHold(readHolds(), track, p.address, id, Date.now());
  if (next !== null) setShared(HOLDS_KEY, next);
  if (p.overlay) closeOverlay(p.overlay);
}

function reopen(address) {
  const next = reopenHold(readHolds(), address);
  if (next !== null) setShared(HOLDS_KEY, next);
}
