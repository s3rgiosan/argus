// The file preview pane: the file the tab's last click chose, and read again
// when it changes. Markdown and HTML render; text and data files show in a
// read-only code view. Mermaid blocks in Markdown draw as pictures when `mmdc`
// is installed. Props: { tab }, the tab the pane opened in.

import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, shared, setShared, panes, run, readTextFile, writeTextFile, watchFolder, exec, home, theme, appHome, checking, notify, window } from "herdr";
import { frame, scrollArea, markdown, html, codeState, codeView, iconButton } from "./ui.js";
import { openInBrowser } from "./pane.js";
import { iconResolver, probeIcons } from "./icons.js";
import { createModSwitch, POLL_MS, SETTLE_MS } from "./mod-switch.js";
import { isObject } from "./values.js";
import { zoom } from "./tab-width.js";
import { createDiagrams } from "./diagrams.js";
import { MOD, FILES_KEY, diagramFile, fileName, fitSize, folderOf, isDarkColor, openCommand, previewKind, resolveDocLink, readState, splitDoc, touchesDoc, withFile } from "./preview.js";

/** How long the copy button shows its check after a copy. */
const COPIED_MS = 1500;
/** How long the system opener may take to hand the file to an app. */
const OPEN_MS = 10000;
/** How long the pane waits before it looks for `mmdc` again after finding none. */
const RETRY_MS = 60000;
/** The scroll area's padding and the frame's border on both sides, taken off the width a diagram may use. */
const SIDE_PADDING = 32;
const BORDER = 2;

export default class PreviewPane extends View {
  init(_props, cx) {
    this.tab = props()?.tab ?? null;
    // The path this pane shows; undefined until the first render picks one.
    this.path = undefined;
    // What the last read gave: readState's result, or null while loading.
    this.state = null;
    // How the shown file draws: previewKind's result, or null with no file.
    this.kind = null;
    // The code view's state: a text or data file, or an HTML file's source once shown.
    this.code = null;
    // True while an HTML file shows its source.
    this.source = false;
    // The path the pane was last named after, so a reload does not rename it again.
    this.named = null;
    this.watch = null;
    // Bumped on every new path, so a read or watch of an older path ends.
    this.seq = 0;
    this.diagrams = createDiagrams({ exec, readTextFile, writeTextFile, appHome, home });
    // The `mmdc` command; undefined until asked, null when none is installed.
    this.mmdc = undefined;
    // Drawn diagrams of the shown file by cache file name, for the theme in `dark`.
    this.drawn = new Map();
    this.dark = isDarkColor(theme().background);
    // The document text that `parts` was cut from.
    this.partsOf = null;
    this.parts = [];
    // The root's width in window px, as the last size event gave it.
    this.windowWidth = 0;
    // Bumped by every draw loop, so an older loop stops when a newer one starts.
    this.drawRun = 0;
    // The theme a redraw was started for, so a render starts it only once.
    this.redrawFor = null;
    this.copied = false;
    this.copyTimer = null;
    this.found = new Set();
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, { off: (cx, off) => this.turned(off, cx) });
    if (checking()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.found = await probeIcons(readTextFile, appHome());
      cx.notify();
    });
  }

  close() {
    this.copyTimer?.cancel?.();
    this.stop();
    this.dropCode();
    this.modSwitch.stop();
  }

  /** Frees the code view's state. */
  dropCode() {
    this.code?.release();
    this.code = null;
  }

  /** The path the shared state gives this pane's tab, or null. */
  wanted() {
    const files = shared(FILES_KEY);
    const path = isObject(files) && this.tab ? files[this.tab] : null;
    return typeof path === "string" ? path : null;
  }

  /** Ends the read and watch of the shown path. */
  stop() {
    this.seq += 1;
    this.watch?.cancel();
    this.watch = null;
  }

  turned(off, cx) {
    this.stop();
    this.dropCode();
    this.path = undefined;
    this.state = null;
    this.kind = null;
    cx.notify();
  }

  /** Shows `path`: reads it, names the pane, and reads it again when its folder reports a change. */
  show(path, cx) {
    this.stop();
    this.dropCode();
    this.path = path;
    this.state = null;
    this.kind = path === null ? null : previewKind(path);
    this.source = false;
    this.drawn.clear();
    if (path === null) return;
    const seq = this.seq;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      await this.follow(path, seq, cx);
    });
  }

  async load(path, seq, cx) {
    let text = null;
    let error = null;
    try {
      text = await readTextFile(path);
    } catch (e) {
      error = e;
    }
    if (seq !== this.seq) return;
    this.state = readState(text, error);
    if (this.named !== path) this.rename(path);
    if (this.state.kind === "doc") {
      if (this.kind?.view === "markdown") this.startDrawing(this.state.text, seq, cx);
      else if (this.code) this.code.set_value(this.state.text);
      else if (this.kind?.view === "code") this.code = codeState(theme(), this.kind.language, this.state.text);
    }
    cx.notify();
  }

  /**
   * Draws the Mermaid blocks of `text` not drawn yet, and those whose last drawing failed, one at a time. Asks for
   * `mmdc` first; without it nothing is drawn and the loop starts again after
   * a minute. Stops when the path changes or a newer loop starts, after a
   * reload or a theme switch.
   */
  startDrawing(text, seq, cx) {
    const sources = splitDoc(text).filter((part) => part.kind === "mermaid").map((part) => part.source);
    const run = ++this.drawRun;
    if (sources.length === 0) return;
    const stale = () => seq !== this.seq || run !== this.drawRun;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const command = await this.diagrams.find();
      if (stale()) return;
      this.mmdc = command;
      if (command === null) {
        cx.notify();
        cx.timer.after(RETRY_MS, (cx) => {
          if (stale() || this.state?.kind !== "doc") return;
          this.startDrawing(this.state.text, this.seq, cx);
        });
        return;
      }
      const dark = isDarkColor(theme().background);
      this.redrawFor = null;
      if (dark !== this.dark) {
        this.dark = dark;
        this.drawn.clear();
      }
      for (const source of sources) {
        const name = diagramFile(source, dark);
        const before = this.drawn.get(name);
        if (before?.kind === "ready") continue;
        const result = await this.diagrams.draw(source, dark);
        if (stale()) return;
        this.drawn.set(name, result);
        cx.notify();
      }
    });
  }

  /** Switches an HTML file between the rendered page and its source. */
  toggleSource(cx) {
    if (this.kind?.view !== "html" || this.state?.kind !== "doc") return;
    this.source = !this.source;
    if (this.source && !this.code) this.code = codeState(theme(), this.kind.language, this.state.text);
    cx.notify();
  }

  /** The copy button's tooltip, which names the file's text. */
  copyTooltip() {
    return this.copied ? "Copied" : `Copy ${this.kind?.label ?? "text"}`;
  }

  /** Copies the shown file's text and shows the check for a moment. */
  copy(cx) {
    if (this.state?.kind !== "doc") return;
    cx.write_to_clipboard(this.state.text);
    this.copied = true;
    cx.notify();
    this.copyTimer?.cancel?.();
    this.copyTimer = cx.timer.after(COPIED_MS, (cx) => {
      this.copied = false;
      cx.notify();
    });
  }

  /** The command that opens the shown file in the system's default app, or null when there is none. */
  opener() {
    if (this.state?.kind !== "doc" || typeof this.path !== "string") return null;
    return openCommand(window()?.platform, this.path);
  }

  /** Opens the shown file in the app the system sets for its type. A failure shows an error toast. */
  openInApp(cx) {
    const open = this.opener();
    if (open === null) return;
    const name = fileName(this.path);
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      let problem = null;
      try {
        const result = await exec(open.command, open.args, { timeout: OPEN_MS });
        const message = result.stderr.trim().split("\n")[0];
        if (result.code !== 0) problem = message || `${open.command} exited with code ${result.code}`;
      } catch (e) {
        problem = String(e?.message ?? e);
      }
      if (problem !== null) notify({ title: `Could not open ${name}`, body: problem, level: "error" });
    });
  }

  /** Names this pane after the file, so the pane header shows it. */
  rename(path) {
    const own = panes().find((pane) => pane.mod === MOD && pane.tab === this.tab);
    if (!own) return;
    this.named = path;
    const name = fileName(path);
    if (own.name !== name) run("pane.rename", { pane: own.pane, name });
  }

  /** Starts a watch of `dir`; null when Herdr refuses it. */
  arm(dir) {
    try {
      this.watch = watchFolder(dir);
    } catch {
      this.watch = null;
    }
    return this.watch;
  }

  /**
   * Reads the file, and again after each change. Each watch starts before the
   * read it guards, so a write between the read and the watch is not missed.
   * A batch that does not name the file starts a new watch with no read; an
   * empty batch or a failed watch reads again after the poll wait.
   */
  async follow(path, seq, cx) {
    const dir = folderOf(path);
    let wait = 0;
    while (seq === this.seq) {
      let watch = this.arm(dir);
      if (wait > 0) await cx.sleep(wait);
      if (seq !== this.seq) return;
      await this.load(path, seq, cx);
      for (;;) {
        let changed = [];
        try {
          if (watch) changed = await watch;
        } catch {
          // A failed watch counts as an empty batch.
        }
        if (seq !== this.seq) return;
        if (changed.length === 0) {
          wait = POLL_MS;
          break;
        }
        if (touchesDoc(changed, path)) {
          wait = SETTLE_MS;
          break;
        }
        watch = this.arm(dir);
      }
    }
  }

  /** A link in the document: web pages open in the browser, files the preview shows open in this pane. */
  openLink(url, cx) {
    const target = resolveDocLink(url, this.path ?? "/");
    if (!target || !this.tab) return;
    if (target.kind === "web") {
      openInBrowser(cx, target.url);
      return;
    }
    const liveTabs = new Set(panes().filter((pane) => pane.mod === MOD).map((pane) => pane.tab));
    liveTabs.add(this.tab);
    setShared(FILES_KEY, withFile(shared(FILES_KEY), this.tab, target.path, liveTabs));
    cx.notify();
  }

  render(cx) {
    if (this.modSwitch.off) return div();
    const wanted = this.wanted();
    if (wanted !== this.path && !checking()) this.show(wanted, cx);

    const t = theme();
    const dark = isDarkColor(t.background);
    if (dark !== this.dark && this.redrawFor !== dark && this.mmdc && this.state?.kind === "doc" && this.kind?.view === "markdown" && !checking()) {
      this.redrawFor = dark;
      this.startDrawing(this.state.text, this.seq, cx);
    }
    const note = (text) => div().text_color(t.dim).child(text);
    let body;
    if (this.path === null || this.path === undefined) body = note("No file");
    else if (this.state === null) body = note("Loading…");
    else if (this.state.kind === "note") body = note(this.state.text);
    else if (this.showsCode()) body = this.code ? codeView(this.code) : note("Loading…");
    else body = this.docBody(t);
    const actionBar = this.state?.kind === "doc" ? this.actionBar(t) : null;
    const inCodeView = this.state?.kind === "doc" && this.showsCode() && this.code !== null;
    return frame(t, "argus-preview")
      .on_size_change((size, cx) => this.resized(size, cx))
      .when(actionBar !== null, (el) => el.child(actionBar))
      .child(inCodeView ? body : scrollArea("argus-preview-scroll", [body], { padding: 16 }));
  }

  /** True when the shown file draws in the code view: a text or data file, or an HTML file's source. */
  showsCode() {
    return this.kind?.view === "code" || (this.kind?.view === "html" && this.source);
  }

  resized(size, cx) {
    if (size.width === this.windowWidth) return;
    this.windowWidth = size.width;
    cx.notify();
  }

  /** The width a diagram may use, in script px: size events come in window px, the layout uses script px. */
  diagramWidth() {
    return Math.max(0, Math.floor(this.windowWidth / zoom()) - SIDE_PADDING - BORDER);
  }

  /** The bar above the document: page or source for HTML, open in the default app where the platform has an opener, and copy. */
  actionBar(t) {
    const icon = iconResolver(MOD, this.found);
    const copyIcon = this.copied ? icon("check") : `mods/${MOD}/icons/copy.svg`;
    const copy = iconButton(t, "argus-preview-copy", copyIcon, (_e, cx) => this.copy(cx), { tooltip: this.copyTooltip() });
    const toggle =
      this.kind?.view === "html"
        ? iconButton(t, "argus-preview-source", `mods/${MOD}/icons/${this.source ? "eye" : "code"}.svg`, (_e, cx) => this.toggleSource(cx), {
            tooltip: this.source ? "Show page" : "Show source",
          })
        : null;
    const canOpen = this.opener() !== null;
    const open = canOpen ? iconButton(t, "argus-preview-open", `mods/${MOD}/icons/external-link.svg`, (_e, cx) => this.openInApp(cx), { tooltip: "Open in default app" }) : null;
    return h_flex()
      .flex_none()
      .h(34)
      .px(8)
      .gap(3)
      .justify_end()
      .items_center()
      .when(toggle !== null, (el) => el.child(toggle))
      .when(open !== null, (el) => el.child(open))
      .child(copy);
  }

  /** The document: an HTML page, one Markdown part, or Markdown parts and diagrams when `mmdc` is installed. */
  docBody(t) {
    const text = this.state.text;
    const onLink = (url, cx) => this.openLink(url, cx);
    if (this.kind?.view === "html") return html(t, "argus-preview-page", text, onLink);
    if (!this.mmdc) return markdown(t, "argus-preview-doc", text, onLink);
    if (this.partsOf !== text) {
      this.partsOf = text;
      this.parts = splitDoc(text);
    }
    if (!this.parts.some((part) => part.kind === "mermaid")) return markdown(t, "argus-preview-doc", text, onLink);
    const shown = this.parts.map((part, i) => {
      const id = `argus-preview-doc-${i}`;
      if (part.kind === "md") return markdown(t, id, part.text, onLink);
      const drawn = this.drawn.get(diagramFile(part.source, this.dark));
      if (drawn?.kind === "ready") {
        const size = fitSize(drawn.size, this.diagramWidth());
        return image(drawn.path).w(size.w).h(size.h);
      }
      const code = markdown(t, id, part.fence, onLink);
      if (drawn?.kind !== "failed") return code;
      return v_flex().gap(4).child(code).child(div().text_size(12).text_color(t.dim).child("Could not draw this diagram"));
    });
    return v_flex().gap(12).children(shown);
  }
}
