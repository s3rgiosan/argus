// The agents board in Herdr: a card for each agent that waits on you, failed
// or finished, one line for each working agent, and folded lists of the idle,
// older and snoozed ones, with snooze and reopen. One mod with two views,
// picked by `props().view`: the board (the layout's panel) and the snooze
// menu (a popup).

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, terminals, spaces, theme, shared, setShared, props, openOverlay, closeOverlay, checking, readTextFile, appHome, hc, exec, panes } from "herdr";
import { randomUUID } from "crypto";
import {
  SNOOZES,
  advance,
  boardItems,
  boardSummary,
  buildSections,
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
import { dueReads, dueDiffs, screenEntry, sameParsed, pruneScreens, normalizeScreens, diffEntry, shownParsed, prFor } from "./details.js";
import { createGate } from "./gate.js";
import { shouldFetch, takeLock, holdsLock, lockNeedsRenewal, releasedLock } from "./sync.js";
import { frame, header, badge, row, scrollArea, sectionTitle, note, menuRow, menuPopup, foldTitle } from "./ui.js";
import { probeIcons, iconResolver } from "./icons.js";
import { menuKey, menuHeight } from "./menu.js";
import { argusAccountsInit, argusProgram } from "./agent-accounts-view.js";
import { card, colorOf, focusRow, line, programIcon, rowAction } from "./cards.js";

const MOD = "argus-agents";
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
// How long one git diff may run.
const DIFF_TIMEOUT = 10_000;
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
    this.owner = randomUUID();
    this.gate = createGate();
    this.readAt = {};
    this.diffAt = {};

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
      tick();
      this.startReads(cx);
    });
    cx.timer.every(TICK, (cx) => {
      if (this.closed) return;
      tick();
      this.startReads(cx);
    });
    cx.timer.every(CLOCK, (cx) => cx.notify());
  }

  /** Gives the read lock back when this copy goes, so another copy can read at once. */
  async close() {
    this.closed = true;
    if (!holdsLock(shared(LOCK_KEY), this.owner, Date.now())) return;
    setShared(LOCK_KEY, releasedLock(this.owner));
  }

  /** Starts a read in a task. */
  startReads(cx) {
    if (this.closed) return;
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
    if (this.closed) return false;
    const now = Date.now();
    const lock = shared(LOCK_KEY);
    if (!holdsLock(lock, this.owner, now)) {
      if (!shouldFetch({ now, lock, intervalMs: 0, owner: this.owner, force: true })) return false;
      setShared(LOCK_KEY, takeLock(this.owner, now, READ_LOCK_MS));
      return holdsLock(shared(LOCK_KEY), this.owner, Date.now());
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
      const list = agents();
      const items = boardItems(list, terminals(), spaces());
      const track = advance(readTrack(), items, now).track;
      const sections = buildSections(items, track, readHolds(), now);
      const screens = normalizeScreens(shared(SCREENS_KEY));
      const diffs = readDiffs();
      const folders = diffFolders(sections, placeOf(list, spaces(), panes()));
      const reads = dueReads(sections, screens, this.readAt, now);
      const folderList = dueDiffs(folders, diffs, this.diffAt, now);
      if (reads.length === 0 && folderList.length === 0) return;
      if (!this.keepLock()) return;

      // The newest change of each shown address, to tell a stored read that is too old.
      const since = new Map();
      for (const key of ["waiting", "working", "failed", "finished"]) {
        for (const row of sections[key]) since.set(row.read, Math.max(since.get(row.read) ?? 0, row.since));
      }

      const screenUpdates = {};
      for (const due of reads) {
        if (!this.keepLock()) return;
        let reply = null;
        try {
          reply = await hc(["read", "--json", "--lines", "60", due.address]);
        } catch {
          reply = null;
        }
        const readAt = Date.now();
        this.readAt[due.address] = readAt;
        const entry = screenEntry(reply, due.kind, due.claude, readAt);
        if (entry === null) continue;
        const stored = screens[due.address];
        const stale = !stored || stored.at < (since.get(due.address) ?? 0) || stored.kind !== due.kind;
        if (stale || !sameParsed(stored.parsed, entry.parsed)) screenUpdates[due.address] = entry;
      }

      const diffUpdates = {};
      for (const folder of folderList) {
        if (!this.keepLock()) return;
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

      // Another copy can write while the reads run, so merge into the current values.
      if (this.closed) return;
      const live = new Set(items.map((item) => item.address));
      const merged = pruneScreens({ ...normalizeScreens(shared(SCREENS_KEY)), ...screenUpdates }, live);
      if (merged.changed || Object.keys(screenUpdates).length > 0) setShared(SCREENS_KEY, merged.screens);

      const used = new Set(folders.map((item) => item.folder));
      const currentDiffs = readDiffs();
      const nextDiffs = {};
      for (const [folder, entry] of Object.entries({ ...currentDiffs, ...diffUpdates })) {
        if (used.has(folder)) nextDiffs[folder] = entry;
      }
      const dropped = Object.keys(currentDiffs).some((folder) => !used.has(folder));
      if (dropped || Object.keys(diffUpdates).length > 0) setShared(DIFFS_KEY, nextDiffs);
    } finally {
      const again = this.gate.finish();
      if (again) this.startReads(cx);
    }
  }

  /** Opens the snooze menu for the agent at `address`. */
  snoozeAgent(address) {
    openSnooze(address);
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
    const diffs = readDiffs();
    const prBoard = shared(PR_BOARD_KEY);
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
        parts.push(line(t, this, r, { parsed: shownParsed(r, screens), spans: stripSpans(history[r.address] ?? [], now), now }));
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
   * hover the time gives way to the snooze button, or Reopen on a snoozed row.
   */
  agentRow(t, r, now, color) {
    const id = `${r.until !== undefined ? "snoozed" : r.kind}-${r.address}`;
    const snoozed = r.until !== undefined;
    const hovered = this.hovered === id;
    const pic = programIcon(argusProgram(this, r), 16, t.foreground);
    const when = snoozed ? untilLabel(r.until, now) : duration(now - r.since);
    const action = rowAction(t, this, r);
    const name = r.space || r.detail;
    const detail = r.space ? r.detail : "";
    return row(t, id, { selected: r.focused })
      .cursor_pointer()
      .on_hover((on, cx) => {
        if (on) this.hovered = id;
        else if (this.hovered === id) this.hovered = null;
        cx.notify();
      })
      .on_click(() => focusRow(r))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(5)
          .items_center()
          .child(div().min_w(0).max_w(detail ? 120 : 240).truncate().text_color(snoozed ? t.muted : t.foreground).child(name))
          .when(Boolean(detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${detail}`))),
      )
      .when(hovered && action !== null, (el) => el.child(div().id(`act-${id}`).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(action)))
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

/** The stored diffs that have a time. Shared state can hold anything. */
function readDiffs() {
  const value = shared(DIFFS_KEY);
  const out = {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  for (const [folder, entry] of Object.entries(value)) {
    if (typeof entry === "object" && entry !== null && Number.isFinite(entry.at)) out[folder] = entry;
  }
  return out;
}

/** Whether two diff entries show the same numbers, or both show none. */
function sameDiff(a, b) {
  if (a.none === true || b.none === true) return a.none === b.none;
  return a.added === b.added && a.deleted === b.deleted && a.files === b.files;
}

/**
 * A lookup of the pane of a board row: its branch, its folder, and whether
 * its space is on this machine. A row without a known pane gives null for
 * the branch and the folder.
 */
function placeOf(list, spaceList, paneList) {
  const machineOf = new Map(spaceList.map((space) => [space.id, space.machine]));
  const spaceOf = new Map(list.map((agent) => [agent.address, agent.space]));
  const paneOf = new Map(paneList.map((pane) => [pane.pane, pane]));
  return (row) => {
    const pane = paneOf.get(row.pane);
    const folder = typeof pane?.cwd === "string" && pane.cwd !== "" ? pane.cwd : null;
    const branch = typeof pane?.branch === "string" && pane.branch !== "" ? pane.branch : null;
    return { branch, folder, local: !machineOf.get(spaceOf.get(row.address)) };
  };
}

/**
 * The folders of the open cards with the newest change of each. This function skips a card whose
 * space lives on another machine: its folder is not on this one.
 */
function diffFolders(sections, place) {
  const newest = new Map();
  for (const key of ["waiting", "failed", "finished"]) {
    for (const row of sections[key]) {
      const { folder, local } = place(row);
      if (!local || folder === null) continue;
      newest.set(folder, Math.max(newest.get(folder) ?? 0, row.since));
    }
  }
  return [...newest].map(([folder, since]) => ({ folder, since }));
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
