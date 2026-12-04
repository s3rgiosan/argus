// Space style: a popup that sets a space's color and emoji. The color goes to
// Herdr's shared "space.colors", which every Herdr sidebar reads. The emoji goes
// to the shared "argus-space-style.emojis", for a sidebar to draw as the space's
// icon; the space's name stays as it is. The emoji and "No color" show only with
// letter marks; with color marks the popup offers only the colors. Turned off in
// `argus.json`, the popup closes and says so.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, shared, setShared, theme, props, checking, layoutOptions, appHome, readTextFile, watchFolder, closeOverlay, notify } from "herdr";
import { field, button, fieldLabel, errorLine, mutedText } from "./ui.js";
import { createInputs } from "./pane.js";
import { CATEGORIES, SWATCHES, THEME_COLORS, markFill, markText, gridRows, findEmoji, normalHex, hexText, colorPlan, emojiPlan, emojiOf, leadingEmoji } from "./space-style.js";
import { EMOJI_KEY } from "./space-emoji.js";
import { CLEAR_FILL, CLEAR_KEY, clearPlan, isClear, lettersIn } from "./space-clear.js";
import { createModSwitch, offToast } from "./mod-switch.js";

const MOD = "argus-space-style";

const stopPress = (_e, cx) => cx.stop_propagation();
/** True when the sidebar shows letter marks, the mode with emoji and clear marks. */
const lettersOn = () => lettersIn(layoutOptions());

/** The red bar of the "No color" ring, tinted by `text_color`. */
const NO_COLOR_ICON = "mods/argus-space-style/icons/no-color.svg";
/** Colors per row: the 6 theme colors. */
const PER_SWATCH_ROW = 6;
/** Slots per row: the colors, then one for No color on the theme row, empty on the others. */
const SWATCH_SLOTS = PER_SWATCH_ROW + 1;

/** Emoji per grid row. */
const PER_ROW = 9;

/**
 * A round mark with no fill: a ring with a red bar across it, so it does not read as a color.
 * @param {Record<string, string>} t the theme
 * @param {number} size
 * @param {string} ring the ring's color
 * @param {number} [width] the ring's width, 2 or 1
 */
function noColor(t, size, ring, width = 2) {
  return h_flex()
    .size(size)
    .flex_none()
    .rounded_full()
    .when(width === 2, (el) => el.border_2())
    .when(width === 1, (el) => el.border_1())
    .border_color(ring)
    .items_center()
    .justify_center()
    .child(svg(NO_COLOR_ICON).size(size - 2 * width).text_color(t.ansi1));
}

export default class SpaceStyle extends View {
  init(_props, cx) {
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, { off: (_cx, off) => off && this.closeOff() });
    if (this.modSwitch.off && !checking()) this.closeOff();
    this.id = props()?.space ?? spaces().find((s) => s.active)?.id ?? null;
    this.focused = null;
    this.category = CATEGORIES[0].id;
    this.hexError = false;
    const input = createInputs(this);
    const cur = (shared("space.colors") ?? {})[this.id] ?? null;
    // The stored color the field was last filled from, and the text it was filled with.
    this.synced = cur;
    this.filled = hexText(cur);
    this.syncing = false;
    this.hex = input("hex", { placeholder: "#rrggbb", value: this.filled }, (cx) => this.submitHex(cx));
    this.hex.on("change", (_e, cx) => {
      this.hexError = false;
      cx.notify();
    });
    this.search = input("search", { placeholder: "Search emoji" }, () => {
      const first = findEmoji(this.search.value())[0];
      if (first) this.setEmoji(first.emoji);
    });
    this.search.on("change", (_e, cx) => cx.notify());
    if (!checking() && lettersOn()) {
      this.search.focus();
      // The popup can take the keyboard only after it shows.
      cx.timer.after(300, () => this.search.focus());
    }
  }

  close() {
    this.modSwitch.stop();
  }

  /** Closes the popup of a turned-off mod, with a toast that says so. */
  closeOff() {
    const overlay = props()?.overlay;
    if (!overlay) return;
    notify(offToast("Space style"));
    closeOverlay(overlay);
  }

  space() {
    return spaces().find((s) => s.id === this.id) ?? null;
  }

  /** Fills the hex field from a stored color. */
  fillHex(color) {
    this.synced = color ?? null;
    this.filled = hexText(color);
    this.hex.set_value(this.filled);
    this.hexError = false;
  }

  /** True when the person typed in the hex field since it was last filled. */
  hexEdited() {
    return this.hex.value() !== this.filled;
  }

  /** Saves the color and shows it in the hex field. A color ends a clear mark. */
  setColor(color) {
    if (!this.space()) return;
    this.fillHex(color);
    setShared("space.colors", colorPlan(shared("space.colors"), this.id, color));
    this.setClear(false);
  }

  /** Stores the space's mark as clear, or not. The stored color stays for color marks. */
  setClear(on) {
    if (!this.space() || isClear(shared(CLEAR_KEY), this.id) === on) return;
    setShared(CLEAR_KEY, clearPlan(shared(CLEAR_KEY), this.id, on));
  }

  /**
   * Follows a color set somewhere else (the sidebar's color menu, another copy): the
   * field is filled again unless the person typed in it. Runs once per change.
   */
  followColor(cx, cur) {
    if (cur === this.synced || this.syncing || checking()) return;
    this.syncing = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.syncing = false;
      const now = (shared("space.colors") ?? {})[this.id] ?? null;
      if (this.hexEdited()) this.synced = now;
      else this.fillHex(now);
      cx.notify();
    });
  }

  submitHex(cx) {
    const hex = normalHex(this.hex.value());
    if (hex) this.setColor(hex);
    else this.hexError = true;
    cx.notify();
  }

  setEmoji(emoji) {
    if (!this.space()) return;
    const plan = emojiPlan(shared(EMOJI_KEY), this.id, emoji);
    if (plan) setShared(EMOJI_KEY, plan);
  }

  colorPart(t, cur, letters, clear) {
    // The typed color shows only while the field has the keyboard; else the stored color shows.
    const typed = this.focused === "hex" ? normalHex(this.hex.value()) : null;
    // A clear mark hides the stored color, so no color swatch shows as picked.
    const stored = clear ? null : normalHex(cur);
    const picked = clear ? null : cur;
    // A theme color swatch shows the fill the sidebar gives that color, and carries its name.
    const swatch = (color, label) => div()
      .id(`swatch-${color}`)
      .size(22)
      .flex_none()
      .rounded_full()
      .bg(markFill(t, color, letters))
      .border_2()
      .border_color(stored === color || picked === color ? t.foreground : t.background)
      .when(Boolean(label), (el) => el.tooltip(label))
      .cursor_pointer()
      .hover((s) => s.opacity(0.8))
      .on_mouse_down("left", stopPress)
      .on_click(() => this.setColor(color));
    // "No color", with letter marks only: an empty ring with a red bar, ringed in the text color when picked.
    const none = noColor(t, 22, clear ? t.foreground : t.border)
      .id("swatch-none")
      .cursor_pointer()
      .hover((s) => s.opacity(0.8))
      .tooltip("No color")
      .on_mouse_down("left", stopPress)
      .on_click(() => this.setClear(true));
    // Each row has the same number of slots, spread with justify_between, so all columns line up.
    const row = (cells) => h_flex().justify_between().children([
      ...cells,
      ...Array.from({ length: SWATCH_SLOTS - cells.length }, () => div().size(22).flex_none()),
    ]);
    const themeCells = THEME_COLORS.map((c) => swatch(c.color, c.label));
    // The dot beside the hex field: the typed color, a clear mark, or the stored color.
    const dot = typed ? div().size(20).flex_none().rounded_full().border_1().border_color(t.border).bg(typed)
      : clear ? noColor(t, 20, t.border, 1)
      : div().size(20).flex_none().rounded_full().border_1().border_color(t.border).bg(markFill(t, cur, letters));
    return v_flex()
      .gap(8)
      .child(fieldLabel(t, "Color"))
      .child(row(letters ? [...themeCells, none] : themeCells))
      .child(row(SWATCHES.slice(0, PER_SWATCH_ROW).map((c) => swatch(c))))
      .child(row(SWATCHES.slice(PER_SWATCH_ROW).map((c) => swatch(c))))
      .child(h_flex()
        .gap(6)
        .items_center()
        .child(dot)
        .child(field(t, "hex", this.hex, this.focused === "hex"))
        .child(button(t, "hex-set", "Set", (_e, cx) => this.submitHex(cx)))
        .child(button(t, "auto", "Automatic", () => this.setColor(null))))
      .when(this.hexError, (el) => el.child(errorLine(t, "Type a color as #rrggbb.")));
  }

  emojiPart(t, current) {
    const query = this.search.value().trim();
    const items = query ? findEmoji(query) : CATEGORIES.find((c) => c.id === this.category).items;
    const tab = (c) => div()
      .id(`category-${c.id}`)
      .size(26)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_size(14)
      .cursor_pointer()
      .when(!query && c.id === this.category, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .tooltip(c.label)
      .on_mouse_down("left", stopPress)
      .on_click((_e, cx) => {
        this.category = c.id;
        if (query) this.search.set_value("");
        cx.notify();
      })
      .child(c.icon);
    const cell = ({ emoji, words }, i) => div()
      .id(`emoji-${i}`)
      .size(32)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_size(18)
      .cursor_pointer()
      .when(emoji === current, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .tooltip(words.split(" ")[0])
      .on_mouse_down("left", stopPress)
      .on_click(() => this.setEmoji(emoji))
      .child(emoji);
    return v_flex()
      .flex_1()
      .min_h(0)
      .gap(8)
      .child(h_flex()
        .justify_between()
        .items_center()
        .child(fieldLabel(t, "Emoji"))
        .child(button(t, "no-emoji", "No emoji", () => this.setEmoji(null), { small: true, enabled: Boolean(current) })))
      .child(h_flex().child(field(t, "search", this.search, this.focused === "search")))
      // The category tabs sit on a line, and the grid has its own heading, so the tabs do not read as emoji to pick.
      .child(h_flex().justify_between().pb(6).border_b_1().border_color(t.dim).children(CATEGORIES.map(tab)))
      .child(div().text_size(11).text_color(t.dim).child(query ? `Results for "${query}"` : CATEGORIES.find((c) => c.id === this.category).label))
      .child(items.length
        // A scrolling div holds the list. A Scrollbar element laid over the list
        // would take the clicks of the cells.
        ? v_flex()
          .id("emoji-grid")
          .flex_1()
          .min_h(0)
          .gap(2)
          .overflow_y_scrollbar()
          .children(gridRows(items, PER_ROW).map((r, i) => h_flex().flex_none().gap(2).children(r.map((item, j) => cell(item, i * PER_ROW + j)))))
        : div().py(8).text_size(12).child(mutedText(t, "No emoji found.")));
  }

  render(cx) {
    if (this.modSwitch.off) return div();
    const t = theme();
    const sp = this.space();
    const body = v_flex().size_full().p(12).gap(14).text_size(12).text_color(t.foreground);
    if (!sp) return body.child(mutedText(t, "This space was closed."));
    const cur = (shared("space.colors") ?? {})[this.id] ?? null;
    this.followColor(cx, cur);
    const emoji = emojiOf(shared(EMOJI_KEY), this.id);
    // A preview of the space's icon, as the sidebar draws it. Letter marks: the stored
    // emoji, else the name's whole leading emoji, else its first letter, on its color.
    // Color marks: the color only, as a dot the size of the sidebar's folded color mark.
    const mark = emoji ?? leadingEmoji(sp.name);
    const letters = lettersOn();
    const clear = letters && isClear(shared(CLEAR_KEY), this.id);
    const fill = clear ? CLEAR_FILL : markFill(t, cur, letters);
    const letterPreview = h_flex()
      .size(22)
      .flex_none()
      .rounded(6)
      .bg(fill)
      .items_center()
      .justify_center()
      .text_size(mark ? 14 : 11)
      .font_bold()
      .text_color(clear ? t.foreground : markText(fill))
      .child(mark ?? ([...sp.name][0]?.toUpperCase() ?? "?"));
    const preview = letters ? letterPreview
      : h_flex().size(22).flex_none().items_center().justify_center().child(div().size(12).rounded(4).bg(fill));
    return body
      .child(h_flex().gap(8).items_center().child(preview).child(div().min_w(0).text_color(t.muted).truncate().child(sp.name)))
      .child(this.colorPart(t, cur, letters, clear))
      .when(letters, (el) => el.child(this.emojiPart(t, emoji)));
  }
}
