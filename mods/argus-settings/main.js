// The Settings window. The Mods tab turns Argus mods on and off; the `argus.json` tab
// shows `argus.json` in Herdr's code editor. Save and the switches check the
// text with the rules the mods use, and write only when the file on disk is
// still the text the window last read. The window follows the file on disk
// while the editor has no unsaved edits.

import { View, div } from "gpui-kit";
import { v_flex, Editor, EditorState } from "gpui-base";
import { appHome, home, readTextFile, writeTextFile, settings, setShared, theme, checking, watchFolder } from "herdr";
import { SWITCHABLE_MODS, checkArgusFile, modSwitches } from "./argus-file.js";
import { DISABLED_KEY, POLL_MS, waitAfter } from "./mod-switch.js";
import { tildePath } from "./paths.js";
import { frame, header, footer, button, note, scrollArea, segmented, settingRow, settingsGroup, toggle } from "./ui.js";
import { MODS_CONFLICT, TEMPLATE, isDirty, modRows, revertStep, saveFailure, statusText, switchText, takesDiskText } from "./settings-logic.js";

const FILE = "argus.json";
const TABS = [
  { value: "mods", label: "Mods" },
  { value: "file", label: FILE },
];
const CAPTION = "A mod that is off draws nothing and stops its work. The toolbar and this window always stay on.";

export default class ArgusSettings extends View {
  init(_props, cx) {
    this.path = `${appHome()}/${FILE}`;
    // The editor state, made once the file is read.
    this.state = null;
    // The file text at the last read or save; null when the file is missing.
    this.base = null;
    this.loaded = false;
    this.loadError = null;
    this.problems = [];
    this.error = null;
    this.asking = false;
    this.saving = false;
    // A read runs; Save, Revert and the switches wait for it.
    this.loading = false;
    this.saved = null;
    this.closed = false;
    this.tab = "mods";
    // The switchable mods that are installed; null until read, or when no folder could be read.
    this.installed = null;
    // The text a switch is writing now, so its switch shows the new state at once.
    this.writing = null;
    // The pending watch of Herdr's app folder.
    this.watch = null;
    this.load(cx);
    this.findInstalled(cx);
    this.follow(cx);
  }

  close() {
    this.closed = true;
    this.watch?.cancel();
    this.state?.release();
    this.state = null;
  }

  /** Reads the file into the editor: its text, or the template when it is missing. */
  load(cx) {
    this.loading = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      if (this.closed) return;
      try {
        const text = await readTextFile(this.path);
        if (this.closed) return;
        this.base = text;
        this.loadError = null;
        const value = text ?? TEMPLATE;
        if (this.state) this.state.set_value(value);
        else this.state = this.editor(value);
      } catch (error) {
        const message = `Could not read ${FILE} (${error instanceof Error ? error.message : String(error)})`;
        // With an editor on screen, the reason goes to the status line.
        if (this.state) this.error = message;
        else this.loadError = message;
      } finally {
        this.loading = false;
        this.loaded = true;
        if (!this.closed) cx.notify();
      }
    });
  }

  /**
   * Watches Herdr's app folder and takes the file's new text while the editor has no unsaved
   * edits, so the switches show the file as it is. The file is read each time a new watch starts.
   */
  follow(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const dir = appHome();
      while (!this.closed) {
        try {
          this.watch = watchFolder(dir);
        } catch {
          this.watch = null;
        }
        await this.takeDisk(cx);
        let wait = POLL_MS;
        try {
          if (this.watch) wait = waitAfter(await this.watch, dir, FILE);
        } catch {
          wait = POLL_MS;
        }
        this.watch = null;
        if (this.closed) return;
        await cx.sleep(wait);
      }
    });
  }

  /** Reads the file and shows its text when `takesDiskText` says so. */
  async takeDisk(cx) {
    if (!this.state) return;
    let onDisk;
    try {
      onDisk = await readTextFile(this.path);
    } catch {
      return;
    }
    if (this.closed || !this.state) return;
    if (!takesDiskText({ base: this.base, onDisk, dirty: this.dirty(), busy: this.saving || this.loading })) return;
    this.show(onDisk);
    cx.notify();
  }

  /** Makes `text` the file as last read, and puts it in the editor. */
  show(text) {
    this.base = text;
    this.saved = null;
    this.state.set_value(text ?? TEMPLATE);
  }

  /** Reads which switchable mods are installed: a mod folder with a `mod.json`. */
  findInstalled(cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const found = new Set();
      let read = 0;
      for (const name of SWITCHABLE_MODS) {
        try {
          if ((await readTextFile(`${appHome()}/mods/${name}/mod.json`)) !== null) found.add(name);
          read += 1;
        } catch {
          // A mod.json that cannot be read tells nothing.
        }
      }
      if (this.closed) return;
      this.installed = read > 0 ? found : null;
      cx.notify();
    });
  }

  /** A JSON editor with the theme's syntax colors. An edit clears the ask and the old problems. */
  editor(value) {
    const t = theme();
    const state = EditorState.new({
      language: "json",
      value,
      soft_wrap: true,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
    });
    state.on("change", (_e, cx) => {
      this.asking = false;
      this.problems = [];
      cx.notify();
    });
    return state;
  }

  dirty() {
    return this.state !== null && isDirty(this.state.value(), this.base);
  }

  /** Checks the editor text, then writes it. */
  save(cx) {
    if (!this.state || this.saving || this.loading) return;
    const text = this.state.value();
    this.asking = false;
    this.error = null;
    this.problems = checkArgusFile(text, home());
    if (this.problems.length > 0) {
      cx.notify();
      return;
    }
    this.write(text, this.base, cx);
  }

  /** Turns mod `name` on or off in the file. With unsaved edits in the editor, it asks for them first. */
  flip(name, on, cx) {
    if (!this.state || this.saving || this.loading) return;
    this.asking = false;
    this.error = null;
    const next = switchText({ base: this.base, dirty: this.dirty() }, name, on);
    if (next.error !== undefined) {
      this.error = next.error;
      cx.notify();
      return;
    }
    this.problems = checkArgusFile(next.text, home());
    if (this.problems.length > 0) {
      cx.notify();
      return;
    }
    this.writing = next.text;
    this.write(next.text, this.base, cx, true);
  }

  /** Writes `text` only when the file still holds `expected`, then tells the mods which ones are off. */
  write(text, expected, cx, fromSwitch = false) {
    this.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await writeTextFile(this.path, text, expected);
        this.base = text;
        this.saved = new Date();
        // A switch changes the file outside the editor, so the editor takes the new text.
        if (this.state && this.state.value() !== text) this.state.set_value(text);
        // The sidebar hooks read the list from shared state, so they follow at once.
        setShared(DISABLED_KEY, modSwitches(text).disabled);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        let onDisk = expected;
        try {
          onDisk = await readTextFile(this.path);
        } catch {
          // The file cannot be read now, so the write's own reason is the message.
        }
        if (fromSwitch && onDisk !== expected && this.state && !this.dirty()) {
          // The Mods tab has no Revert: it loads the file, so the switches show it.
          this.show(onDisk);
          this.error = MODS_CONFLICT;
        } else {
          this.error = saveFailure(expected, onDisk, message);
        }
      } finally {
        this.saving = false;
        this.writing = null;
        cx.notify();
      }
    });
  }

  /** Reloads the file. With unsaved changes, the first click asks and the second reloads. */
  revert(cx) {
    if (this.saving || this.loading) return;
    if (revertStep(this.dirty(), this.asking) === "ask") {
      this.asking = true;
      cx.notify();
      return;
    }
    this.asking = false;
    this.problems = [];
    this.error = null;
    this.saved = null;
    this.load(cx);
  }

  /** The status line, one row per line. */
  status(t) {
    const status = statusText({ base: this.base, dirty: this.dirty(), asking: this.asking, problems: this.problems, saved: this.saved, error: this.error });
    return v_flex()
      .flex_1()
      .min_w(0)
      .min_h(20)
      .text_size(12)
      .text_color(status.level === "error" ? t.blocked : t.dim)
      .children(status.text.split("\n").filter(Boolean).map((line) => div().whitespace_normal().child(line)));
  }

  /** Before the first read: the loading note, or the reason the read failed. */
  waiting(t) {
    return v_flex().flex_1().min_h(0).child(note(t, this.loadError ?? (this.loaded ? "" : `Loading ${FILE}…`)));
  }

  /** The Mods tab: one switch per installed Argus mod, in the look of Herdr's Settings. */
  renderMods(t) {
    if (!this.state) return this.waiting(t);
    const busy = this.saving || this.loading;
    const rows = modRows(this.writing ?? this.base, this.installed).map((mod) =>
      settingRow(
        t,
        mod.title,
        mod.about,
        toggle(t, `argus-settings-mod-${mod.name}`, mod.on, (_e, cx) => {
          if (!busy) this.flip(mod.name, !mod.on, cx);
        }),
      ),
    );
    return scrollArea("argus-settings-mods", [settingsGroup(t, "Mods", rows, CAPTION)], { padding: 22 });
  }

  /** The `argus.json` tab: the editor of `argus.json`. */
  renderFile(t) {
    if (!this.state) return this.waiting(t);
    const font = settings();
    return Editor.new(this.state).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0);
  }

  render() {
    const t = theme();
    const tabs = segmented(t, "argus-settings-tab", TABS, this.tab, (value, cx) => {
      this.tab = value;
      cx.notify();
    });
    const busy = this.saving || this.loading;
    const onFile = this.tab === "file";
    const path = div().min_w(0).truncate().text_size(12).text_color(t.dim).child(tildePath(this.path, home()));
    let bar = footer(t).child(this.status(t));
    // A switch saves at once, so the Mods tab has no Save or Revert.
    if (onFile) {
      bar = bar
        .child(button(t, "argus-settings-revert", "Revert", (_e, cx) => this.revert(cx), { enabled: !busy }))
        .child(button(t, "argus-settings-save", this.saving ? "Saving…" : "Save", (_e, cx) => this.save(cx), { primary: true, enabled: Boolean(this.state) && !busy }));
    }
    return frame(t, "argus-settings")
      .child(header(t, "Settings", onFile ? [path, tabs] : [tabs]))
      .child(onFile ? this.renderFile(t) : this.renderMods(t))
      .child(bar);
  }
}
