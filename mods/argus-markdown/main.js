// The Markdown preview pane: the file the tab's last Cmd-click chose, rendered,
// and read again when it changes. Props: { tab }, the tab the pane opened in.

import { View, div } from "gpui-kit";
import { props, shared, setShared, panes, run, readTextFile, watchFolder, theme, appHome, checking } from "herdr";
import { frame, scrollArea, markdown } from "./ui.js";
import { openInBrowser } from "./pane.js";
import { createModSwitch, POLL_MS, SETTLE_MS } from "./mod-switch.js";
import { isObject } from "./values.js";
import { MOD, FILES_KEY, fileName, folderOf, resolveDocLink, readState, touchesDoc, withFile } from "./preview.js";

export default class MarkdownPane extends View {
  init(_props, cx) {
    this.tab = props()?.tab ?? null;
    // The path this pane shows; undefined until the first render picks one.
    this.path = undefined;
    // What the last read gave: readState's result, or null while loading.
    this.state = null;
    // The path the pane was last named after, so a reload does not rename it again.
    this.named = null;
    this.watch = null;
    // Bumped on every new path, so a read or watch of an older path ends.
    this.seq = 0;
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, { off: (cx, off) => this.turned(off, cx) });
  }

  close() {
    this.stop();
    this.modSwitch.stop();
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
    this.path = undefined;
    this.state = null;
    cx.notify();
  }

  /** Shows `path`: reads it, names the pane, and reads it again when its folder reports a change. */
  show(path, cx) {
    this.stop();
    this.path = path;
    this.state = null;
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
    cx.notify();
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

  /** A link in the document: web pages open in the browser, Markdown files show in this pane. */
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
    const note = (text) => div().text_color(t.dim).child(text);
    let body;
    if (this.path === null || this.path === undefined) body = note("No file");
    else if (this.state === null) body = note("Loading…");
    else if (this.state.kind === "note") body = note(this.state.text);
    else body = markdown(t, "argus-markdown-doc", this.state.text, (url, cx) => this.openLink(url, cx));
    return frame(t, "argus-markdown").child(scrollArea("argus-markdown-scroll", [body], { padding: 16 }));
  }
}
