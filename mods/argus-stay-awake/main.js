// A coffee-cup button that keeps the display awake. A left click toggles it;
// a right click keeps it awake until no agent is working. While on, it runs
// a short `caffeinate` again every minute, so the Mac can sleep within two
// minutes after Herdr quits. Turned off in `argus.json`, it lets the display
// sleep and its block takes no width.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, agents, checking, notify, theme, props, layout, run, appHome, readTextFile, watchFolder, shared, setShared } from "herdr";
import { tabBarLook } from "./tab-bar.js";
import { anyWorking, iconFor, leftClick, rightClick, tick, caffeinateArgs, shouldRun, TICK_MS, EXEC_TIMEOUT_MS } from "./stay-awake.js";
import { blockResize, createModSwitch } from "./mod-switch.js";

const MOD = "argus-stay-awake";
/** The layout block this view sizes; `scripts/build-layout.mjs` places it. */
const BLOCK = "argus-stay-awake";
/** The block's padding to the right of its button. */
const BLOCK_PAD = 10;
const TOOLTIP = "Keep the display awake · Right-click: until agents finish";
const NEEDS_CAFFEINATE = "Keep awake needs caffeinate (macOS)";

export default class StayAwake extends View {
  init(_props, cx) {
    this.mode = "off";
    this.timer = null;
    this.runs = 0;
    this.warned = false;
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    // The list handler also runs on the first read, so a block left at 0 px gets its width back.
    this.modSwitch.follow(cx, { off: (cx, off) => this.turned(off, cx), list: () => this.fit(this.modSwitch.off) });
    if (this.modSwitch.off && !checking()) this.fit(true);
  }

  /** Stops the timer and the off-switch follower when the copy goes. */
  close() {
    this.stopTimer();
    this.modSwitch.stop();
  }

  /** Stops the timer. A `caffeinate` already running ends within 120 s. The follower keeps running. */
  stopTimer() {
    this.timer?.cancel();
    this.timer = null;
  }

  /** The mod turned off or on in `argus.json`: off ends keep-awake, and the block follows. */
  turned(off, cx) {
    if (off) this.apply("off", cx);
    this.fit(off);
  }

  /** Gives the block no width while the mod is off, else the width of its button. */
  fit(off) {
    const px = blockResize(layout(), BLOCK, off ? 0 : tabBarLook(props()).button.height + BLOCK_PAD);
    if (px !== null) run("layout.resize", { id: BLOCK, px });
  }

  render() {
    if (this.modSwitch.off) return div();
    const t = theme();
    const on = this.mode !== "off";
    const look = tabBarLook(props());

    return h_flex()
      .size_full()
      .min_w(0)
      .pr(10)
      .justify_end()
      .bg(t.chrome)
      // Beside Herdr's sheet-tabs, the button sits on its bottom button line and no line runs under the row.
      .when(look.row !== null, (el) => el.items_end().pb((look.row - look.button.height) / 2))
      .when(look.line, (el) => el.items_center().border_b(1).border_color(t.border))
      .child(
        div()
          .id("stay-awake")
          .relative()
          .size(look.button.height)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(look.button.radius)
          .bg(on ? t.selected : t.chrome)
          .text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(TOOLTIP)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.apply(leftClick(this.mode), cx))
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            const result = rightClick(this.mode, anyWorking(agents()));
            if (result.toast) notify({ title: result.toast, level: "info" });
            this.apply(result.mode, cx);
          })
          .child(svg(iconFor(this.mode)).size(14))
          .when(this.mode === "agents", (el) =>
            el.child(div().absolute().top(4).right(4).size(5).rounded_full().bg(t.accent)),
          ),
      );
  }

  /** Sets the mode, starts or stops the timer, and keeps the display awake at once when on. */
  apply(mode, cx) {
    this.mode = mode;
    if (mode === "off") {
      this.stopTimer();
      this.warned = false;
    } else if (!this.timer) {
      this.timer = cx.timer.every(TICK_MS, (cx) => this.onTick(cx));
      this.keepAwake(cx);
    }
    cx.notify();
  }

  onTick(cx) {
    const result = tick(this.mode, anyWorking(agents()));
    if (result.toast) notify({ title: result.toast, level: "info" });
    if (result.mode !== this.mode) this.apply(result.mode, cx);
    if (result.keepAwake) this.keepAwake(cx);
  }

  /**
   * Starts one `caffeinate`. When it cannot start, one toast says so for each
   * time the mode turns on, and the next tick tries again.
   */
  keepAwake(cx) {
    if (checking() || !shouldRun(true, this.runs)) return;
    this.runs += 1;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await exec("caffeinate", caffeinateArgs(), { timeout: EXEC_TIMEOUT_MS });
      } catch {
        if (!this.warned) notify({ title: NEEDS_CAFFEINATE, level: "warning" });
        this.warned = true;
      } finally {
        this.runs -= 1;
      }
    });
  }
}
