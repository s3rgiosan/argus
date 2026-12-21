// Buttons beside Herdr's tab bar that open this repo's panel mods in the
// argus layout's panel column, drawn like Herdr's Files and Changes
// buttons. The layout passes the buttons and the column in props(). The
// buttons follow the order and show as icons, labels or both as set in
// `argus.json` in Herdr's app folder. A mod turned off in `mods.disabled` has
// no button, and its panel closes.

import { View, svg, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, props, layout, run, openOverlay, closeOverlay, appHome, readTextFile, watchFolder, notify, checking, shared, setShared, exec, focused, home, panes, spaces, terminals, window } from "herdr";
import { modSwitches, toolbarSettings } from "./argus-file.js";
import { isOpen, clickCommands, waitAfter, badFileToast, measuredResize, hideDisabled, shownButtons, estimateWidths, responsiveDisplay, sharedRoom, fitCount, toolbarBudget, POLL_MS } from "./toolbar-logic.js";
import { blockResize, createModSwitch } from "./mod-switch.js";
import { BROWSER_MOD } from "./browser-registry.js";
import { sortButtons } from "./order.js";
import { tabBarLook } from "./tab-bar.js";
import { createBrowserWatch } from "./browser-watch.js";
import { TAB_ROOM_KEY, zoom } from "./tab-width.js";
import { menuRow, menuPopup } from "./ui.js";
import { menuHeight, menuKey } from "./menu.js";

const FILE = "argus.json";
const UNREADABLE = { title: "argus.json could not be read; using the default settings", body: "The file is too large or is not a file.", level: "warning" };
const TOOLBAR_ID = "argus-toolbar";

export default class Toolbar extends View {
  init(_props, cx) {
    // Opened as the popup that lists the buttons that do not fit.
    if (props()?.hidden) {
      this.menu = { at: 0, focus: cx.focus_handle() };
      this.menu.focus.focus();
      return;
    }
    this.widths = {};
    this.order = null;
    this.display = "both";
    this.text = undefined;
    this.warned = undefined;
    this.failed = false;
    this.drawn = "both";
    // The turned-off mods: their buttons hide, and their open panel closes.
    this.modSwitch = createModSwitch(TOOLBAR_ID, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    // Opens the live browser pane of an agent, while `argus-browser` is on.
    this.browsers = createBrowserWatch({ appHome, checking, exec, focused, home, panes, readTextFile, run, setShared, shared, spaces, terminals, watchFolder, window });
    if (checking()) return;
    this.modSwitch.follow(cx, { list: (cx, disabled) => this.applySwitches(cx, disabled) });
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      await this.follow(cx);
    });
  }

  close() {
    this.modSwitch?.stop();
    this.browsers?.stop();
  }

  applySwitches(cx, disabled) {
    this.hideOff(disabled);
    const off = disabled.includes(BROWSER_MOD);
    this.browsers.set(cx, !off);
    if (off) this.browsers.closeViewers();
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
    const px = measuredResize(layout(), TOOLBAR_ID, width / zoom());
    if (px !== null) run("layout.resize", { id: TOOLBAR_ID, px });
  }

  /**
   * The display to draw. "both" follows the room the tab row has, like Herdr's Files and
   * Changes buttons; "icons" and "labels" from argus.json stay as set.
   */
  responsive(look, list) {
    if (this.display !== "both") return this.display;
    const widths = { both: this.fullWidth(list, "both", look), icons: this.fullWidth(list, "icons", look) };
    return responsiveDisplay({
      room: sharedRoom(props(), shared(TAB_ROOM_KEY)),
      widths,
      previous: this.drawn,
    });
  }

  /** The widths of the buttons in a mode, in order. */
  buttonWidths(list, mode, look) {
    return list.map((button) => {
      const measured = this.widths[`${mode}:${button.id}`];
      if (measured !== undefined) return measured;
      const one = estimateWidths([button], look.button);
      const icon = button.icon ? 14 + look.button.gap : 0;
      return (mode === "icons" ? one.icons : mode === "labels" ? one.both - icon : one.both) - 10;
    });
  }

  /** The block's width in a mode with every button showing. */
  fullWidth(list, mode, look) {
    const widths = this.buttonWidths(list, mode, look);
    return 10 + widths.reduce((sum, w) => sum + w, 0) + 3 * Math.max(0, widths.length - 1);
  }

  /** Lists the buttons that do not fit. */
  openHidden(hidden, ids) {
    openOverlay({
      mod: TOOLBAR_ID,
      kind: "popup",
      width: 220,
      height: menuHeight(hidden.length, 0, { max: 310 }),
      props: { hidden, panel: ids.panel, stack: ids.stack },
    });
  }

  renderMenu(t) {
    const { hidden, panel, stack, overlay } = props();
    const ids = { panel, stack };
    const close = () => closeOverlay(overlay);
    const pick = (button) => {
      close();
      for (const [name, args] of clickCommands(layout(), ids, button.id)) run(name, args);
    };
    const tree = layout();
    return menuPopup(t, {
      id: "hidden-buttons",
      listId: "hidden-buttons-list",
      handle: this.menu.focus,
      height: menuHeight(hidden.length, 0, { max: 310 }),
      onKey: (e, cx) => {
        const move = menuKey(this.menu.at, e.key, hidden.length);
        if (!move.handled) return;
        this.menu.at = move.at;
        cx.stop_propagation();
        if (move.action === "close") close();
        else if (move.action === "pick") pick(hidden[move.at]);
        else cx.notify();
      },
      parts: hidden.map((button, index) =>
        menuRow(t, `hidden-${button.id}`, {
          label: button.label,
          active: index === this.menu.at,
          trailing: isOpen(tree, ids, button.id) ? div().size(6).rounded(3).flex_none().bg(t.accent) : null,
          tick: "",
          onClick: () => pick(button),
        }),
      ),
    });
  }

  render(cx) {
    const t = theme();
    if (this.menu) return this.renderMenu(t);
    this.browsers.shown(cx);
    const { panel, stack, buttons } = props() ?? {};
    const look = tabBarLook(props());
    const size = look.button;
    const ids = { panel, stack };
    const tree = layout();
    const list = sortButtons(shownButtons(buttons, this.modSwitch.disabled), this.order);
    const display = this.responsive(look, list);
    this.drawn = display;
    // The buttons that fit beside the room kept for the tab row; the rest go in a popup.
    const budget = toolbarBudget(sharedRoom(props(), shared(TAB_ROOM_KEY)));
    const count = fitCount(budget, this.buttonWidths(list, display, look));
    const visible = list.slice(0, count);
    const hidden = list.slice(count);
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
        .on_size_change((box, cx) => {
          const w = Math.ceil(box.width / zoom());
          if (this.widths[`${display}:${id}`] === w) return;
          this.widths[`${display}:${id}`] = w;
          cx.notify();
        })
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
      .children(visible.map(button))
      .when(hidden.length > 0, (el) =>
        el.child(
          h_flex()
            .id("more-buttons")
            .h(22)
            .px(7)
            .flex_none()
            .items_center()
            .rounded(11)
            .text_size(11.5)
            .font_medium()
            .bg(t.raised)
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .accessibility_label(`${hidden.length} more buttons`)
            .tooltip(`${hidden.length} more`)
            .on_mouse_down("left", stop)
            .on_click(() => this.openHidden(hidden.map(({ id, label }) => ({ id, label })), ids))
            .child(`${hidden.length} ›`),
        ),
      );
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
