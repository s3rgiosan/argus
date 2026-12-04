// Space style: a popup that sets a space's color and emoji. The color goes to
// Herdr's shared "space.colors", which every Herdr sidebar reads. The emoji goes
// to the shared "argus-space-style.emojis", for a sidebar to draw as the space's
// icon; the space's name stays as it is.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, shared, setShared, theme, props, checking, layoutOptions } from "herdr";
import { field, button, fieldLabel, errorLine, mutedText } from "./ui.js";
import { createInputs } from "./pane.js";
import { CATEGORIES, SWATCHES, THEME_COLORS, markFill, markText, gridRows, findEmoji, normalHex, hexText, colorPlan, emojiPlan, emojiOf, leadingEmoji } from "./space-style.js";
import { EMOJI_KEY } from "./space-emoji.js";

const stopPress = (_e, cx) => cx.stop_propagation();


/** Emoji per grid row. */
const PER_ROW = 9;

export default class SpaceStyle extends View {
  init(_props, cx) {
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
    if (!checking()) {
      this.search.focus();
      // The popup can take the keyboard only after it shows.
      cx.timer.after(300, () => this.search.focus());
    }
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

  /** Saves the color and shows it in the hex field. */
  setColor(color) {
    if (!this.space()) return;
    this.fillHex(color);
    setShared("space.colors", colorPlan(shared("space.colors"), this.id, color));
  }

  /**
   * Follows a color set somewhere else (Herdr's color menu, another copy): the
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

  colorPart(t, cur, letters) {
    // The typed color shows only while the field has the keyboard; else the stored color shows.
    const typed = this.focused === "hex" ? normalHex(this.hex.value()) : null;
    const stored = normalHex(cur);
    // A theme color swatch shows the fill the sidebar gives that color, and carries its name.
    const swatch = (color, label) => div()
      .id(`swatch-${color}`)
      .size(22)
      .flex_none()
      .rounded_full()
      .bg(markFill(t, color, letters))
      .border_2()
      .border_color(stored === color || cur === color ? t.foreground : t.background)
      .when(Boolean(label), (el) => el.tooltip(label))
      .cursor_pointer()
      .hover((s) => s.opacity(0.8))
      .on_mouse_down("left", stopPress)
      .on_click(() => this.setColor(color));
    const hexRow = (r) => h_flex().justify_between().children(r.map((c) => swatch(c)));
    const themeRow = h_flex().justify_between().children(THEME_COLORS.map((c) => swatch(c.color, c.label)));
    return v_flex()
      .gap(8)
      .child(fieldLabel(t, "Color"))
      .child(themeRow)
      .child(hexRow(SWATCHES.slice(0, 8)))
      .child(hexRow(SWATCHES.slice(8)))
      .child(h_flex()
        .gap(6)
        .items_center()
        .child(div().size(20).flex_none().rounded_full().border_1().border_color(t.border).bg(typed ?? markFill(t, cur, letters)))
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
        // Herdr's own popups scroll a clickable list this way (mods/new-menu). With a
        // Scrollbar element laid over the list, the cells took no clicks.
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
    const t = theme();
    const sp = this.space();
    const body = v_flex().size_full().p(12).gap(14).text_size(12).text_color(t.foreground);
    if (!sp) return body.child(mutedText(t, "This space was closed."));
    const cur = (shared("space.colors") ?? {})[this.id] ?? null;
    this.followColor(cx, cur);
    const emoji = emojiOf(shared(EMOJI_KEY), this.id);
    // A preview of the space's icon, as the sidebar draws it: the stored emoji, else the
    // name's whole leading emoji, else its first letter, on its color.
    const mark = emoji ?? leadingEmoji(sp.name);
    const letters = layoutOptions().space_marks === "letter";
    const fill = markFill(t, cur, letters);
    const preview = h_flex()
      .size(22)
      .flex_none()
      .rounded(6)
      .bg(fill)
      .items_center()
      .justify_center()
      .text_size(mark ? 14 : 11)
      .font_bold()
      .text_color(markText(fill))
      .child(mark ?? ([...sp.name][0]?.toUpperCase() ?? "?"));
    return body
      .child(h_flex().gap(8).items_center().child(preview).child(div().min_w(0).text_color(t.muted).truncate().child(sp.name)))
      .child(this.colorPart(t, cur, letters))
      .child(this.emojiPart(t, emoji));
  }
}
