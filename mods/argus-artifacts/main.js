// The files that Claude Code agents write, for review in Herdr. One mod with views picked by
// `props().view`: the panel (with a settings page), the scope list (a popup) and a file (a pane
// beside the terminals). The panel lists the files that the live agents' transcripts say they
// wrote. The pane shows a file, marks it reviewed, and sends feedback to the agent that wrote it.

import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, closeOverlay, exec, focused, hc, home, notify, openOverlay, props, readTextFile, setShared, shared, spaces, terminals, theme, watchFolder, window } from "herdr";
import { readdir } from "fs/promises";
import { randomUUID } from "crypto";
import {
  BOARD_KEY,
  IMAGE_CACHE,
  KEEP_DAYS,
  LOCK_KEY,
  MOD,
  READ_MS,
  REVIEWS_KEY,
  REVIEW_KEEP_MS,
  SCOPE_KEY,
  SELECTED_KEY,
  SETTINGS_KEY,
  TITLE_KEY,
  artifactSections,
  claudeTerminals,
  codeBlock,
  feedbackMessage,
  fileKind,
  imageCacheFile,
  isDocumentPath,
  languageOf,
  normalizeBoard,
  normalizeReviews,
  normalizeScope,
  normalizeSelected,
  normalizeSettings,
  positionOf,
  pruneReviews,
  recordFeedback,
  sendTarget,
  withdrawFeedback,
} from "./artifacts.js";
import { boardChanged, createReader } from "./reader.js";
import { holdsLock, lockNeedsRenewal, lockOfBuild, releasedLock, takeLock } from "./sync.js";
import { duration } from "./duration.js";
import { fileName, fitSize, openCommand, readState, svgSize } from "./file-view.js";
import { isTimeout, withTimeout } from "./timeout.js";
import { openInBrowser, openModPane, setTitle, shareTitle, createInputs } from "./pane.js";
import { frame, header, subHeader, badge, iconButton, dropdownButton, errorLine, scrollArea, sectionTitle, note, segmented, menuRow, menuPopup, twoLineRow, foldTitle, paneHead, markdown, textBox, button, chip, hint } from "./ui.js";
import { probeIcons, iconResolver } from "./icons.js";
import { menuKey, menuHeight, startAt } from "./menu.js";
import { createModSwitch, offToast } from "./mod-switch.js";
import { zoom } from "./tab-width.js";

const TITLE = "Artifacts";
const DAY_MS = 24 * 60 * 60 * 1000;
const SCOPES_WIDTH = 220;
/** How long `hc send` may wait, for example while a person has an unfinished draft in the terminal. */
const SEND_MS = 15_000;
/** How long the system opener may take to hand the file to an app. */
const OPEN_MS = 10_000;
const COPY_MS = 10_000;
/** How long the copy button shows its check after a copy. */
const COPIED_MS = 1500;
/** How often the reader prunes old reviews. */
const PRUNE_MS = 60 * 60 * 1000;
/** The pane's scroll padding and frame border on both sides, taken off the width a picture may use. */
const SIDE_PADDING = 32;
const BORDER = 2;
const ICON = (name) => `mods/${MOD}/icons/${name}.svg`;

const SCOPES = [
  ["space", "This space"],
  ["all", "All spaces"],
];
const FILE_MODES = [
  { value: "documents", label: "Documents" },
  { value: "all", label: "All files" },
];

/** The chip of each review status: its label and its theme color. */
const STATUS = {
  new: ["New", "accent"],
  changed: ["Changed", "working"],
  feedback: ["Feedback sent", "muted"],
  reviewed: ["Reviewed", "done"],
};

/**
 * The board lives in `shared` (`argus-artifacts.board`), so every open copy draws one read.
 * The copy that holds the lock in `shared` runs the reads, whether it is the panel or a pane.
 * Turned off in `argus.json`, a copy draws nothing and starts no read, and a popup closes.
 */
/**
 * One id per load of this module. Herdr runs the module once per source version for all copies,
 * so the copies of one build share it, and the read lock of an earlier build is free.
 */
export const BUILD = Math.random().toString(36).slice(2, 10);

export default class Artifacts extends View {
  init(_props, cx) {
    this.owner = `${BUILD}/${randomUUID()}`;
    this.view = props()?.view ?? "board";
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, { off: (cx, off) => this.turned(off, cx) });
    // A popup opened while the mod is already off (for example with mod.open) closes at once.
    if (this.modSwitch.off && !checking() && props()?.overlay) {
      notify(offToast(TITLE));
      closeOverlay(props().overlay);
    }
    this.focused = null;
    this.input = createInputs(this);
    // The icons Herdr ships that this mod can load; its own copies show until the probe ends.
    this.found = new Set();
    // The scope list's highlighted row; null until a key moves it.
    this.at = null;
    this.handle = cx.focus_handle();
    this.reader = createReader({ exec, readTextFile, readdir, terminals, agents, home });
    this.reading = false;
    // True from a click on Refresh until that read ends, for the spinning icon.
    this.refreshing = false;
    // A Refresh that came in while a read ran; it runs when that read ends.
    this.refreshQueued = false;
    this.prunedAt = 0;
    // The Reviewed section of the panel starts folded.
    this.reviewedOpen = false;

    // The pane: the shown file {path, crc, textCrc, kind: "loading"|"note"|"text"|"image", text, image}.
    // `crc` is the checksum the pane reads for; `textCrc` is the checksum of the text on screen, null until a read ends.
    this.shown = null;
    this.loadSeq = 0;
    // The root's width in window px, as the last size event gave it.
    this.windowWidth = 0;
    // Path -> the feedback typed and not sent, so moving to another file keeps it.
    this.drafts = new Map();
    this.draftPath = null;
    // Path -> the message of its last failed send, and the paths whose send is running.
    this.sendErrors = new Map();
    this.sendingPaths = new Set();
    // {path, text}: a send that waits for the terminal's unfinished line.
    this.sendNote = null;
    this.copied = false;
    this.copyTimer = null;
    if (this.view === "artifact") {
      this.feedback = this.input("feedback", { placeholder: "Feedback for the agent", rows: 3 }, (cx) => this.send(cx), { multiline: true });
      this.feedback.set_auto_grow(3, 10);
      this.feedback.on("change", (_e, cx) => cx.notify());
    }

    if (checking()) return;
    if (this.view === "scopes") {
      this.handle.focus();
      return;
    }
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.found = await probeIcons(readTextFile, appHome());
      cx.notify();
    });
    if (this.view === "artifact") this.pruneImages(cx);
    this.tick(cx, false);
    cx.timer.every(READ_MS, (cx) => this.tick(cx, false));
    // The ages in the rows and the pane.
    cx.timer.every(60_000, (cx) => cx.notify());
  }

  close() {
    this.modSwitch.stop();
    this.copyTimer?.cancel?.();
    if (holdsLock(lockOfBuild(shared(LOCK_KEY), BUILD), this.owner, Date.now())) setShared(LOCK_KEY, releasedLock(this.owner));
  }

  /** The mod turned off or on in `argus.json`. Off: a popup closes and this copy gives up the read lock. */
  turned(off, cx) {
    if (off) {
      if (props()?.overlay) closeOverlay(props().overlay);
      if (holdsLock(lockOfBuild(shared(LOCK_KEY), BUILD), this.owner, Date.now())) setShared(LOCK_KEY, releasedLock(this.owner));
      return;
    }
    this.tick(cx, false);
  }

  /**
   * One read of the board, when this copy holds the lock or can take it. `force` (Refresh)
   * takes the lock from another copy and reads every transcript again.
   */
  tick(cx, force) {
    if (this.modSwitch.off || checking()) {
      if (force) this.refreshing = false;
      return;
    }
    if (this.reading) {
      if (force) this.refreshQueued = true;
      return;
    }
    this.reading = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        const now = Date.now();
        const lock = lockOfBuild(shared(LOCK_KEY), BUILD);
        if (!holdsLock(lock, this.owner, now)) {
          if (!force && lock && lock.owner !== this.owner && lock.until > now) return;
          setShared(LOCK_KEY, takeLock(this.owner, now));
        } else if (lockNeedsRenewal(lock, this.owner, now)) {
          setShared(LOCK_KEY, takeLock(this.owner, now));
        }
        if (force) this.reader.clear();
        const next = await this.reader.read(readBoard(), { now: Date.now(), keepMs: readSettings().keepDays * DAY_MS });
        // A read that ends after the mod turned off or another copy took the lock writes nothing.
        if (this.keepsLock()) {
          if (boardChanged(readBoard(), next)) setShared(BOARD_KEY, next);
          // Only a board that is in shared state may spare the next read its greps.
          this.reader.commit();
          this.prune(next);
        }
      } catch (error) {
        const text = `Could not read the agents: ${error?.message ?? String(error)}`;
        const board = readBoard();
        if (this.keepsLock() && !board.notes.includes(text)) setShared(BOARD_KEY, { ...board, notes: [text] });
      } finally {
        this.reading = false;
        if (this.refreshQueued) {
          this.refreshQueued = false;
          this.tick(cx, true);
        } else if (force && this.refreshing) {
          this.refreshing = false;
          cx.notify();
        }
      }
    });
  }

  /**
   * Whether the result of a read may be written: the mod is on and this copy still owns the lock,
   * even when its time ran out during a long read. An owned lock is renewed. A lock that another
   * copy took, or that this copy gave back, keeps the result out.
   */
  keepsLock() {
    if (this.modSwitch.off) return false;
    const lock = lockOfBuild(shared(LOCK_KEY), BUILD);
    if (!lock || lock.owner !== this.owner || !(lock.until > 0)) return false;
    const now = Date.now();
    if (!holdsLock(lock, this.owner, now) || lockNeedsRenewal(lock, this.owner, now)) setShared(LOCK_KEY, takeLock(this.owner, now));
    return true;
  }

  /** Drops old reviews of files the board no longer lists, at most once an hour. */
  prune(board) {
    const now = Date.now();
    if (now - this.prunedAt < PRUNE_MS) return;
    this.prunedAt = now;
    const kept = pruneReviews(readReviews(), now - REVIEW_KEEP_MS, new Set(Object.keys(board.files)));
    if (kept !== null) setShared(REVIEWS_KEY, kept);
  }

  refresh(cx) {
    this.refreshing = true;
    this.tick(cx, true);
    cx.notify();
  }

  render(cx) {
    if (this.modSwitch.off) return div();
    const t = theme();
    switch (this.view) {
      case "scopes":
        return this.renderScopes(t);
      case "artifact":
        return this.renderArtifact(t, cx);
      case "settings":
        return this.renderSettings(t);
      default:
        return this.renderBoard(t);
    }
  }

  renderBoard(t) {
    const board = readBoard();
    const scope = readScope();
    const sections = currentSections(board, scope);
    const selected = readSelected();
    const now = Date.now();
    const icon = iconResolver(MOD, this.found);

    const scopeButton = dropdownButton(t, "scope", scopeLabel(scope), icon("chevron-down"), () => openScopes()).max_w(150);
    const refresh = iconButton(t, "refresh", ICON("refresh-cw"), (_e, cx) => this.refresh(cx), { busy: this.refreshing, tooltip: "Refresh" });
    const settings = iconButton(
      t,
      "settings",
      icon("settings"),
      (_e, cx) => {
        this.view = "settings";
        cx.notify();
      },
      { tooltip: "Settings" },
    );
    const head = header(t, TITLE, [scopeButton, refresh, settings], { badge: badge(t, String(sections.toReview.length)) });

    const parts = board.notes.map((message, index) => errorLine(t, message).id(`note-${index}`));
    const row = (entry) => artifactRow(t, entry, entry.path === selected, now);
    const total = sections.toReview.length + sections.feedback.length + sections.reviewed.length;
    if (total === 0) {
      parts.push(note(t, emptyMessage(board, scope)));
    } else {
      if (sections.toReview.length > 0) parts.push(sectionTitle(t, `To review · ${sections.toReview.length}`), ...sections.toReview.map(row));
      if (sections.feedback.length > 0) parts.push(sectionTitle(t, `Feedback sent · ${sections.feedback.length}`), ...sections.feedback.map(row));
      if (sections.reviewed.length > 0) {
        parts.push(
          foldTitle(t, "fold-reviewed", {
            label: `Reviewed · ${sections.reviewed.length}`,
            chevron: icon(this.reviewedOpen ? "chevron-down" : "chevron-right"),
            onToggle: (cx) => {
              this.reviewedOpen = !this.reviewedOpen;
              cx.notify();
            },
          }).px(8),
        );
        if (this.reviewedOpen) parts.push(...sections.reviewed.map(row));
      }
    }
    return frame(t, "argus-artifacts").child(head).child(scrollArea("argus-artifacts-board", parts, { padding: 6 }));
  }

  renderScopes(t) {
    const scope = readScope();
    const icon = iconResolver(MOD, this.found);
    const active = this.at ?? startAt(SCOPES.map(([value]) => ({ current: value === scope })));
    const pick = (value) => {
      setShared(SCOPE_KEY, value);
      closeOverlay(props()?.overlay);
    };
    const parts = [
      sectionTitle(t, "Show the files of agents in"),
      ...SCOPES.map(([value, label], at) =>
        menuRow(t, `scope-${value}`, {
          label,
          active: at === active,
          current: value === scope,
          tick: icon("check"),
          onClick: () => pick(value),
        }),
      ),
    ];
    return menuPopup(t, {
      id: "argus-artifacts-scopes",
      listId: "argus-artifacts-scope-list",
      handle: this.handle,
      height: menuHeight(SCOPES.length, 1),
      parts,
      onKey: (e, cx) => {
        const next = menuKey(active, e.key, SCOPES.length);
        if (!next.handled) return;
        this.at = next.at;
        if (next.action === "pick") pick(SCOPES[next.at][0]);
        else if (next.action === "close") closeOverlay(props()?.overlay);
        cx.notify();
      },
    });
  }

  renderSettings(t) {
    const settings = readSettings();
    const icon = iconResolver(MOD, this.found);
    const back = (_e, cx) => {
      this.view = "board";
      cx.notify();
    };
    const keep = KEEP_DAYS.map((days) => ({ value: days, label: days === 1 ? "1 day" : `${days} days` }));
    const parts = [
      sectionTitle(t, "Files"),
      h_flex()
        .px(8)
        .py(4)
        .child(segmented(t, "files", FILE_MODES, settings.files, (files) => writeSettings({ files }))),
      hint(t, "Documents are Markdown, text, HTML, SVG and CSV files. All files adds the code that agents create or write over. Edits to a part of a file never count.").px(8),
      sectionTitle(t, "Keep the files of ended agents for"),
      h_flex()
        .px(8)
        .py(4)
        .child(segmented(t, "keep", keep, settings.keepDays, (keepDays) => writeSettings({ keepDays }))),
    ];
    return frame(t, "argus-artifacts-settings")
      .child(subHeader(t, back, "Settings", icon("chevron-left")))
      .child(scrollArea("argus-artifacts-settings-list", parts, { padding: 6 }));
  }

  /** Reads the file into the pane. A newer call wins over a read still running. */
  load(cx, path, crc) {
    const seq = ++this.loadSeq;
    const switched = this.shown?.path !== path;
    // A changed file keeps its old text on screen until the new one is read.
    this.shown = switched ? { path, crc, textCrc: null, kind: "loading", text: "", image: null } : { ...this.shown, crc };
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      if (switched) this.swapDraft(path);
      const next = await readFile(path, crc);
      if (seq !== this.loadSeq) return;
      this.shown = { path, crc, textCrc: crc, ...next };
      cx.notify();
    });
  }

  /** Keeps the feedback typed for the file the pane leaves, and puts back what was typed for `path`. */
  swapDraft(path) {
    if (this.draftPath !== null) {
      const text = this.feedback.value();
      if (text.trim() === "") this.drafts.delete(this.draftPath);
      else this.drafts.set(this.draftPath, text);
    }
    this.draftPath = path;
    this.feedback.set_value(this.drafts.get(path) ?? "");
    const listed = readBoard().files;
    for (const known of [...this.sendErrors.keys()]) if (!listed[known]) this.sendErrors.delete(known);
  }

  /** Deletes picture copies not used for 30 days, once per pane. A failure changes nothing. */
  pruneImages(cx) {
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await exec("find", [`${appHome()}/${IMAGE_CACHE}`, "-type", "f", "-mtime", "+30", "-delete"], { timeout: COPY_MS });
      } catch {
        // The folder may not exist yet.
      }
    });
  }

  renderArtifact(t, cx) {
    const path = readSelected();
    const board = readBoard();
    const scope = readScope();
    const sections = currentSections(board, scope);
    const listed = [...sections.toReview, ...sections.feedback, ...sections.reviewed];
    // A file outside the panel's scope or file kinds, for example after a scope change, still shows.
    const row = listed.find((entry) => entry.path === path) ?? findRow(board, path);
    if (!checking()) shareTitle(cx, TITLE_KEY, row?.name ?? (path ? fileName(path) : TITLE));
    const empty = (text) => frame(t, "argus-artifacts-artifact").rounded_none().border_0().child(note(t, text));
    if (path === null) return empty("Pick a file in the Artifacts panel.");
    if (!row) return empty("This file is no longer listed. It was deleted, or its agent ended too long ago.");
    if (!checking() && (this.shown?.path !== path || this.shown?.crc !== row.crc)) this.load(cx, path, row.crc);

    const icon = iconResolver(MOD, this.found);
    const position = positionOf(
      listed.map((entry) => entry.path),
      path,
    );
    const go = (target) => {
      const next = target === null ? null : listed.find((entry) => entry.path === target);
      if (next) selectArtifact(next);
    };
    const opener = fileOpener(path);
    const actions = [];
    if (opener !== null) actions.push(iconButton(t, "open", icon("square-pen"), (_e, cx) => this.openInApp(cx, path), { tooltip: "Open in default app" }));
    actions.push(iconButton(t, "copy-path", this.copied ? icon("check") : ICON("copy"), (_e, cx) => this.copyPath(cx, path), { tooltip: this.copied ? "Copied" : "Copy path" }));
    const head = paneHead(t, {
      glyph: ICON("file-check"),
      place: `${row.agent} · ${row.folder}`,
      title: row.name,
      position,
      noun: "file",
      idPrefix: "artifact",
      icon,
      onPrev: () => go(position?.prev ?? null),
      onNext: () => go(position?.next ?? null),
      actions,
    }).child(statusLine(t, row, Date.now()));

    return frame(t, "argus-artifacts-artifact")
      .rounded_none()
      .border_0()
      .on_size_change((size, cx) => this.resized(size, cx))
      .child(head)
      .child(scrollArea("argus-artifacts-file", [this.fileBody(t, path, opener)], { padding: 16 }))
      .child(this.reviewBar(t, board, row));
  }

  resized(size, cx) {
    if (size.width === this.windowWidth) return;
    this.windowWidth = size.width;
    cx.notify();
  }

  /** The width a picture may use, in script px: size events come in window px, the layout uses script px. */
  imageWidth() {
    return Math.max(0, Math.floor(this.windowWidth / zoom()) - SIDE_PADDING - BORDER);
  }

  /** The file as the pane shows it: Markdown rendered, a picture, a web page's source, or text as code. */
  fileBody(t, path, opener) {
    const shown = this.shown;
    const dim = (text) => div().text_color(t.dim).whitespace_normal().child(text);
    if (!shown || shown.path !== path || shown.kind === "loading") return dim("Loading…");
    const onLink = (url, cx) => openInBrowser(cx, url);
    const openButton = (label) => (opener === null ? null : button(t, "open-file", label, (_e, cx) => this.openInApp(cx, path)));
    if (shown.kind === "note") {
      const open = openButton("Open in default app");
      return v_flex().gap(10).items_start().child(dim(shown.text)).when(open !== null, (el) => el.child(open));
    }
    const kind = fileKind(path);
    if (kind === "markdown") return markdown(t, "artifact-doc", shown.text, onLink);
    if (kind === "html") {
      const open = openButton("Open in browser");
      return v_flex()
        .gap(10)
        .child(dim("Herdr cannot show web pages. Open this one in your browser, or read its source below."))
        .when(open !== null, (el) => el.child(h_flex().child(open)))
        .child(markdown(t, "artifact-source", codeBlock(shown.text, "html"), onLink));
    }
    if (kind === "svg" && shown.image) {
      const size = fitSize(shown.image.size, this.imageWidth());
      return v_flex().gap(10).child(image(shown.image.file).w(size.w).h(size.h)).child(markdown(t, "artifact-source", codeBlock(shown.text, "svg"), onLink));
    }
    return markdown(t, "artifact-source", codeBlock(shown.text, languageOf(path)), onLink);
  }

  /** The bar under the file: the feedback box, where it goes, and the review buttons. */
  reviewBar(t, board, row) {
    const live = new Set(claudeTerminals(terminals()).map((terminal) => terminal.address));
    const target = sendTarget(board, row.session, live);
    const text = this.feedback?.value() ?? "";
    const sending = this.sendingPaths.has(row.path);
    const hasText = this.shown?.path === row.path && this.shown.textCrc !== null && this.shown.kind !== "loading";
    const reviewed = row.status === "reviewed" || row.status === "feedback";
    const where = target
      ? `Sends to ${target.label}. ⌘Return sends.`
      : "The agent that wrote this file has ended, so feedback cannot be sent. You can still mark the file reviewed.";
    return v_flex()
      .flex_none()
      .px(12)
      .py(10)
      .gap(8)
      .border_t(1)
      .border_color(t.border)
      .bg(t.background)
      .when(target !== null, (el) => el.child(textBox(t, "feedback", this.feedback, this.focused === "feedback")))
      .child(hint(t, where))
      .when(this.sendNote?.path === row.path, (el) => el.child(hint(t, this.sendNote.text)))
      .when(this.sendErrors.has(row.path), (el) => el.child(errorLine(t, this.sendErrors.get(row.path)).px(0)))
      .child(
        h_flex()
          .flex_wrap()
          .gap(8)
          .items_center()
          .when(target !== null, (el) =>
            el.child(button(t, "send", sending ? "Sending…" : "Send to agent", (_e, cx) => this.send(cx), { primary: true, enabled: !sending && text.trim() !== "" })),
          )
          .child(button(t, "mark", reviewed ? "Mark not reviewed" : "Mark reviewed", (_e, cx) => this.toggleReviewed(cx, row), { primary: target === null && !reviewed, enabled: reviewed || hasText })),
      );
  }

  /** Marks the shown file reviewed at the checksum of the text on screen, or takes the review back. */
  toggleReviewed(cx, row) {
    this.sendErrors.delete(row.path);
    const reviews = readReviews();
    if (row.status === "reviewed" || row.status === "feedback") {
      const { [row.path]: _dropped, ...rest } = reviews;
      setShared(REVIEWS_KEY, rest);
    } else {
      const crc = this.shown?.path === row.path ? this.shown.textCrc : null;
      if (crc === null) return;
      setShared(REVIEWS_KEY, { ...reviews, [row.path]: { crc, at: Date.now(), kind: "reviewed" } });
    }
    cx.notify();
  }

  /** Sends the feedback to the agent that wrote the shown file, and records it as a review. */
  send(cx) {
    // The text box holds the draft of this path, which can lag the selection for a moment.
    const path = this.draftPath;
    const board = readBoard();
    const row = path === null ? null : findRow(board, path);
    const text = this.feedback?.value() ?? "";
    if (!row || this.sendingPaths.has(path) || text.trim() === "") return;
    const target = sendTarget(board, row.session, new Set(claudeTerminals(terminals()).map((terminal) => terminal.address)));
    if (!target) return;
    this.sendingPaths.add(path);
    this.sendErrors.delete(path);
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const call = hc(["send", target.terminal, feedbackMessage(path, text)]);
      let problem = null;
      let waiting = false;
      try {
        problem = sendProblem(await withTimeout(call, (ms) => cx.sleep(ms), SEND_MS));
      } catch (error) {
        // `hc send` waits while the terminal holds an unfinished line, and types the text after it.
        if (isTimeout(error)) waiting = true;
        else problem = error?.message ?? String(error);
      }
      this.sendingPaths.delete(path);
      if (problem !== null) {
        this.sendErrors.set(path, `Could not send the feedback: ${problem}`);
        cx.notify();
        return;
      }
      // The send counts as done while it waits, so the box is empty and a second click cannot send the text again.
      const at = Date.now();
      // The feedback is about the text on screen, which can be older than the board's checksum while a changed file loads.
      const crc = this.shown?.path === path && this.shown.textCrc !== null ? this.shown.textCrc : row.crc;
      setShared(REVIEWS_KEY, recordFeedback(readReviews(), path, crc, at));
      // Only the sent text leaves the box or the draft; anything typed after the click stays.
      if (this.draftPath === path) this.feedback.set_value(afterSent(this.feedback.value(), text));
      const draft = afterSent(this.drafts.get(path) ?? "", text);
      if (draft === "") this.drafts.delete(path);
      else this.drafts.set(path, draft);
      if (waiting) this.sendNote = { path, text: "The agent's terminal has an unfinished line. The feedback goes in when that line is sent or cleared, or about a minute after the last key, on a line below that text." };
      cx.notify();
      if (!waiting) return;

      let late = null;
      try {
        late = sendProblem(await call);
      } catch (error) {
        late = error?.message ?? String(error);
      }
      if (this.sendNote?.path === path) this.sendNote = null;
      if (late !== null) {
        // The text did not go: take back the record and give the text back to the box.
        const reviews = withdrawFeedback(readReviews(), path, at);
        if (reviews !== null) setShared(REVIEWS_KEY, reviews);
        // The failed text goes first, and anything typed since follows after a blank line.
        const joined = (rest) => (rest.trim() === "" ? text : `${text}\n\n${rest}`);
        if (this.draftPath === path) {
          this.feedback.set_value(joined(this.feedback.value()));
        } else {
          this.drafts.set(path, joined(this.drafts.get(path) ?? ""));
          // The pane shows another file, so the error under this file stays out of sight.
          notify({ title: `Could not send the feedback on ${fileName(path)}`, body: late, level: "error" });
        }
        this.sendErrors.set(path, `Could not send the feedback: ${late}`);
      }
      cx.notify();
    });
  }

  /** Opens the file in the app the system sets for its type. A failure shows an error toast. */
  openInApp(cx, path) {
    const open = fileOpener(path);
    if (open === null) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      let problem = null;
      try {
        const result = await exec(open.command, open.args, { timeout: OPEN_MS });
        const message = result.stderr.trim().split("\n")[0];
        if (result.code !== 0) problem = message || `${open.command} exited with code ${result.code}`;
      } catch (error) {
        problem = String(error?.message ?? error);
      }
      if (problem !== null) notify({ title: `Could not open ${fileName(path)}`, body: problem, level: "error" });
    });
  }

  /** Copies the file's path and shows the check for a moment. */
  copyPath(cx, path) {
    cx.write_to_clipboard(path);
    this.copied = true;
    cx.notify();
    this.copyTimer?.cancel?.();
    this.copyTimer = cx.timer.after(COPIED_MS, (cx) => {
      this.copied = false;
      cx.notify();
    });
  }
}

/**
 * Reads a file for the pane: its text, and for an SVG a copy in Herdr's app folder with its
 * size, because `image()` loads pictures from there.
 * @returns {Promise<{kind: "note"|"text", text: string, image: {file: string, size: {w: number, h: number}} | null}>}
 */
async function readFile(path, crc) {
  let text = null;
  let error = null;
  try {
    text = await readTextFile(path);
  } catch (caught) {
    error = caught;
  }
  const state = readState(text, error);
  if (state.kind === "note") return { kind: "note", text: state.text, image: null };
  if (fileKind(path) !== "svg") return { kind: "text", text: state.text, image: null };
  const size = svgSize(state.text);
  if (size === null) return { kind: "text", text: state.text, image: null };
  const file = imageCacheFile(path, crc);
  try {
    const made = await exec("mkdir", ["-p", `${appHome()}/${IMAGE_CACHE}`], { timeout: COPY_MS });
    const copied = made.code === 0 ? await exec("cp", [path, `${appHome()}/${file}`], { timeout: COPY_MS }) : made;
    if (copied.code !== 0) return { kind: "text", text: state.text, image: null };
  } catch {
    return { kind: "text", text: state.text, image: null };
  }
  return { kind: "text", text: state.text, image: { file, size } };
}

/** A panel row of two lines: the file name and its age, then its agent and folder. */
function artifactRow(t, entry, selected, now) {
  const marks = entry.status === "changed" ? [chip(t, `changed-${entry.path}`, "Changed", t.working)] : [];
  const tail = entry.live ? [] : [div().flex_none().child("Ended")];
  return twoLineRow(t, `artifact-${entry.path}`, {
    title: entry.name,
    age: duration(Math.max(0, now - entry.mtime)),
    detail: `${entry.agent} · ${entry.folder}`,
    selected,
    marks,
    tail,
    onClick: () => openArtifact(entry),
  });
}

/** The line under the pane's title: the review status, when the file was written, and when it was reviewed. */
function statusLine(t, row, now) {
  const [label, color] = STATUS[row.status];
  const parts = [`Written ${duration(Math.max(0, now - row.mtime))} ago`];
  if (row.review) {
    const age = duration(Math.max(0, now - row.review.at));
    if (row.status === "changed") parts.push(`changed since your review ${age} ago`);
    else if (row.status === "feedback") parts.push(`feedback sent ${age} ago`);
    else parts.push(`reviewed ${age} ago`);
  }
  if (!row.live) parts.push("its agent has ended");
  return h_flex()
    .gap(8)
    .items_center()
    .pb(10)
    .child(chip(t, "status", label, t[color] ?? t.muted))
    .child(div().min_w(0).text_size(12).text_color(t.dim).whitespace_normal().child(parts.join(" · ")));
}

/**
 * What is left of a feedback box after `sent` went to the agent: the text typed after it when
 * the box still starts with it, else the box as it is.
 */
function afterSent(current, sent) {
  if (current.trim() === sent.trim()) return "";
  return current.startsWith(sent) ? current.slice(sent.length).replace(/^\s+/, "") : current;
}

/** The error of an `hc send` reply, or null when it worked. */
function sendProblem(reply) {
  return reply.code === 0 ? null : (reply.stderr || reply.stdout).trim() || "hc send failed.";
}

/** The text of an empty panel. */
function emptyMessage(board, scope) {
  const live = Object.values(board.sessions).some((session) => session.live);
  if (!live && Object.keys(board.sessions).length === 0) return "No Claude Code agent is running. The files that agents write show here.";
  return scope === "space" ? "No files from the agents in this space yet." : "No files from agents yet.";
}

function scopeLabel(scope) {
  return SCOPES.find(([value]) => value === scope)?.[1] ?? SCOPES[0][1];
}

function openScopes() {
  openOverlay({ mod: MOD, props: { view: "scopes" }, kind: "popup", width: SCOPES_WIDTH, height: menuHeight(SCOPES.length, 1) });
}

/** The focused space, else the shown one. */
function currentSpace() {
  return focused()?.space ?? spaces().find((space) => space.active)?.id ?? null;
}

/** The panel's sections for the current scope and settings. */
function currentSections(board, scope) {
  return artifactSections(board, readReviews(), { mode: readSettings().files, scope, space: currentSpace(), home: home() });
}

/** The row of `path` among every file the board lists, whatever the scope and file kinds; null when it is not listed. */
function findRow(board, path) {
  const all = artifactSections(board, readReviews(), { mode: "all", scope: "all", space: null, home: home() });
  return [...all.toReview, ...all.feedback, ...all.reviewed].find((entry) => entry.path === path) ?? null;
}

/** Makes `entry` the selected file, which every file pane shows, and puts its name in the pane header. */
function selectArtifact(entry) {
  setShared(SELECTED_KEY, { path: entry.path });
  setTitle(TITLE_KEY, entry.name);
}

/** Selects a file and shows it in this mod's pane of the shown tab (`openModPane`). */
function openArtifact(entry) {
  selectArtifact(entry);
  openModPane(MOD, { view: "artifact" });
}

function readBoard() {
  return normalizeBoard(shared(BOARD_KEY));
}

function readReviews() {
  return normalizeReviews(shared(REVIEWS_KEY));
}

function readSettings() {
  return normalizeSettings(shared(SETTINGS_KEY));
}

function writeSettings(patch) {
  setShared(SETTINGS_KEY, { ...readSettings(), ...patch });
}

function readScope() {
  return normalizeScope(shared(SCOPE_KEY));
}

/** How to open a file outside Herdr. A file that is not a document opens as text, so a script never runs. */
function fileOpener(path) {
  return openCommand(window()?.platform, path, { asText: !isDocumentPath(path) });
}

function readSelected() {
  return normalizeSelected(shared(SELECTED_KEY));
}
