// Opens the `argus-browser` viewer beside an agent that starts a Playwright
// browser. The toolbar runs it because the toolbar is always in the layout. No
// Herdr imports: the toolbar passes the Herdr functions in, so Node can test it.

import { BROWSER_MOD, agentOf, agentPanes, isGuid, ownerArgs, parseDescriptor, parseOwners, parseProgram, registryDir, viewerArgv, viewerPanes } from "./browser-registry.js";
import { focusBack } from "./markdown-target.js";

/** Shared state: the browsers that already got a pane, so a closed pane stays closed. */
export const SEEN_KEY = "argus-browser.seen";
const SEEN_MAX = 100;
export const SETTLE_MS = 300;
/** The wait between looks when the folder cannot be watched, for example before Playwright makes it. */
export const POLL_MS = 15_000;
const EXEC = { timeout: 10_000 };
const NAME = "Browser";

/** The shown tab, or null while a zoomed pane fills it. */
export function shownTab(spaces, panes) {
  const tab = spaces.find((space) => space.active)?.tabs.find((candidate) => candidate.active)?.id ?? null;
  return panes.some((pane) => pane.tab === tab && pane.zoomed) ? null : tab;
}

/** @param {Record<string, any>} host The Herdr functions. */
export function createBrowserWatch(host) {
  let run = 0;
  let on = false;
  let watch = null;
  let opening = false;
  let shownKey = null;
  // Browsers that need no more reads: ended, not Chromium, or not of an agent in a pane.
  const handled = new Set();
  /** Browsers whose agent is not on screen yet, by guid. */
  const waiting = new Map();

  const seen = () => {
    const value = host.shared(SEEN_KEY);
    return Array.isArray(value) ? value : [];
  };
  /** The output of a command, or null when it could not run or took too long. */
  const text = async (command, args) => {
    try {
      return (await host.exec(command, args, EXEC)).stdout ?? "";
    } catch {
      return null;
    }
  };

  /** Finds the new browsers and the agent of each one. */
  async function look(dir, mine) {
    const folder = `${host.appHome()}/mods`;
    const names = ((await text("ls", ["-1", dir])) ?? "").split("\n").filter((name) => isGuid(name) && !handled.has(name) && !waiting.has(name) && !seen().includes(name));
    if (names.length === 0) return;
    // The toolbar can be installed without the viewer.
    if ((await host.readTextFile(`${folder}/${BROWSER_MOD}/view.mjs`).catch(() => null)) === null) return;
    const found = [];
    for (const name of names) {
      const parsed = parseDescriptor(await host.readTextFile(`${dir}/${name}`).catch(() => null));
      if (parsed === null) handled.add(name);
      else if (parsed !== "partial") found.push(parsed);
    }
    if (found.length === 0) return;
    const sockets = await text("lsof", ownerArgs(found.map((entry) => entry.endpoint)));
    const tree = await text("ps", ["-A", "-o", "pid=,ppid="]);
    // Without both answers nothing is known about these browsers; the next look asks again.
    if (sockets === null || !tree) return;
    const owners = parseOwners(sockets);
    for (const { guid, endpoint } of found) {
      const owner = owners.get(endpoint);
      const agent = owner === undefined ? null : agentOf(tree, owner, agentPanes(host.terminals(), host.panes()));
      // The Node that runs Playwright also runs the viewer, so no PATH lookup is needed.
      const node = agent && parseProgram(await text("lsof", ["-a", "-p", String(owner), "-d", "txt", "-Fn"]));
      if (mine !== run) return;
      if (node) waiting.set(guid, { address: agent.address, pid: agent.pid, node, folder });
      else handled.add(guid);
    }
  }

  /** Opens a viewer for each waiting browser whose agent is in the shown tab. */
  function openShown() {
    const opened = [];
    for (const [guid, entry] of [...waiting]) {
      const panes = host.panes();
      const terminals = host.terminals();
      const agent = agentPanes(terminals, panes).find(({ address, pid }) => address === entry.address && pid === entry.pid);
      if (!agent) {
        waiting.delete(guid);
        handled.add(guid);
        continue;
      }
      // An open viewer moves to the agent's next browser by itself.
      const has = opened.includes(agent.address) || viewerPanes(terminals, panes).some((viewer) => viewer.agent === agent.address && viewer.pid === agent.pid);
      if (!has && agent.tab !== shownTab(host.spaces(), panes)) continue;
      waiting.delete(guid);
      host.setShared(SEEN_KEY, [...seen().filter((other) => other !== guid), guid].slice(-SEEN_MAX));
      if (has) continue;
      opened.push(agent.address);
      const focus = focusBack(host.focused());
      host.run("pane.split", { pane: agent.pane, direction: "right", argv: viewerArgv(entry.node, entry.folder, agent, guid) });
      if (focus) host.run("pane.focus", focus);
    }
    return opened;
  }

  /** Names the new panes once Herdr lists them. */
  async function nameViewers(cx, addresses) {
    const left = new Set(addresses);
    for (let tries = 0; left.size > 0 && tries < 10; tries++) {
      await cx.sleep(SETTLE_MS);
      for (const viewer of viewerPanes(host.terminals(), host.panes())) {
        if (left.delete(viewer.agent)) host.run("pane.rename", { pane: viewer.pane, name: NAME });
      }
    }
  }

  async function follow(cx, dir, mine) {
    await cx.sleep(0);
    while (mine === run) {
      // The watch starts before the look, so a browser that starts during the look is not missed.
      try {
        watch = host.watchFolder(dir);
      } catch {
        watch = null;
      }
      const pending = watch?.catch(() => []);
      await look(dir, mine);
      if (mine !== run) return;
      await nameViewers(cx, openShown());
      const paths = pending ? await pending : [];
      if (mine !== run) return;
      await cx.sleep(paths.length > 0 ? SETTLE_MS : POLL_MS);
    }
  }

  function stop() {
    run++;
    on = false;
    watch?.cancel();
    watch = null;
    waiting.clear();
  }

  return {
    /** Starts or stops with the mod's switch. */
    set(cx, enabled) {
      if (enabled === on || host.checking()) return;
      if (!enabled) {
        stop();
        return;
      }
      const dir = registryDir(host.window()?.platform, host.home());
      if (!dir) return;
      on = true;
      const mine = ++run;
      cx.spawn((cx) => follow(cx, dir, mine));
    },
    closeViewers() {
      for (const viewer of viewerPanes(host.terminals(), host.panes())) host.run("pane.close", { pane: viewer.pane });
    },
    /** Called from render: a change of the shown tab opens the viewers that waited for it. */
    shown(cx) {
      if (!on || host.checking()) return;
      const key = shownTab(host.spaces(), host.panes());
      if (key === shownKey) return;
      shownKey = key;
      if (waiting.size === 0 || opening) return;
      opening = true;
      cx.spawn(async (cx) => {
        await cx.sleep(0);
        opening = false;
        await nameViewers(cx, openShown());
      });
    },
    stop,
  };
}
