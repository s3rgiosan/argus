// Buttons beside Herdr's tab bar that open this repo's panel mods in the
// argus layout's panel column, drawn like Herdr's Files and Changes
// buttons. The layout passes the buttons and the column in props(). The
// buttons follow the order and show as icons, labels or both as set in
// `argus.json` in Herdr's app folder. A mod turned off in `mods.disabled` has
// no button, and its panel closes.

import { View, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, props, layout, run, appHome, readTextFile, watchFolder, notify, checking, shared, setShared } from "herdr";
import { modSwitches, toolbarSettings } from "./argus-file.js";
import { isOpen, clickCommands, waitAfter, badFileToast, measuredResize, hideDisabled, shownButtons, POLL_MS } from "./toolbar-logic.js";
import { blockResize, createModSwitch } from "./mod-switch.js";
import { sortButtons } from "./order.js";
import { tabBarLook } from "./tab-bar.js";

const FILE = "argus.json";
const UNREADABLE = { title: "argus.json could not be read; using the default settings", body: "The file is too large or is not a file.", level: "warning" };
const TOOLBAR_ID = "argus-toolbar";

export default class Toolbar extends View {
  init(_props, cx) {
    this.order = null;
    this.display = "both";
    this.text = undefined;
    this.warned = undefined;
    this.failed = false;
    // The turned-off mods: their buttons hide, and their open panel closes.
    this.modSwitch = createModSwitch(TOOLBAR_ID, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    if (checking()) return;
    this.modSwitch.follow(cx, { list: (_cx, disabled) => this.hideOff(disabled) });
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      await this.follow(cx);
    });
  }

  close() {
    this.modSwitch.stop();
  }

  /** Hides the panel column when it shows a turned-off mod, and empties the block when no button is left. */
  hideOff(disabled) {
    const { panel, stack, buttons } = props() ?? {};
    for (const [name, args] of hideDisabled(layout(), { panel, stack }, disabled)) run(name, args);
    if (shownButtons(buttons, disabled).length > 0) return;
    const px = blockResize(layout(), TOOLBAR_ID, 0);
    if (px !== null) run("layout.resize", { id: TOOLBAR_ID, px });
  }

  /**
   * Reads `argus.json` each time a new watch starts, so a save made between
   * two watches is never missed. A watch ends with its first batch, so each
   * batch needs a new watch. The read comes after the watch starts, and
   * `load` applies the text only when it differs from the last read.
   */
  async follow(cx) {
    await cx.sleep(0);
    const dir = appHome();
    for (;;) {
      let watch = null;
      try {
        watch = watchFolder(dir);
      } catch {
        watch = null;
      }
      await this.load(dir, cx);
      let wait = POLL_MS;
      try {
        if (!watch) throw new Error("no watch");
        const paths = await watch;
        wait = waitAfter(paths, dir, FILE);
      } catch {
        wait = POLL_MS;
      }
      await cx.sleep(wait);
    }
  }

  /** Applies the file's text when it differs from the last read; one toast per bad text. */
  async load(dir, cx) {
    let text;
    try {
      text = await readTextFile(`${dir}/${FILE}`);
    } catch {
      // The file is too large or is not a file: show the default order, warn once per streak.
      if (!this.failed) {
        this.failed = true;
        this.text = undefined;
        this.order = null;
        this.display = "both";
        notify(UNREADABLE);
        cx.notify();
      }
      return;
    }
    this.failed = false;
    if (text === this.text) return;
    this.text = text;
    const { order, display } = toolbarSettings(text);
    const error = toolbarSettings(text).error ?? modSwitches(text).error;
    this.order = order;
    this.display = display;
    if (error === null) {
      this.warned = undefined;
    } else if (text !== this.warned) {
      this.warned = text;
      notify(badFileToast(error));
    }
    cx.notify();
  }

  /** Resizes the toolbar block to the measured button row when its live width differs. */
  fit(width) {
    const px = measuredResize(layout(), TOOLBAR_ID, width);
    if (px !== null) run("layout.resize", { id: TOOLBAR_ID, px });
  }

  render() {
    const t = theme();
    const { panel, stack, buttons } = props() ?? {};
    const look = tabBarLook(props());
    const size = look.button;
    const ids = { panel, stack };
    const tree = layout();
    const display = this.display;
    const stop = (_e, cx) => cx.stop_propagation();

    const button = ({ id, label, icon }) => {
      const on = isOpen(tree, ids, id);
      const iconOnly = display === "icons" && Boolean(icon);
      const showIcon = Boolean(icon) && display !== "labels";
      return h_flex()
        .id(`panel-${id}`)
        .h(size.height)
        .px(size.padding)
        .gap(size.gap)
        .flex_none()
        .items_center()
        .rounded(size.radius)
        .text_size(size.text)
        .bg(on ? t.selected : t.chrome)
        .text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_click(() => {
          for (const [name, args] of clickCommands(layout(), ids, id)) run(name, args);
        })
        .when(iconOnly, (el) => el.tooltip(label))
        .when(showIcon, (el) => el.child(svg(icon).size(14)))
        .when(!iconOnly, (el) => el.child(label));
    };

    const row = h_flex()
      .id("toolbar-buttons")
      .flex_none()
      .gap(3)
      .items_center()
      .when(look.row !== null, (el) => el.h(look.row))
      .on_size_change((size) => this.fit(size.width))
      .children(sortButtons(shownButtons(buttons, this.modSwitch.disabled), this.order).map(button));
    return h_flex()
      .size_full()
      .min_w(0)
      .pr(10)
      .justify_end()
      .bg(t.chrome)
      // Beside Herdr's sheet-tabs, the buttons sit on its bottom button line and no line runs under the row.
      .when(look.row !== null, (el) => el.items_end())
      .when(look.line, (el) => el.items_center().border_b(1).border_color(t.border))
      .child(row);
  }
}
