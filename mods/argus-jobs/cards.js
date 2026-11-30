// Draws a job on the Jobs panel: its name and state, one line per step with its buttons,
// the worktrees that clean up kept, and the job's own buttons.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { home } from "herdr";
import { jobState } from "./job.js";
import { actionsFor, jobActions, stepLabel } from "./board.js";
import { button, chip } from "./ui.js";
import { tildePath } from "./paths.js";

/** @typedef {import("./job.js").Job} Job */
/** @typedef {import("./job.js").StepRun} StepRun */

const JOB_STATE_TEXT = { running: "running", paused: "paused", waiting: "waits for you", "needs-you": "needs you", done: "done", stopped: "stopped" };

/** The color of a step's dot. */
export function stepColor(t, state) {
  switch (state) {
    case "running":
    case "starting":
      return t.working ?? t.dim;
    case "waiting":
    case "needs-you":
      return t.blocked;
    case "failed":
      return t.ansi1;
    case "done":
      return t.done;
    default:
      return t.dim;
  }
}

/** The color of a job's state chip. */
function jobColor(t, state) {
  switch (state) {
    case "waiting":
    case "needs-you":
      return t.blocked;
    case "done":
      return t.done;
    case "running":
      return t.working ?? t.dim;
    default:
      return t.muted;
  }
}

// The steps that start after this one.
const nextSteps = (job, stepId) => job.template.steps.filter((step) => step.after.includes(stepId)).map((step) => step.id);

function stepButtonLabel(job, stepId, action) {
  switch (action) {
    case "open":
      return "Open";
    case "result":
      return "Open result";
    case "send": {
      const next = nextSteps(job, stepId);
      return next.length > 0 ? `Send to ${next.join(", ")}` : "Send";
    }
    case "retry":
      return "Retry step";
    case "markDone":
      return "Mark done";
    default:
      return action;
  }
}

const JOB_BUTTONS = { pause: "Pause", resume: "Resume", stop: "Stop job", cleanUp: "Clean up", remove: "Remove from board" };

/**
 * One line of a step: a state dot, the step id, what it does now, the branch of a worktree step, and its buttons.
 * @param {object} t
 * @param {{ onStep: (job: Job, stepId: string, action: string, cx: object) => void }} view
 * @param {Job} job
 * @param {string} stepId
 * @param {number} now
 * @param {Set<string>} shown The addresses of the terminals that have a pane.
 */
function stepLine(t, view, job, stepId, now, shown) {
  const run = job.steps[stepId];
  const buttons = actionsFor(job, stepId, shown).map((action) =>
    button(
      t,
      `step-${job.id}-${stepId}-${action}`,
      stepButtonLabel(job, stepId, action),
      (_e, cx) => {
        cx.stop_propagation();
        view.onStep(job, stepId, action, cx);
      },
      { small: true, primary: action === "send" },
    ),
  );
  return v_flex()
    .gap(4)
    .child(
      h_flex()
        .min_w(0)
        .gap(8)
        .items_center()
        .child(div().size(7).flex_none().rounded(4).bg(stepColor(t, run.state)))
        .child(div().flex_none().text_size(12).font_medium().text_color(t.foreground).child(stepId))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(stepLabel(run, job, stepId, now))),
    )
    .when(run.branch !== null, (el) => el.child(div().pl(15).min_w(0).truncate().text_size(11).text_color(t.dim).child(`⎇ ${run.branch}`)))
    .when(buttons.length > 0, (el) => el.child(h_flex().pl(15).gap(6).flex_wrap().children(buttons)));
}

/**
 * A job card: the name, the template, the state, a line per step, the kept worktrees, and the job buttons.
 * @param {object} t
 * @param {{ onStep: Function, onJob: (job: Job, action: string, cx: object) => void }} view
 * @param {Job} job
 * @param {number} now
 * @param {Set<string>} shown The addresses of the terminals that have a pane.
 */
export function jobCard(t, view, job, now, shown) {
  const state = jobState(job);
  const head = h_flex()
    .min_w(0)
    .gap(8)
    .items_center()
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(job.name))
    .child(chip(t, `job-state-${job.id}`, JOB_STATE_TEXT[state] ?? state, jobColor(t, state)));
  const kept = job.kept.map((entry, index) =>
    div().id(`kept-${job.id}-${index}`).text_size(11).text_color(t.blocked).whitespace_normal().child(`${tildePath(entry.folder, home())}: ${entry.note}`),
  );
  const buttons = jobActions(job).map((action) =>
    button(
      t,
      `job-${job.id}-${action}`,
      JOB_BUTTONS[action],
      (_e, cx) => {
        cx.stop_propagation();
        view.onJob(job, action, cx);
      },
      { small: true },
    ),
  );
  return v_flex()
    .id(`job-${job.id}`)
    .flex_none()
    .mb(6)
    .gap(8)
    .px(10)
    .py(8)
    .rounded(8)
    .border_1()
    .border_color(state === "waiting" || state === "needs-you" ? t.blocked : t.border)
    .child(v_flex().gap(2).child(head).child(div().text_size(11).text_color(t.dim).truncate().child(job.template.name)))
    .children(job.template.steps.map((step) => stepLine(t, view, job, step.id, now, shown)))
    .children(kept)
    .child(h_flex().gap(6).flex_wrap().children(buttons));
}
