// Jobs: runs a job as steps of agents from a template, passes each step's result to the steps
// after it, and stops at the hand-offs the template marks. The copy with `view: "engine"` sits in
// the tab row with no size and runs the engine; the panel copy shows the jobs and sends the
// person's actions to the engine through shared state.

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
} from "herdr";
import { randomUUID } from "crypto";
import { normalizeJobs, observe, resultPath, settle, startable } from "./job.js";
import { argvFor, headArgs, newId, pendingNames, seenFor } from "./launch.js";
import { createRunner } from "./runner.js";
import { applyAction, queueAction, readActions, sections } from "./board.js";
import { jobCard } from "./cards.js";
import { createGate } from "./gate.js";
import { shouldFetch, takeLock, holdsLock, lockNeedsRenewal, releasedLock } from "./sync.js";
import { agentChoices } from "./agent-choices.js";
import { discover, usageSettings } from "./accounts.js";
import { agentAccounts, jobTemplates, sharedFolderPairs } from "./argus-file.js";
import { profileIO } from "./profile-io.js";
import { createInputs } from "./pane.js";
import { tildePath } from "./paths.js";
import { probeIcons, iconResolver } from "./icons.js";
import { frame, header, badge, button, errorLine, fieldLabel, footer, hint, menuRow, note, scrollArea, sectionTitle, textBox } from "./ui.js";

const MOD = "argus-jobs";
const JOBS_KEY = "argus-jobs.jobs";
const LOCK_KEY = "argus-jobs.engineLock";
const ACTIONS_KEY = "argus-jobs.actions";
const USAGE_SETTINGS_KEY = "argus-claude-usage.settings";
// Longer than the slowest step start (each git and hc call is capped), so a second copy never takes over a step that starts now.
const ENGINE_LOCK_MS = 120_000;
const TICK = 1_000;
// How often the board draws again, so "working · 4m" stays current.
const CLOCK = 30_000;
// How long the engine keeps the list of agents and accounts. `knownAgents()` asks the shell at most once a minute.
const CHOICES_MS = 60_000;
const GIT_TIMEOUT = 30_000;
const NEW_WIDTH = 400;
const NEW_HEIGHT = 520;
const CONFIRM_WIDTH = 340;
const CONFIRM_HEIGHT = 140;
const RESULT_WIDTH = 640;
const RESULT_HEIGHT = 520;
const VIEWS = ["engine", "new", "confirm", "result"];

const message = (error) => (error instanceof Error ? error.message : String(error));

/** The agents that a step can run: Herdr's installed agents, with Claude Code once per account. */
async function loadChoices() {
  let known = [];
  try {
    known = await knownAgents();
  } catch {
    known = [];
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

/** The folder of the focused terminal, else the folder where the shown space starts terminals, else the home folder. */
function defaultFolder() {
  const where = focused();
  if (typeof where?.cwd === "string" && where.cwd !== "") return where.cwd;
  const space = spaces().find((entry) => entry.id === where?.space);
  return space && space.machine === null && space.folder !== "" ? space.folder : home();
}

export default class Jobs extends View {
  init(_props, cx) {
    const given = props() ?? {};
    this.view = VIEWS.includes(given.view) ? given.view : "board";
    this.closed = false;
    this.found = new Set();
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
        this.loadIcons(cx);
        cx.timer.every(CLOCK, (cx) => cx.notify());
        break;
    }
  }

  async close() {
    this.closed = true;
    this.editor?.release();
    this.editor = null;
    // Gives the engine lock back, so another copy can run the engine at once.
    if (this.view !== "engine" || !holdsLock(shared(LOCK_KEY), this.owner, Date.now())) return;
    setShared(LOCK_KEY, releasedLock(this.owner));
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
    this.owner = randomUUID();
    this.gate = createGate();
    this.choices = { list: [], at: 0 };
    this.lastError = null;
    // The spaces and tabs this copy named, by id.
    this.named = new Set();
    this.runner = createRunner({ exec, hc, readTextFile, writeTextFile, run, terminals, home: home(), appHome: appHome(), now: () => Date.now() });
    cx.timer.every(TICK, (cx) => this.startTick(cx));
  }

  /** Runs one engine tick in a task, when no tick runs now. */
  startTick(cx) {
    if (this.closed || !this.gate.start()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await this.tick();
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

  /**
   * Keeps the engine lock for this copy. Returns false when another copy holds it, or when this copy is closed.
   * The lock is written again only when less than half of its time is left.
   */
  keepLock() {
    if (this.closed) return false;
    const now = Date.now();
    const lock = shared(LOCK_KEY);
    if (!holdsLock(lock, this.owner, now)) {
      if (!shouldFetch({ now, lock, intervalMs: 0, owner: this.owner, force: true })) return false;
      setShared(LOCK_KEY, takeLock(this.owner, now, ENGINE_LOCK_MS));
      return holdsLock(shared(LOCK_KEY), this.owner, Date.now());
    }
    if (lockNeedsRenewal(lock, this.owner, now, ENGINE_LOCK_MS)) setShared(LOCK_KEY, takeLock(this.owner, now, ENGINE_LOCK_MS));
    return true;
  }

  /** Writes the jobs to shared state when they changed. */
  save(jobs) {
    const text = JSON.stringify(jobs);
    if (text === JSON.stringify(normalizeJobs(shared(JOBS_KEY)))) return;
    setShared(JOBS_KEY, jobs);
  }

  /** The agents that a step can run, read again at most once a minute. */
  async agentList() {
    if (Date.now() - this.choices.at < CHOICES_MS) return this.choices.list;
    this.choices = { list: await loadChoices(), at: Date.now() };
    return this.choices.list;
  }

  /** Names each job's space and each step's tab once Herdr shows the tab. */
  nameTabs(jobs) {
    const shown = new Set(panes().map((pane) => pane.tab));
    for (const [command, args] of pendingNames(jobs, shown, this.named)) {
      run(command, args);
      this.named.add(args.id);
    }
  }

  /**
   * Applies the queued actions of the person. The queue is read and emptied with no wait between,
   * so an action that the panel adds during the tick stays for the next one.
   */
  async applyActions(jobs) {
    const actions = readActions(shared(ACTIONS_KEY));
    if (actions.length === 0) return jobs;
    setShared(ACTIONS_KEY, []);
    let next = jobs;
    for (const action of actions) {
      const fresh = action.type === "new" ? { jobId: randomUUID().replace(/-/g, "").slice(0, 8), ids: (prefix) => newId(prefix, randomUUID) } : null;
      const before = next;
      let result;
      try {
        result = applyAction(next, action, Date.now(), fresh);
      } catch (error) {
        // A bad action is dropped, and the other actions still run.
        this.report(message(error));
        continue;
      }
      next = result.jobs;
      for (const kill of result.kill) this.runner.killStep(before[kill.job], kill.step);
      if (result.cleanUp === null) continue;
      const job = next[result.cleanUp];
      try {
        const outcome = await this.runner.cleanUp(job);
        if (outcome.kept.length === 0) {
          const { [job.id]: _removed, ...rest } = next;
          next = rest;
        } else {
          next = { ...next, [job.id]: { ...job, kept: outcome.kept } };
        }
      } catch (error) {
        next = { ...next, [job.id]: { ...job, kept: [{ folder: job.folder, note: `Could not clean up (${message(error)})` }] } };
      }
    }
    return next;
  }

  /**
   * One engine tick: applies the person's actions, ends the steps whose agents stopped, then starts the steps that can start.
   * A step is saved as `starting` before its agent starts, so a restart adopts its terminal and never starts it twice.
   */
  async tick() {
    if (!this.keepLock()) return;
    const jobs = await this.applyActions(normalizeJobs(shared(JOBS_KEY)));
    const live = terminals();
    for (const id of Object.keys(jobs)) {
      let job = jobs[id];
      if (job.stopped) continue;
      const seen = {};
      for (const [stepId, stepRun] of Object.entries(job.steps)) {
        if (stepRun.terminal !== null) seen[stepId] = seenFor(live, stepRun.terminal);
      }
      const observed = observe(job, seen, Date.now());
      job = observed.job;
      for (const read of observed.reads) {
        const text = await this.runner.readResult(job, read.step);
        job = settle(job, read.step, text, read.gone, Date.now());
      }
      jobs[id] = job;
    }
    if (!this.keepLock()) return;
    this.save(jobs);
    this.nameTabs(jobs);

    for (const id of Object.keys(jobs)) {
      const job = jobs[id];
      if (job.stopped) continue;
      // A step that was `starting` when Herdr closed starts again here, and adopts its terminal when it has one.
      const restarted = job.template.steps.filter((step) => job.steps[step.id].state === "starting").map((step) => step.id);
      const ids = [...restarted, ...startable(job)];
      if (ids.length === 0) continue;
      const choices = await this.agentList();
      for (const stepId of ids) {
        if (!this.keepLock()) return;
        jobs[id] = { ...jobs[id], steps: { ...jobs[id].steps, [stepId]: { ...jobs[id].steps[stepId], state: "starting" } } };
        this.save(jobs);
        jobs[id] = await this.runner.startStep(jobs[id], stepId, choices);
        if (!this.keepLock()) return;
        this.save(jobs);
      }
    }
  }

  // ---- Board ----

  /** A step button: Open focuses its pane, Open result opens the result window, the others go to the engine. */
  onStep(job, stepId, action) {
    const stepRun = job.steps[stepId];
    switch (action) {
      case "open":
        if (stepRun.terminal !== null) run("pane.focus", { terminal: stepRun.terminal });
        break;
      case "result":
        openOverlay({
          mod: MOD,
          props: { view: "result", path: resultPath(stepRun.folder ?? job.folder, job.id, stepId), title: `${job.name} · ${stepId}` },
          kind: "window",
          key: "argus-jobs-result",
          width: RESULT_WIDTH,
          height: RESULT_HEIGHT,
        });
        break;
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
    const newJob = button(t, "argus-jobs-new", "New job", () => openOverlay({ mod: MOD, props: { view: "new" }, kind: "dialog", modal: true, width: NEW_WIDTH, height: NEW_HEIGHT }), { small: true });
    const head = header(t, "Jobs", [newJob], { badge: badge(t, String(parts.needs.length)) });
    const body = [];
    for (const [key, title] of [["needs", "Needs you"], ["running", "Running"], ["done", "Done"]]) {
      if (parts[key].length === 0) continue;
      body.push(sectionTitle(t, `${title} · ${parts[key].length}`));
      for (const job of parts[key]) body.push(jobCard(t, this, job, now));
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
    this.error = null;
    this.starting = false;
    if (checking()) return;
    this.loadIcons(cx);
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        const read = jobTemplates(await readTextFile(`${appHome()}/argus.json`));
        this.templates = read.templates;
        this.templateError = read.error;
      } catch (error) {
        this.templateError = `Could not read argus.json (${message(error)})`;
      }
      this.loaded = true;
      if (!this.closed) cx.notify();
      this.choices = await loadChoices();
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
      const head = await exec("git", headArgs(), { cwd: folder, timeout: GIT_TIMEOUT });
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
        count: `${entry.steps.length} steps`,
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
      const missing = this.missingAgents(template);
      if (missing.length > 0) warnings.push(errorLine(t, `No installed agent for ${missing.join(", ")}.`));
    }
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
    if (checking() || this.path === null) return;
    this.loadResult(cx);
  }

  /** Reads the result file into the editor. */
  loadResult(cx) {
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
    this.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await writeTextFile(this.path, text, expected);
        this.base = text;
        this.status = "Saved. The next steps get the file as it is when you send the job on.";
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

  renderResult(t) {
    const font = settings();
    const path = this.path === null ? "" : tildePath(this.path, home());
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
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.dim).whitespace_normal().child(this.editor === null ? "" : (this.status ?? "")))
          .child(button(t, "result-close", "Close", () => closeOverlay(props()?.overlay)))
          .child(button(t, "result-reload", "Reload", (_e, cx) => this.loadResult(cx), { enabled: !this.saving }))
          .child(button(t, "result-save", this.saving ? "Saving…" : "Save", (_e, cx) => this.saveResult(cx), { primary: true, enabled: this.editor !== null && !this.saving })),
      );
  }

  render(_props, cx) {
    const t = theme();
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
