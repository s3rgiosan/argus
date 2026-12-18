// Jobs: runs a job as steps of agents from a template, passes each step's result to the steps
// after it, and stops at the hand-offs the template marks. The copy with `view: "engine"` sits in
// the tab row with no size and runs the engine; the panel copy shows the jobs and sends the
// person's actions to the engine through shared state. Turned off in `argus.json`, the engine
// starts and moves no step, the board draws nothing, and the popups close.

import { View, div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState } from "gpui-base";
import {
  exec,
  hc,
  readTextFile,
  writeTextFile,
  run,
  terminals,
  home,
  appHome,
  checking,
  theme,
  shared,
  setShared,
  props,
  knownAgents,
  openOverlay,
  closeOverlay,
  focused,
  spaces,
  panes,
  notify,
  pickFolder,
  settings,
  watchFolder,
} from "herdr";
import { randomUUID } from "crypto";
import { normalizeJobs, resultPath } from "./job.js";
import { argvFor, headArgs } from "./launch.js";
import { GIT_TIMEOUT, createRunner } from "./runner.js";
import { createEngine, ACTIONS_KEY, JOBS_KEY } from "./engine.js";
import { ownerId } from "./sync.js";
import { queueAction, sections } from "./board.js";
import { jobCard } from "./cards.js";
import { createGate } from "./gate.js";
import { agentChoices } from "./agent-choices.js";
import { USAGE_SETTINGS_KEY, discover, usageSettings } from "./accounts.js";
import { agentAccounts, jobTemplates, sharedFolderPairs } from "./argus-file.js";
import { profileIO } from "./profile-io.js";
import { createInputs } from "./pane.js";
import { tildePath } from "./paths.js";
import { probeIcons, iconResolver } from "./icons.js";
import { createModSwitch, offToast } from "./mod-switch.js";
import { frame, header, badge, button, errorLine, fieldLabel, footer, hint, menuRow, note, scrollArea, sectionTitle, textBox } from "./ui.js";

const MOD = "argus-jobs";
const TICK = 1_000;
const DIRTY_TICK = 500;
// How often the board draws again, so "working · 4m" stays current.
const CLOCK = 30_000;
const NEW_WIDTH = 400;
const NEW_HEIGHT = 520;
const CONFIRM_WIDTH = 340;
const CONFIRM_HEIGHT = 140;
const RESULT_WIDTH = 640;
const RESULT_HEIGHT = 520;
const DIRTY_KEY = "argus-jobs.dirtyResults";
const VIEWS = ["engine", "new", "confirm", "result"];

const AGENTS_FAILED = "Herdr could not list the agents now. Open New job again.";

const message = (error) => (error instanceof Error ? error.message : String(error));

/** The agents that a step can run: Herdr's installed agents, with Claude Code once per account. Null when Herdr cannot list them now. */
async function loadChoices() {
  let known;
  try {
    known = await knownAgents();
  } catch {
    return null;
  }
  const usage = usageSettings(shared(USAGE_SETTINGS_KEY));
  let profiles = [];
  try {
    profiles = await discover(profileIO(), { extra: usage.extra });
  } catch {
    // Without the profiles, Claude Code runs as the default account.
  }
  let mapped = {};
  try {
    mapped = agentAccounts(await readTextFile(`${appHome()}/argus.json`), home()).accounts;
  } catch {
    mapped = {};
  }
  return agentChoices(known, profiles, usage, home(), mapped);
}

/** Sends an action of the person to the engine. */
function queue(action) {
  setShared(ACTIONS_KEY, queueAction(shared(ACTIONS_KEY), { id: randomUUID(), ...action }));
}

/** The folder of the focused terminal on this machine, else the folder where the shown space starts terminals, else the home folder. */
function defaultFolder() {
  const where = focused();
  const space = spaces().find((entry) => entry.id === where?.space);
  if (space?.machine === null && typeof where?.cwd === "string" && where.cwd !== "") return where.cwd;
  return space && space.machine === null && space.folder !== "" ? space.folder : home();
}

export default class Jobs extends View {
  init(_props, cx) {
    const given = props() ?? {};
    this.view = VIEWS.includes(given.view) ? given.view : "board";
    this.closed = false;
    this.found = new Set();
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, { off: (_cx, off) => off && this.turnedOff() });
    if (this.modSwitch.off && !checking()) this.closeOff(true);
    switch (this.view) {
      case "engine":
        this.initEngine(cx);
        break;
      case "new":
        this.initNew(cx);
        break;
      case "confirm":
        this.jobId = typeof given.job === "string" ? given.job : null;
        break;
      case "result":
        this.initResult(cx, given);
        break;
      default:
        if (checking()) break;
        cx.timer.every(CLOCK, (cx) => cx.notify());
        break;
    }
  }

  /** True when the editor text differs from the file as last read or saved. */
  isDirty() {
    return this.editor !== null && this.editor.value() !== (this.base ?? "");
  }

  /** Writes this window's unsaved state to shared state, only when it changed. */
  reportDirty(dirty) {
    if (this.key === null || dirty === this.reported) return;
    this.reported = dirty;
    const next = { ...(shared(DIRTY_KEY) ?? {}) };
    if (dirty) next[this.key] = true;
    else delete next[this.key];
    setShared(DIRTY_KEY, next);
  }

  async close() {
    this.closed = true;
    this.modSwitch.stop();
    if (this.view === "result") this.reportDirty(false);
    this.editor?.release();
    this.editor = null;
    // Gives the engine lock back, so another copy can run the engine at once; a tick that runs keeps it.
    this.engine?.close();
  }

  /** The mod turned off: the engine gives its lock back, and a popup closes. */
  turnedOff() {
    this.engine?.close();
    this.closeOff(false);
  }

  /**
   * Closes a popup of the turned-off mod. A result window with unsaved edits stays open, so the edits are not lost.
   * @param {boolean} opening True when the popup was just opened: a toast says the mod is off.
   */
  closeOff(opening) {
    const overlay = props()?.overlay;
    if (!overlay || (this.view === "result" && this.editor && this.isDirty())) return;
    if (opening) notify(offToast("Jobs"));
    closeOverlay(overlay);
  }

  loadIcons(cx) {
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.found = await probeIcons(readTextFile, appHome());
      if (!this.closed) cx.notify();
    });
  }

  icon(name) {
    return iconResolver(MOD, this.found)(name);
  }

  // ---- Engine ----

  initEngine(cx) {
    if (checking()) return;
    this.gate = createGate();
    this.lastError = null;
    const runner = createRunner({
      exec,
      hc,
      readTextFile,
      writeTextFile,
      run,
      terminals,
      home: home(),
      appHome: appHome(),
      now: () => Date.now(),
      // A start renews the engine lock between its slow calls.
      beat: () => {
        if (!this.closed) this.engine.keepLock();
      },
    });
    this.engine = createEngine({
      owner: ownerId(randomUUID()),
      runner,
      getShared: shared,
      setShared,
      terminals,
      panes,
      run,
      now: () => Date.now(),
      loadChoices,
      report: (text) => this.report(text),
      random: randomUUID,
    });
    cx.timer.every(TICK, (cx) => this.startTick(cx));
  }

  /** Runs one engine tick in a task, when no tick runs now. */
  startTick(cx) {
    if (this.closed || this.modSwitch.off || !this.gate.start()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await this.engine.tick();
        this.lastError = null;
      } catch (error) {
        this.report(message(error));
      } finally {
        this.gate.finish();
      }
    });
  }

  /** Shows an engine error once, until a tick runs without one or the error changes. */
  report(text) {
    if (text === this.lastError) return;
    this.lastError = text;
    notify({ title: "Jobs could not run a step", body: text, level: "error" });
  }

  // ---- Board ----

  /** A step button: Open focuses its pane, Open result opens the result window, the others go to the engine. */
  onStep(job, stepId, action) {
    const stepRun = job.steps[stepId];
    switch (action) {
      case "open":
        if (stepRun.terminal !== null) run("pane.focus", { terminal: stepRun.terminal });
        break;
      case "result": {
        const key = `argus-jobs-result-${job.id}-${stepId}`;
        // Herdr cannot tell whether a window key is open, so the open window reports its unsaved edits.
        if (shared(DIRTY_KEY)?.[key]) {
          notify({ title: "Result has unsaved changes", body: "Save or close the open result window first.", level: "warning" });
          break;
        }
        openOverlay({
          mod: MOD,
          props: { view: "result", key, state: stepRun.state, path: resultPath(stepRun.folder ?? job.folder, job.id, stepId), title: `${job.name} · ${stepId}` },
          kind: "window",
          // One window per result, so opening another result keeps the edits of the first.
          key,
          width: RESULT_WIDTH,
          height: RESULT_HEIGHT,
        });
        break;
      }
      default:
        queue({ type: action, job: job.id, step: stepId });
        break;
    }
  }

  /** A job button. Stop job asks first. */
  onJob(job, action) {
    if (action === "stop") {
      openOverlay({ mod: MOD, props: { view: "confirm", job: job.id }, kind: "dialog", modal: true, width: CONFIRM_WIDTH, height: CONFIRM_HEIGHT });
      return;
    }
    queue({ type: action, job: job.id });
  }

  renderBoard(t) {
    const now = Date.now();
    const parts = sections(normalizeJobs(shared(JOBS_KEY)), now);
    // Open focuses a step's pane, so it shows only for a terminal that still has one.
    const shown = new Set(panes().flatMap((pane) => (pane.terminal === null ? [] : [pane.terminal])));
    const newJob = button(t, "argus-jobs-new", "New job", () => openOverlay({ mod: MOD, props: { view: "new" }, kind: "dialog", modal: true, width: NEW_WIDTH, height: NEW_HEIGHT }), { small: true });
    const head = header(t, "Jobs", [newJob], { badge: badge(t, String(parts.needs.length)) });
    const body = [];
    for (const [key, title] of [["needs", "Needs you"], ["running", "Running"], ["done", "Done"]]) {
      if (parts[key].length === 0) continue;
      body.push(sectionTitle(t, `${title} · ${parts[key].length}`));
      for (const job of parts[key]) body.push(jobCard(t, this, job, now, shown));
    }
    if (body.length === 0) body.push(note(t, "No jobs. New job starts one from a template in jobs.templates of argus.json."));
    return frame(t, MOD).child(head).child(scrollArea("argus-jobs-board", body, { padding: 6 }));
  }

  // ---- New job ----

  initNew(cx) {
    this.input = createInputs(this);
    this.focused = null;
    this.textInput = this.input("text", { rows: 6, placeholder: "What should the job do?" }, (cx) => this.startJob(cx), { multiline: true });
    this.templates = [];
    this.templateError = null;
    this.loaded = false;
    this.pick = 0;
    this.folder = defaultFolder();
    this.choices = null;
    this.agentsFailed = false;
    this.error = null;
    this.starting = false;
    if (checking()) return;
    this.loadIcons(cx);
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        const read = jobTemplates(await readTextFile(`${appHome()}/argus.json`), home());
        this.templates = read.templates;
        this.templateError = read.error;
      } catch (error) {
        this.templateError = `Could not read argus.json (${message(error)})`;
      }
      this.loaded = true;
      if (!this.closed) cx.notify();
      const list = await loadChoices();
      this.choices = list ?? [];
      this.agentsFailed = list === null;
      if (!this.closed) cx.notify();
    });
  }

  /** The steps of a template whose agent is not installed, as "<step>: <agent>". */
  missingAgents(template) {
    if (this.choices === null) return [];
    return template.steps.filter((step) => argvFor(step, this.choices, home()) === null).map((step) => `${step.id}: ${step.account ? `${step.agent} (${step.account})` : step.agent}`);
  }

  changeFolder(cx) {
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const picked = await pickFolder({ prompt: "Job folder" });
      if (picked === null || this.closed) return;
      this.folder = picked;
      cx.notify();
    });
  }

  /** Checks the form, reads the base commit, and sends the new job to the engine. */
  startJob(cx) {
    if (this.starting) return;
    const template = this.templates[this.pick] ?? null;
    const text = this.textInput.value().trim();
    if (template === null) this.error = "Add a template to jobs.templates in argus.json first.";
    else if (text === "") this.error = "Describe the job first.";
    else if (this.choices === null) this.error = "The agents are still loading.";
    else if (this.agentsFailed) this.error = AGENTS_FAILED;
    else if (this.missingAgents(template).length > 0) this.error = "A step has no installed agent.";
    else this.error = null;
    if (this.error !== null) {
      cx.notify();
      return;
    }
    this.starting = true;
    cx.notify();
    const folder = this.folder;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      let head;
      try {
        head = await exec("git", headArgs(), { cwd: folder, timeout: GIT_TIMEOUT });
      } catch (error) {
        this.error = `Could not run git in the job folder (${message(error)})`;
        this.starting = false;
        if (!this.closed) cx.notify();
        return;
      }
      const base = head.code === 0 ? head.stdout.trim() : null;
      if (base === null && template.steps.some((step) => step.worktree)) {
        this.error = "Steps with a worktree need a git repository with a commit in the job folder.";
        this.starting = false;
        if (!this.closed) cx.notify();
        return;
      }
      queue({ type: "new", template, text, folder, base });
      closeOverlay(props()?.overlay);
    });
  }

  renderNew(t) {
    const template = this.templates[this.pick] ?? null;
    const close = () => closeOverlay(props()?.overlay);
    const rows = this.templates.map((entry, index) =>
      menuRow(t, `template-${index}`, {
        label: entry.name,
        count: `${entry.steps.length} ${entry.steps.length === 1 ? "step" : "steps"}`,
        current: index === this.pick,
        tick: this.icon("check"),
        onClick: (_e, cx) => {
          this.pick = index;
          this.error = null;
          cx.notify();
        },
      }),
    );
    const templateBlock = [];
    if (this.templateError !== null) templateBlock.push(errorLine(t, this.templateError));
    else if (!this.loaded) templateBlock.push(note(t, "Loading templates…"));
    else if (rows.length === 0) templateBlock.push(hint(t, "No templates yet. Add one to jobs.templates in argus.json (Argus Settings)."));
    else templateBlock.push(v_flex().id("templates").max_h(140).overflow_y_scroll().children(rows));

    const warnings = [];
    if (template !== null) {
      for (const [first, second] of sharedFolderPairs(template)) {
        warnings.push(hint(t, `${first} and ${second} run at the same time in the job folder and can edit the same files.`));
      }
      const missing = this.agentsFailed ? [] : this.missingAgents(template);
      if (missing.length > 0) warnings.push(errorLine(t, `No installed agent for ${missing.join(", ")}.`));
    }
    if (this.agentsFailed && this.error !== AGENTS_FAILED) warnings.push(errorLine(t, AGENTS_FAILED));
    if (this.error !== null) warnings.push(errorLine(t, this.error));

    const folderRow = h_flex()
      .gap(8)
      .items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(tildePath(this.folder, home())))
      .child(button(t, "change-folder", "Change", (_e, cx) => this.changeFolder(cx), { small: true }));

    return v_flex()
      .id("argus-jobs-new")
      .size_full()
      .text_size(13)
      .text_color(t.foreground)
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .p(18)
          .gap(10)
          .child(div().text_size(15).font_semibold().child("New job"))
          .child(fieldLabel(t, "Template"))
          .children(templateBlock)
          .child(fieldLabel(t, "Job"))
          .child(textBox(t, "text", this.textInput, this.focused === "text"))
          .child(fieldLabel(t, "Folder"))
          .child(folderRow)
          .children(warnings),
      )
      .child(
        footer(t)
          .child(div().flex_1())
          .child(button(t, "cancel-new", "Cancel", close))
          .child(button(t, "start-new", this.starting ? "Starting…" : "Start", (_e, cx) => this.startJob(cx), { primary: true, enabled: !this.starting && template !== null })),
      );
  }

  // ---- Stop job ----

  renderConfirm(t) {
    const close = () => closeOverlay(props()?.overlay);
    return v_flex()
      .id("argus-jobs-confirm")
      .size_full()
      .p(18)
      .gap(14)
      .text_size(13)
      .text_color(t.foreground)
      .child(div().whitespace_normal().child("Stop this job? Its running agents end."))
      .child(
        h_flex()
          .gap(8)
          .child(div().flex_1())
          .child(button(t, "cancel-stop", "Cancel", close))
          .child(
            button(
              t,
              "confirm-stop",
              "Stop job",
              () => {
                if (this.jobId !== null) queue({ type: "stop", job: this.jobId });
                close();
              },
              { primary: true },
            ),
          ),
      );
  }

  // ---- Result window ----

  initResult(cx, given) {
    this.path = typeof given.path === "string" ? given.path : null;
    this.title = typeof given.title === "string" ? given.title : "Result";
    this.editor = null;
    this.base = null;
    this.status = null;
    this.saving = false;
    this.key = typeof given.key === "string" ? given.key : null;
    this.waiting = given.state === "waiting";
    this.reported = false;
    this.armed = false;
    if (checking() || this.path === null) return;
    this.loadResult(cx);
    // Reports unsaved edits to the board, which has no other way to learn of them.
    cx.timer.every(DIRTY_TICK, () => {
      const dirty = this.isDirty();
      if (!dirty) this.armed = false;
      this.reportDirty(dirty);
    });
  }

  /** Reads the result file into the editor. */
  loadResult(cx) {
    this.armed = false;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        const text = await readTextFile(this.path);
        if (this.closed) return;
        this.base = text;
        this.status = text === null ? "The step has no result file yet." : null;
        if (this.editor) this.editor.set_value(text ?? "");
        else this.editor = EditorState.new({ value: text ?? "", soft_wrap: true, line_numbers: false });
      } catch (error) {
        this.status = `Could not read the result (${message(error)})`;
      }
      if (!this.closed) cx.notify();
    });
  }

  /** Saves the edits. The write fails when the file changed since the last read, and the window says so. */
  saveResult(cx) {
    if (this.editor === null || this.saving) return;
    const text = this.editor.value();
    const expected = this.base;
    this.armed = false;
    this.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await writeTextFile(this.path, text, expected);
        this.base = text;
        this.status = this.waiting ? "Saved. The next steps get the file as it is when you send the job on." : "Saved.";
      } catch (error) {
        let onDisk = expected;
        try {
          onDisk = await readTextFile(this.path);
        } catch {
          // The write's own reason is the message.
        }
        this.status = onDisk !== expected ? "The result file changed on disk. Reload to see it, or copy your edits first." : `Could not save the result (${message(error)})`;
      } finally {
        this.saving = false;
        if (!this.closed) cx.notify();
      }
    });
  }

  /** Reload drops unsaved edits, so the first click on a dirty editor asks and the second reloads. */
  reloadClick(cx) {
    if (this.isDirty() && !this.armed) {
      this.armed = true;
      cx.notify();
      return;
    }
    this.loadResult(cx);
  }

  renderResult(t) {
    const font = settings();
    // The path from the job folder on, so the title keeps its room.
    const at = this.path === null ? -1 : this.path.indexOf("/.argus-job/");
    const path = this.path === null ? "" : at >= 0 ? this.path.slice(at + 1) : tildePath(this.path, home());
    const dirty = this.isDirty();
    const body =
      this.editor === null
        ? v_flex().flex_1().min_h(0).child(note(t, this.status ?? "Loading…"))
        : div()
            .flex_1()
            .min_h(0)
            .flex()
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Editor.new(this.editor).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0));
    return frame(t, "argus-jobs-result")
      .child(header(t, this.title, [div().min_w(0).truncate().text_size(12).text_color(t.dim).child(path)]))
      .child(body)
      .child(
        footer(t)
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.dim).whitespace_normal().child(this.editor === null ? "" : dirty ? (this.armed ? "Unsaved changes. Click Reload again to drop them." : "Unsaved changes") : (this.status ?? "")))
          .child(button(t, "result-close", "Close", () => closeOverlay(props()?.overlay)))
          .child(button(t, "result-reload", "Reload", (_e, cx) => this.reloadClick(cx), { enabled: !this.saving }))
          .child(button(t, "result-save", this.saving ? "Saving…" : "Save", (_e, cx) => this.saveResult(cx), { primary: true, enabled: this.editor !== null && !this.saving })),
      );
  }

  render(_props, cx) {
    const t = theme();
    // A result window with unsaved edits stays drawn, so the edits can be saved.
    if (this.modSwitch.off && this.view !== "result") return div().size(0);
    switch (this.view) {
      case "engine":
        return div().size(0);
      case "new":
        return this.renderNew(t, cx);
      case "confirm":
        return this.renderConfirm(t);
      case "result":
        return this.renderResult(t);
      default:
        return this.renderBoard(t);
    }
  }
}
