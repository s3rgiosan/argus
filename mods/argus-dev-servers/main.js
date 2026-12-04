// Dev servers: a block at the bottom of the sidebar with one row per dev script of
// the focused project (package.json, deno, composer, make, just, Rails bin/dev,
// Django runserver). A row starts the script in a `watch: …` pane below the
// focused terminal, stops it, restarts it, shows a health dot and opens the local
// URL the server printed. It also reads the watchers of other projects, less often,
// and stores which spaces have a live server for the Argus sidebar's space rows.
// Opened as an overlay ("Open dev URL…" in the palette), it lists the URLs of every
// running `watch: …` pane. Turned off in `argus.json`, the block takes no height and
// reads nothing, and the overlay closes.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, hc, home, layout, notify, panes, props, readTextFile, run, setShared, shared, spaces, theme, watchFolder, window } from "herdr";
import { followFolder } from "./follow.js";
import { createModSwitch, offToast } from "./mod-switch.js";
import { openInBrowser } from "./pane.js";
import { iconResolver, probeIcons } from "./icons.js";
import { SERVERS_KEY, healthColor, healthTip, sameSummary, serversSummary } from "./space-servers.js";
import { baseLabel, findProject, findUrl, healthOf, runningSince, labelEntries, localWatchPanes, pollPlan, OTHERS_MS, mergeUrls, ownsPane, portTarget, rowsHeight, shellIdle, shellQuote, sidebarNarrow, stripAnsi, parseJson, withTimeout, isTimeout, pendingState, PENDING_MS } from "./dev.js";

const MOD = "argus-dev-servers";
const TITLE = "Dev servers";
/** The layout block this view sizes; `scripts/build-layout.mjs` places it. */
const BLOCK = "argus-dev-servers";
const FOLLOW_MS = 1000;
const DETECT_MS = 10_000;
const POLL_MS = 5000;
const READ_LINES = "80";
/** Longest wait for a `hc` read, label or get. */
const READ_MS = 5000;
/** Longest wait for `hc send`, which can wait while a person has an unfinished draft in the terminal. */
const SEND_MS = 15_000;
/** Shared: terminal -> the last local URL its watcher printed, so it outlives the read lines and a restart. */
const URLS = `${MOD}.urls`;

/** Stores the URLs in `updates`, drops closed terminals, and writes the key only on a change. */
function storeUrls(updates) {
  const next = mergeUrls(shared(URLS), panes().map((p) => p.terminal).filter(Boolean), updates);
  if (next) setShared(URLS, next);
}

/** The stored URL of `terminal`, or null. */
function storedUrl(terminal) {
  const url = /** @type {any} */ (shared(URLS))?.[terminal];
  return typeof url === "string" ? url : null;
}

/** True when something listens on the URL's port. A TCP connect sends no HTTP request, so the server logs nothing. */
async function answers(url) {
  const to = portTarget(url);
  if (!to) return false;
  const r = await exec("nc", ["-z", "-w", "2", to.host, to.port], { timeout: 5000 }).catch(() => null);
  return r?.code === 0;
}

const stop = (_e, cx) => cx.stop_propagation();

export default class DevServers extends View {
  init(_props, cx) {
    this.icon = iconResolver(MOD, new Set());
    this.overlay = props()?.overlay ?? null;
    this.modSwitch = createModSwitch(MOD, { appHome, readTextFile, watchFolder, shared, setShared, checking });
    this.modSwitch.follow(cx, { off: (cx, off) => this.turned(off, cx) });
    if (this.overlay) {
      if (this.modSwitch.off && !checking()) return this.closeOff();
      return this.initOverlay(cx);
    }

    this.folder = undefined;
    this.proj = null; // { dir, entries: [{ tool, name, command, label }] }
    this.busy = {}; // label -> "Starting…" | "Restarting…"
    this.pendingSend = {}; // label -> { terminal, until, verb, command, useUrl }: a send that timed out and may still type
    this.live = {}; // terminal -> { url, health, since }: since is when the server was first seen running
    this.polling = false; // one poll at a time, so an older one never writes over a newer one
    this.othersAt = 0; // when the last batch of other projects' watchers was read; 0: due now
    this.cursor = 0; // the next other watcher to read, so every one gets its turn
    this.bases = new Map(); // dir -> pane name base
    this.height = null;
    this.seq = 0;
    this.launching = Promise.resolve(); // one launch at a time, so two starts never take the same new pane
    if (checking()) return;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      this.icon = iconResolver(MOD, await probeIcons(readTextFile, appHome(), ["square"]));
      cx.notify();
    });
    cx.timer.every(FOLLOW_MS, (cx) => this.follow(cx, false));
    cx.timer.every(DETECT_MS, (cx) => {
      if (window()?.visible !== false) this.follow(cx, true);
    });
    cx.timer.every(POLL_MS, (cx) => this.poll(cx));
    if (this.modSwitch.off) {
      this.setProject(null, cx);
      this.publish(); // clears dots stored before the mod was turned off
    } else {
      this.follow(cx, true);
      // The first poll replaces the space dots stored before a restart: it starts from no states, then reads
      // the focused project's watchers and the first batch of up to MAX_OTHERS others. The rest follow every OTHERS_MS.
      this.poll(cx);
    }
  }

  /** Stops the switch follower. The sidebar's space rows lose their dots when the block goes, so no dot outlives its poll. */
  async close() {
    this.closed = true; // a poll that ends after this writes no summary back
    this.modSwitch.stop();
    if (this.overlay || checking()) return;
    if (!sameSummary(shared(SERVERS_KEY), {})) setShared(SERVERS_KEY, {});
  }

  /** The mod turned off or on in `argus.json`. Off: the block empties to 0 px and the overlay closes. On: it finds the project again. */
  turned(off, cx) {
    if (this.overlay) {
      if (off) this.closeOff();
      return;
    }
    this.seq += 1;
    if (off) {
      this.setProject(null, cx);
      // The space rows lose their dots at once; the states are read again when the mod turns on.
      this.live = {};
      this.publish();
    } else {
      this.follow(cx, true);
      // The next poll reads the other projects' watchers too, so the space dots come back at once.
      this.othersAt = 0;
      this.poll(cx);
    }
  }

  /** Closes the overlay of a turned-off mod, with a toast that says so. */
  closeOff() {
    notify(offToast(TITLE));
    closeOverlay(this.overlay);
  }

  // ---- the sidebar block ----

  /** Finds the project of the focused folder: when the folder changes, or always with `force`. */
  follow(cx, force) {
    if (this.modSwitch.off) return;
    const folder = followFolder(focused(), panes(), spaces());
    if (!force && folder === this.folder) return;
    this.folder = folder;
    const seq = ++this.seq;
    if (!folder) {
      this.setProject(null, cx);
      return;
    }
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      let next = null;
      try {
        const found = await findProject(folder, readTextFile, home());
        if (found) next = { dir: found.dir, entries: labelEntries(await this.base(found.dir), found.entries) };
      } catch {
        return; // keep what shows
      }
      if (seq === this.seq && !this.modSwitch.off) this.setProject(next, cx);
    });
  }

  /** Runs `hc` with `args`; a call that takes longer than `ms` fails. */
  call(cx, args, ms) {
    return withTimeout(hc(args), (n) => cx.sleep(n), ms);
  }

  /** The pane name base of `dir`, from git once per folder. */
  async base(dir) {
    if (this.bases.has(dir)) return this.bases.get(dir);
    let common = null;
    let gitDir = null;
    try {
      const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"], { cwd: dir, timeout: 5000 });
      if (r.code === 0) [common = null, gitDir = null] = r.stdout.trim().split("\n");
    } catch {
      // No git: the folder name.
    }
    const name = baseLabel(dir, common, gitDir);
    this.bases.set(dir, name);
    return name;
  }

  setProject(next, cx) {
    if (JSON.stringify(next) !== JSON.stringify(this.proj)) {
      this.proj = next;
      cx.notify();
    }
    const px = rowsHeight(next ? next.entries.length : 0);
    if (px !== this.height) {
      this.height = px;
      run("layout.resize", { id: BLOCK, px });
    }
  }

  /** The row's running pane: named like the row, in this project's folder. */
  paneFor(entry) {
    const dir = this.proj?.dir;
    return panes().find((p) => p.terminal && p.name === entry.label && dir && ownsPane(dir, p)) ?? null;
  }

  /** Writes which spaces have a live server, from the last read of each open watcher, once per change. */
  publish() {
    if (this.closed) return;
    const next = serversSummary({ off: this.modSwitch.off, spaces: spaces(), watchers: localWatchPanes(panes(), spaces()), live: this.live });
    if (!sameSummary(next, shared(SERVERS_KEY))) setShared(SERVERS_KEY, next);
  }

  /**
   * Reads running watchers: their URL, an error in their last lines, and whether their port answers.
   * The focused project's watchers are read on every poll, the other local ones every `OTHERS_MS` (`pollPlan`).
   */
  poll(cx) {
    if (this.modSwitch.off || window()?.visible === false) return;
    const all = panes();
    for (const id of Object.keys(this.live)) if (!all.some((p) => p.terminal === id)) delete this.live[id];
    let gone = false;
    for (const [label, p] of Object.entries(this.pendingSend)) {
      if (!all.some((x) => x.terminal === p.terminal)) {
        delete this.pendingSend[label];
        gone = true;
      }
    }
    if (gone) cx.notify();
    const mine = this.proj ? this.proj.entries.map((entry) => this.paneFor(entry)).filter(Boolean) : [];
    const others = localWatchPanes(all, spaces()).filter((p) => !mine.some((m) => m.terminal === p.terminal));
    const plan = pollPlan({ mine, others, due: Date.now() - this.othersAt >= OTHERS_MS, cursor: this.cursor });
    const watchers = plan.watchers;
    this.publish();
    if (watchers.length === 0 || this.polling) return;
    this.polling = true;
    // This poll reads the batch, so the cursor and the time move on.
    if (plan.others) {
      this.othersAt = Date.now();
      this.cursor = plan.cursor;
    }
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const found = {};
      let changed = false;
      try {
        await Promise.all(watchers.map(async (w) => {
          try {
            const [r, info] = await Promise.all([
              this.call(cx, ["read", w.terminal, "--lines", READ_LINES], READ_MS),
              this.call(cx, ["get", w.terminal, "--json"], READ_MS).catch(() => null),
            ]);
            if (r.code !== 0) return;
            const text = stripAnsi(r.stdout);
            const prev = this.live[w.terminal] ?? {};
            const url = findUrl(text) ?? prev.url ?? storedUrl(w.terminal);
            const idle = info?.code === 0 && shellIdle(parseJson(info.stdout));
            const answered = url && !idle ? await answers(url) : false;
            // A new server, or one that runs again after it stopped, starts its grace period now.
            const now = Date.now();
            const since = runningSince(prev.since, idle, now);
            const health = healthOf({ text, url, answered, idle, age: since === undefined ? 0 : now - since });
            if (url) found[w.terminal] = url;
            if (this.settlePending(w.terminal, info?.code === 0 ? idle : null, findUrl(text))) changed = true;
            if (prev.url !== url || prev.health !== health || prev.since !== since) {
              this.live[w.terminal] = { url, health, since };
              changed = true;
            }
          } catch {
            // The pane went away or is not ready yet.
          }
        }));
      } finally {
        this.polling = false;
      }
      storeUrls(found);
      this.publish();
      if (changed) cx.notify();
    });
  }

  /** Ends the pending send of `terminal` when its command runs or its time is up; true when it ended. */
  settlePending(terminal, idle, freshUrl) {
    const label = Object.keys(this.pendingSend).find((l) => this.pendingSend[l].terminal === terminal);
    if (!label) return false;
    const pending = this.pendingSend[label];
    const state = pendingState({ pending, now: Date.now(), idle, url: pending.useUrl ? freshUrl : null });
    if (state === "pending") return false;
    delete this.pendingSend[label];
    if (state === "expired") {
      notify({ title: `Could not ${pending.verb} ${pending.command}`, body: "The command was not typed in time. Check the terminal for an unfinished line.", level: "error" });
    }
    return true;
  }

  /** Sends `text` to `terminal`. On a timeout the send may still type later, so the row waits; returns true then. */
  async send(cx, terminal, text, entry, verb, useUrl) {
    let sent;
    try {
      sent = await this.call(cx, ["send", terminal, text], SEND_MS);
    } catch (error) {
      if (!isTimeout(error)) throw error;
      this.pendingSend[entry.label] = { terminal, until: Date.now() + PENDING_MS, verb, command: entry.command, useUrl };
      return true;
    }
    if (sent.code !== 0) throw new Error((sent.stderr || sent.stdout).trim() || "hc send failed.");
    return false;
  }

  /** The terminal pane to split: the focused one, else one in the focused tab. */
  source() {
    const f = focused();
    const all = panes();
    return all.find((p) => p.pane === f?.pane && p.terminal) ?? all.find((p) => p.tab === f?.tab && p.terminal) ?? null;
  }

  /** Runs `launchNow` after any launch that is still running. */
  launch(from, entry, dir, cx, verb) {
    const next = this.launching.then(() => this.launchNow(from, entry, dir, cx, verb));
    this.launching = next.catch(() => {});
    return next;
  }

  /** Splits `from` down (or the focused terminal when `from` closed), names the new pane, and types the command into its shell. */
  async launchNow(from, entry, dir, cx, verb = "start") {
    from = panes().find((p) => p.pane === from.pane && p.terminal) ?? this.source();
    if (!from) throw new Error("No terminal is open to split.");
    const before = new Set(panes().map((p) => p.pane));
    run("pane.split", { direction: "down", pane: from.pane });
    let made = null;
    for (let i = 0; i < 30 && !made; i++) {
      await cx.sleep(100);
      made = panes().find((p) => !before.has(p.pane) && p.tab === from.tab && p.terminal) ?? null;
    }
    if (!made) throw new Error("The new pane did not open.");
    run("pane.rename", { pane: made.pane, name: entry.label });
    run("pane.focus", { pane: from.pane });
    // The pane name shows in the window; the `watch=` label lets `hc ls` find watchers.
    await this.call(cx, ["label", made.terminal, `watch=${entry.label}`], READ_MS).catch(() => null);
    await this.send(cx, made.terminal, `cd ${shellQuote(dir)} && ${entry.command}`, entry, verb, true);
  }

  act(entry, label, verb, work, cx) {
    if (this.busy[entry.label] || this.pendingSend[entry.label]) return;
    const dir = this.proj.dir;
    this.busy[entry.label] = label;
    cx.notify();
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        await work(dir, cx);
      } catch (error) {
        notify({ title: `Could not ${verb} ${entry.command}`, body: String(error?.message ?? error), level: "error" });
      } finally {
        delete this.busy[entry.label];
        this.poll(cx);
        cx.notify();
      }
    });
  }

  start(entry, cx) {
    const from = this.source();
    if (!from) {
      notify({ title: "Focus a terminal to start a dev server below it", level: "info" });
      return;
    }
    this.act(entry, "Starting…", "start", (dir, cx) => this.launch(from, entry, dir, cx), cx);
  }

  /** Types the command again into a watcher pane whose server stopped. */
  resume(entry, w, cx) {
    this.act(entry, "Starting…", "start", async (dir, cx) => {
      // The scrollback holds the old run's URL, so only the shell state ends a pending resume.
      if (await this.send(cx, w.terminal, `cd ${shellQuote(dir)} && ${entry.command}`, entry, "start", false)) return;
      // Wait up to 3 s for the server's process to take over, so the next poll does not see the idle shell.
      for (let i = 0; i < 30; i++) {
        const info = await this.call(cx, ["get", w.terminal, "--json"], READ_MS).catch(() => null);
        if (info?.code === 0 && !shellIdle(parseJson(info.stdout))) break;
        await cx.sleep(100);
      }
      this.live[w.terminal] = { ...this.live[w.terminal], health: "starting", since: Date.now() };
    }, cx);
  }

  restart(entry, w, cx) {
    // The old pane closes, so the new one splits a sibling in its tab.
    const from = panes().find((p) => p.tab === w.tab && p.terminal && p.pane !== w.pane) ?? this.source();
    if (!from || from.pane === w.pane) {
      notify({ title: "Focus another terminal to restart this dev server below it", level: "info" });
      return;
    }
    this.act(entry, "Restarting…", "restart", async (dir, cx) => {
      run("pane.close", { pane: w.pane });
      await cx.sleep(1000); // the port frees up
      await this.launch(from, entry, dir, cx, "restart");
    }, cx);
  }

  render(cx) {
    if (this.modSwitch.off) return div();
    if (this.overlay) return this.renderOverlay();
    const proj = this.proj;
    if (!proj) return div();
    const t = theme();
    const narrow = sidebarNarrow(layout());
    const hover = (s) => s.bg(t.hover).text_color(t.foreground);
    const single = proj.entries.length === 1;

    const rows = proj.entries.map((entry, i) => {
      const w = this.paneFor(entry);
      const live = w ? this.live[w.terminal] : null;
      const busy = this.busy[entry.label] ?? (this.pendingSend[entry.label] ? "Waiting for the terminal…" : null);
      // A watcher pane whose shell is back at its prompt is stopped: Start types the command into it again.
      const on = Boolean(w) && live?.health !== "stopped";
      const health = live?.health ?? "starting";
      const dot = on && !busy ? div().id(`dev-dot-${i}`).size(7).flex_none().rounded_full().bg(healthColor(t, health)).tooltip(healthTip(health)) : null;
      const text = busy ?? `${on ? "Stop" : "Start"} ${entry.command}`;
      const toggle = h_flex().id(`dev-toggle-${i}`).h(28).items_center().rounded(7)
        .text_color(t.muted).hover(hover).cursor_pointer()
        .tooltip(`${text} · ${proj.dir}`)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          if (this.busy[entry.label] || this.pendingSend[entry.label]) return;
          if (on) run("pane.close", { pane: w.pane });
          else if (w) this.resume(entry, w, cx);
          else this.start(entry, cx);
        })
        .child(svg(this.icon(on ? "square" : "play")).size(15).flex_none());
      if (narrow) {
        return h_flex().h(28).justify_center()
          .child(toggle.relative().w(28).justify_center()
            .when(Boolean(dot), (el) => el.child(dot.absolute().top(3).right(3).size(6))));
      }
      const small = (id, icon, tip, action, label) => h_flex().id(`${id}-${i}`).h(26).when(Boolean(label), (el) => el.px(7)).when(!label, (el) => el.w(26))
        .gap(5).flex_none().items_center().justify_center().rounded(7)
        .text_color(t.dim).hover(hover).cursor_pointer().tooltip(tip)
        .on_mouse_down("left", stop).on_click(action)
        .child(svg(this.icon(icon)).size(14))
        .when(Boolean(label), (el) => el.child(div().text_size(12).child(label)));
      const port = live?.url?.match(/:(\d+)/)?.[1] ?? null;
      return h_flex().h(28).gap(2).items_center()
        .child(toggle.flex_1().min_w(0).px(8).gap(9)
          .child(div().flex_1().min_w(0).truncate().child(text))
          .when(Boolean(dot), (el) => el.child(dot))
          .when(!on && !busy && single, (el) => el.child(div().flex_none().text_color(t.dim).text_size(12).child(entry.label.slice(7)))))
        .when(on && !busy, (el) => el.child(small("dev-restart", "refresh-cw", "Restart", (_e, cx) => this.restart(entry, w, cx))))
        .when(on && Boolean(live?.url), (el) => el.child(small("dev-open", "external-link", `Open ${live.url}`, (_e, cx) => openInBrowser(cx, live.url), port)));
    });

    return v_flex().size_full().min_h(0).overflow_hidden().border_t(1).border_color(t.border)
      .px(narrow ? 0 : 8).pt(6).gap(2).text_size(12.5).children(rows);
  }

  // ---- the "Open dev URL…" overlay ----

  initOverlay(cx) {
    this.items = null; // null while reading
    if (checking()) {
      this.items = [];
      return;
    }
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const all = spaces();
      const spaceOf = (p) => all.find((s) => (s.tabs ?? []).some((tab) => tab.id === p.tab));
      // A server on another machine answers on that machine's localhost, not this one's.
      const local = localWatchPanes(panes(), all);
      const fresh = {};
      const found = await Promise.all(local.map(async (p) => {
        let url = null;
        try {
          const r = await this.call(cx, ["read", p.terminal, "--lines", READ_LINES], READ_MS);
          url = r.code === 0 ? findUrl(stripAnsi(r.stdout)) : null;
        } catch {
          // Use the stored URL.
        }
        if (url) fresh[p.terminal] = url;
        url ??= storedUrl(p.terminal);
        // A URL whose port does not answer is a server that stopped or has not started.
        return url && (await answers(url)) ? { name: p.name.slice(7), space: spaceOf(p)?.name ?? "", url } : null;
      }));
      storeUrls(fresh);
      this.items = found.filter(Boolean);
      if (this.items.length === 1) {
        this.open(this.items[0].url, cx);
        return;
      }
      cx.notify();
    });
  }

  open(url, cx) {
    openInBrowser(cx, url);
    closeOverlay(this.overlay);
  }

  renderOverlay() {
    const t = theme();
    const note = (text) => div().text_color(t.dim).child(text);
    const body = this.items === null ? [note("Looking for running dev servers…")]
      : this.items.length === 0 ? [note("No running dev server has printed a local URL.")]
      : this.items.map((it, i) => h_flex().id(`dev-url-${i}`).h(32).px(10).gap(10).items_center().rounded(7).cursor_pointer()
        .text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop).on_click((_e, cx) => this.open(it.url, cx))
        .child(div().flex_1().min_w(0).truncate().child(it.name))
        .when(it.space !== "" && it.space !== it.name, (el) => el.child(div().flex_none().text_color(t.dim).text_size(12).child(it.space)))
        .child(div().flex_none().text_color(t.muted).text_size(12).child(it.url.replace(/^https?:\/\//, ""))));
    return v_flex().id("dev-urls").size_full().p(12).gap(4).text_size(13).overflow_y_scrollbar()
      .child(div().text_color(t.muted).text_size(12).pb(6).child("Open dev URL"))
      .children(body);
  }
}
