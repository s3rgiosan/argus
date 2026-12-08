// The views of the Overview board: a card for an agent in Needs you, Failed
// or Finished, a one-line row for a working agent, and the state strip of the
// last 2 hours. `view` is the board's View: it gives the icons, the row under
// the pointer, and the snooze, reopen, close, answer and stop actions.

import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, settings } from "herdr";
import { button, chip, iconButton, row } from "./ui.js";
import { duration, holdTarget, stateLabel } from "./model.js";
import { argusProgram } from "./agent-accounts-view.js";

/** The most lines of the quote on a waiting card. */
const QUOTE_LINES = 4;
/** The most lines of the reply on a finished card. */
const REPLY_LINES = 2;
/** The most lines of the screen end on a failed card. */
const TAIL_LINES = 3;
/** The line height of the detail text and of the screen end, in px. */
const LINE = 16;
const TAIL_LINE = 15;
/** The code font when the settings give none. */
const MONO = "JetBrains Mono";

/** Stops a left press, so the card under a control does not take it. */
const stopPress = (_e, cx) => cx.stop_propagation();

/** The color of a category, or of `"none"` (no history) on the strip. */
export function colorOf(t, kind) {
  switch (kind) {
    case "waiting":
      return t.blocked;
    case "failed":
      return t.ansi1;
    case "finished":
      return t.done;
    case "working":
      return t.working ?? t.dim;
    case "idle":
      // A theme can leave out the idle color.
      return t.idle ?? t.dim;
    case "none":
      return t.border;
    default:
      return t.dim;
  }
}

/** The category of a sub-agent's status word. */
function kindOfWord(word) {
  return word === "done" ? "finished" : word;
}

/** The program's icon from Herdr's program table: a one-color glyph or a picture. */
export function programIcon(program, size, color) {
  if (!program?.icon) return null;
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(color) : image(program.icon).w(size).h(size).flex_none();
}

/**
 * Shows the agent: its pane, or a peek for a terminal without one. It takes a
 * row or the `urgent` sub-agent of a row, because both have `address`, `pane`
 * and `peek`.
 */
export function focusRow(r) {
  if (r.peek) run("terminal.peek", { terminal: r.address });
  else run("pane.focus", { pane: r.pane });
}

/** Shows the agent of a card or fold row, unless its Close ran a moment ago. */
export function openRow(view, r) {
  if (!view.closing.has(r.address)) focusRow(r);
}

/**
 * The hover buttons of a row: Reopen on a snoozed row, else Snooze, and then
 * Close. Working and idle rows get no buttons. `holdTarget` gives the address
 * that Snooze and Reopen act on. Close acts on `r.closes` (see `closeCommand`).
 */
export function rowAction(t, view, r) {
  if (r.kind === "working" || r.kind === "idle") return null;
  const target = holdTarget(r);
  const hold =
    r.until !== undefined
      ? iconButton(
          t,
          `reopen-${r.address}`,
          view.icon("undo-2"),
          (_e, cx) => {
            cx.stop_propagation();
            view.reopenAgent(target, cx);
          },
          { tooltip: "Reopen" },
        )
      : iconButton(
          t,
          `snooze-${r.address}`,
          view.icon("clock"),
          (_e, cx) => {
            cx.stop_propagation();
            view.snoozeAgent(target);
          },
          { tooltip: "Snooze" },
        );
  const close = iconButton(
    t,
    `close-${r.address}`,
    view.icon("x"),
    (_e, cx) => {
      cx.stop_propagation();
      view.closeAgent(r, cx);
    },
    { tooltip: "Close" },
  );
  // The group stops the press too, so a click between the buttons does not reach the row.
  return h_flex().id(`actions-${r.address}`).flex_none().gap(2).items_center().on_mouse_down("left", stopPress).child(hold).child(close);
}

/** Sets or clears the row under the pointer. */
export function trackHover(view, id) {
  return (on, cx) => {
    if (on) view.hovered = id;
    else if (view.hovered === id) view.hovered = null;
    cx.notify();
  };
}

/**
 * The space name and "· detail", or the detail alone when the space has no
 * name. `weight` makes the name medium, `shortDetail` caps the detail at 90 px,
 * and `muted` draws the name in the muted color.
 */
export function nameParts(t, r, { weight = false, shortDetail = false, muted = false } = {}) {
  const name = r.space || r.detail;
  const detail = r.space ? r.detail : "";
  return h_flex()
    .flex_1()
    .min_w(0)
    .gap(5)
    .items_center()
    .child(
      div()
        .min_w(0)
        .max_w(detail ? 120 : 240)
        .truncate()
        .when(weight, (el) => el.font_medium())
        .text_color(muted ? t.muted : t.foreground)
        .child(name),
    )
    .when(Boolean(detail), (el) =>
      el.child(
        div()
          .min_w(0)
          .when(shortDetail, (d) => d.max_w(90))
          .when(!shortDetail, (d) => d.flex_1())
          .truncate()
          .text_color(t.dim)
          .child(`· ${detail}`),
      ),
    );
}

/**
 * The state strip: one segment per span, as wide as its share of the time.
 *
 * @param {{ kind: string, ms: number }[]} spans
 * @param {{ height?: number }} [options]
 */
export function strip(t, spans, { height = 6 } = {}) {
  return h_flex()
    .h(height)
    .w_full()
    .flex_none()
    .gap(1)
    .rounded(height / 2)
    .overflow_hidden()
    .children(spans.map((span) => div().h_full().flex_basis(0).flex_grow(span.ms).bg(colorOf(t, span.kind))));
}

/** The sub-agents of a row, one line each. The urgent one is bright and takes the click. */
function kidLines(t, r) {
  if (r.kids.length === 0) return null;
  const urgent = r.urgent?.address ?? null;
  return v_flex()
    .ml(8)
    .pl(8)
    .gap(2)
    .border_l(1)
    .border_color(t.border)
    .children(
      r.kids.map((kid) => {
        const bright = kid.address === urgent;
        return h_flex()
          .id(`kid-${kid.address}`)
          .h(20)
          .px(4)
          .gap(6)
          .items_center()
          .rounded(5)
          .text_size(12)
          .child(div().size(6).flex_none().rounded(3).bg(colorOf(t, kindOfWord(kid.word))))
          .child(div().flex_1().min_w(0).truncate().text_color(bright ? t.foreground : t.dim).child(kid.name || kid.address))
          .child(div().flex_none().text_color(bright ? t.foreground : t.dim).child(kid.word))
          .when(bright, (el) =>
            el
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_mouse_down("left", stopPress)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                focusRow(r.urgent);
              }),
          );
      }),
    );
}

/** One line of detail text, cut with "…" when it is too long. */
function textLine(text, color) {
  return div().min_w(0).truncate().line_height(`${LINE}px`).text_color(color).child(text);
}

/** Text that wraps up to `lines` lines. */
function wrapLines(text, color, lines) {
  return div().min_w(0).whitespace_normal().line_height(`${LINE}px`).max_h(LINE * lines).overflow_hidden().text_color(color).child(text);
}

/** The code font of the person's settings. */
function monoFont() {
  const family = settings()?.font_family;
  return typeof family === "string" && family !== "" ? family : MONO;
}

/**
 * One numbered option of a waiting card. A click presses its number key in the
 * agent's terminal. The option is dim and takes no click while an answer runs.
 */
function optionRow(t, view, r, parsed, text, index) {
  const busy = view.answering.has(r.read);
  return h_flex()
    .id(`answer-${r.read}-${index}`)
    .h(20)
    .min_w(0)
    .px(4)
    .gap(6)
    .items_center()
    .rounded(5)
    .text_color(busy ? t.dim : t.foreground)
    .child(div().w(10).flex_none().text_color(t.dim).child(String(index + 1)))
    .child(div().flex_1().min_w(0).truncate().child(text))
    .when(!busy, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stopPress)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          view.answerAgent(r, parsed, index, cx);
        }),
    );
}

/** The detail block of a card for its category, or null when there is nothing to show. */
function detailBlock(t, view, r, parsed) {
  switch (r.kind) {
    case "waiting": {
      if (!parsed.question) {
        return r.claude ? null : div().text_size(12).text_color(t.dim).child("Waiting for you");
      }
      const options = parsed.options ?? [];
      const used = (parsed.tool ? 1 : 0) + (options.length > 0 ? 1 : 0);
      // Numbered options of Claude Code get a row each, which answers the prompt.
      const answers = r.claude && parsed.numbered === true;
      return v_flex()
        .pl(8)
        .border_l(2)
        .border_color(t.blocked)
        .text_size(12)
        .when(Boolean(parsed.tool), (el) => el.child(textLine(parsed.tool, t.dim)))
        .child(wrapLines(parsed.question, t.foreground, QUOTE_LINES - used))
        .when(answers, (el) => el.child(v_flex().mt(2).children(options.map((text, i) => optionRow(t, view, r, parsed, text, i)))))
        .when(!answers && options.length > 0, (el) => el.child(textLine(options.map((text, i) => `${i + 1}. ${text}`).join("  "), t.muted)));
    }
    case "finished": {
      const text = parsed.recap ?? parsed.reply?.join(" ") ?? "";
      if (text === "") return null;
      return div().text_size(12).child(wrapLines(text, t.muted, REPLY_LINES));
    }
    case "failed": {
      const tail = (parsed.tail ?? []).slice(-TAIL_LINES);
      if (tail.length === 0) return null;
      return v_flex()
        .font_family(monoFont())
        .text_size(11)
        .children(tail.map((text) => div().min_w(0).truncate().line_height(`${TAIL_LINE}px`).text_color(t.muted).child(text)));
    }
    default:
      return null;
  }
}

/** The chips of a card: branch, job step, diff and pull request, each only when known. */
function chips(t, r, { branch, job, diff, pr }) {
  const out = [];
  if (branch) {
    out.push(chip(t, `branch-${r.address}`, div().min_w(0).truncate().child(`⎇ ${branch}`), t.muted).flex_shrink(1).min_w(0));
  }
  if (job) out.push(jobChip(t, r, job));
  const changed = diff && diff.none !== true && diff.files > 0;
  if (changed) {
    const numbers = h_flex()
      .gap(4)
      .child(div().text_color(t.done).child(`+${diff.added}`))
      .child(div().text_color(t.ansi1).child(`−${diff.deleted}`));
    out.push(chip(t, `diff-${r.address}`, numbers, t.muted));
  }
  if (pr) {
    const label = pr.checks ? `PR #${pr.number} ${pr.checks}` : `PR #${pr.number}`;
    out.push(chip(t, `pr-${r.address}`, label, t.muted));
  }
  return out;
}

/** The job and step that an agent runs for the Jobs mod. A long job name truncates; the step id always shows. */
function jobChip(t, r, job) {
  const text = h_flex()
    .min_w(0)
    .child(div().min_w(0).truncate().child(job.job))
    .child(div().flex_none().child(` · ${job.step}`));
  return chip(t, `job-${r.address}`, text, t.muted).flex_shrink(1).min_w(0);
}

/** The person's last prompt on one line, with a "›" mark. */
function promptLine(t, prompt) {
  return h_flex()
    .min_w(0)
    .gap(6)
    .text_size(12)
    .child(div().flex_none().text_color(t.dim).child("›"))
    .child(textLine(prompt, t.muted).flex_1());
}

/**
 * A full card: header, last prompt, detail block, sub-agents, state strip, and the chips
 * with the Open button on the right. A click focuses the agent.
 *
 * @param {{ parsed: object, spans: { kind: string, ms: number }[], branch: string | null, job?: { job: string, step: string } | null, diff: object | null, pr: { number: number, checks: string } | null, now: number, color: string }} data
 */
export function card(t, view, r, data) {
  const { parsed, spans, now, color } = data;
  const id = `card-${r.address}`;
  const hovered = view.hovered === id;
  const pic = programIcon(argusProgram(view, r), 16, t.foreground);
  const action = rowAction(t, view, r);
  const block = detailBlock(t, view, r, parsed);
  const kids = kidLines(t, r);
  const tags = chips(t, r, data);
  const open = button(
    t,
    `open-${r.address}`,
    "Open",
    (_e, cx) => {
      cx.stop_propagation();
      focusRow(r);
    },
    { small: true },
  );
  const head = h_flex()
    .h(26)
    .gap(8)
    .items_center()
    .when(Boolean(pic), (el) => el.child(pic))
    .child(nameParts(t, r, { weight: true }))
    .when(hovered && action !== null, (el) => el.child(action))
    .when(!hovered || action === null, (el) => el.child(chip(t, `pill-${r.address}`, stateLabel(r, now), color)));
  return v_flex()
    .id(id)
    .flex_none()
    .mb(6)
    .gap(6)
    .px(10)
    .py(8)
    .rounded(8)
    .border_1()
    .border_color(r.kind === "waiting" ? t.blocked : t.border)
    .when(r.focused, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .cursor_pointer()
    .on_hover(trackHover(view, id))
    .on_click(() => openRow(view, r))
    .child(head)
    .when(Boolean(parsed.prompt), (el) => el.child(promptLine(t, parsed.prompt)))
    .when(block !== null, (el) => el.child(block))
    .when(kids !== null, (el) => el.child(kids))
    .child(strip(t, spans, { height: 6 }))
    .child(h_flex().min_w(0).gap(6).items_center().children(tags).child(div().flex_1()).child(open));
}

/**
 * A working agent on one 28 px row: icon, space and detail, its last
 * action, a 70 px strip and the time in the state. On hover the time gives
 * way to a Stop button, and "Stopping…" shows while the stop runs. Its
 * sub-agents go under it.
 *
 * @param {{ parsed: object, spans: { kind: string, ms: number }[], now: number, job?: { job: string, step: string } | null }} data
 */
export function line(t, view, r, data) {
  const { parsed, spans, now, job } = data;
  const id = `line-${r.address}`;
  const pic = programIcon(argusProgram(view, r), 16, t.foreground);
  const action = parsed.action ?? "";
  const stopping = view.stopping.has(r.address);
  const stop = iconButton(
    t,
    `stop-${r.address}`,
    view.icon("square"),
    (_e, cx) => {
      cx.stop_propagation();
      view.stopAgent(r, cx);
    },
    { tooltip: "Stop" },
  );
  const when = stopping ? "Stopping…" : duration(now - r.since);
  const hovered = view.hovered === id && !stopping;
  const main = row(t, id, { selected: r.focused })
    .cursor_pointer()
    .on_hover(trackHover(view, id))
    .on_click(() => focusRow(r))
    .when(Boolean(pic), (el) => el.child(pic))
    .child(
      nameParts(t, r, { shortDetail: action !== "" }).when(action !== "", (el) =>
        el.child(div().flex_1().min_w(0).truncate().text_color(t.working ?? t.dim).child(action)),
      ),
    )
    .when(Boolean(job), (el) => el.child(div().flex_shrink(1).min_w(0).max_w(140).child(jobChip(t, r, job))))
    .child(div().w(70).flex_none().child(strip(t, spans, { height: 6 })))
    .when(hovered, (el) => el.child(stop))
    .when(!hovered, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(when)));
  const kids = kidLines(t, r);
  if (kids === null) return main;
  return v_flex().flex_none().pb(4).child(main).child(div().pl(8).pr(4).child(kids));
}
