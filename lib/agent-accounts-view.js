// Finds the Claude Code account of each agent for an agents list, so the list can show the
// `programs.json` entry that `agents.accounts` in argus.json names for that account.

import { terminals, exec, readTextFile, appHome, home, knownAgents, checking, shared, setShared } from "herdr";
import { agentAccounts } from "./argus-file.js";
import { accountCache, accountProgram, configDirOf, readAccountCache } from "./agent-accounts.js";

/** How often the list looks for new agents and reads argus.json again (ms). */
const TICK = 5000;
const PS_TIMEOUT = 5000;
/** Shared-state key with the lookups of every agents list, so a new list starts with them. */
const CACHE_KEY = "argus.agentAccounts";

/**
 * Sets up the account lookup on an agents list view. Every 5 s, a timer reads argus.json and
 * runs `ps` once for each Claude Code process it has not seen. The view starts with the lookups
 * that any agents list shared, and skips `ps` for a pid that one of them already read. Render
 * reads the results with `argusProgram` and never runs a command.
 * @param {object} view
 * @param {object} cx
 */
export function argusAccountsInit(view, cx) {
  view.argusAccounts = Object.create(null);
  view.argusKnown = [];
  // Address to account folder, and address to the pid that folder came from.
  view.argusFolder = new Map();
  view.argusPid = new Map();
  view.argusText = null;
  view.argusBusy = false;
  const cache = readAccountCache(shared(CACHE_KEY));
  if (cache) {
    // argusText stays null, so the first refresh reads knownAgents() again: programs.json may
    // have changed since another list wrote the cache.
    const read = agentAccounts(cache.text, home());
    view.argusAccounts = read.error === null ? read.accounts : Object.create(null);
    view.argusKnown = cache.known;
    for (const [address, { pid, folder }] of Object.entries(cache.agents)) {
      view.argusFolder.set(address, folder);
      view.argusPid.set(address, pid);
    }
  }
  if (checking()) return;
  const look = (cx) => {
    if (view.argusBusy) return;
    view.argusBusy = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        if (await refresh(view)) {
          share(view);
          cx.notify();
        }
      } finally {
        view.argusBusy = false;
      }
    });
  };
  look(cx);
  cx.timer.every(TICK, (cx) => look(cx));
}

/**
 * The program that an agents list shows for `agent`: its account's entry when one is mapped,
 * else Herdr's.
 * @param {object} view
 * @param {{address: string, program: object|null}} agent
 * @returns {object|null}
 */
export function argusProgram(view, agent) {
  // A call from outside the list view (no `this`) shows Herdr's icon.
  if (!view?.argusFolder) return agent.program;
  return accountProgram(agent.program, view.argusFolder.get(agent.address), view.argusAccounts, view.argusKnown);
}

/** Reads argus.json, then the account of each new Claude Code process. True when something changed. */
async function refresh(view) {
  let changed = false;
  let text = view.argusText;
  try {
    text = await readTextFile(`${appHome()}/argus.json`);
  } catch {
    // A failed read keeps the accounts of the last good read.
  }
  if (text !== view.argusText) {
    view.argusText = text;
    const read = agentAccounts(text, home());
    view.argusAccounts = read.error === null ? read.accounts : Object.create(null);
    try {
      view.argusKnown = await knownAgents();
    } catch {
      view.argusKnown = [];
    }
    changed = true;
  }
  const cached = readAccountCache(shared(CACHE_KEY))?.agents ?? {};
  const live = new Set();
  for (const terminal of terminals()) {
    const pid = terminal?.foreground?.pid;
    if (terminal?.state !== "live" || terminal.program?.key !== "claude" || !Number.isInteger(pid)) continue;
    live.add(terminal.address);
    if (view.argusPid.get(terminal.address) === pid) continue;
    const hit = cached[terminal.address];
    const folder = hit?.pid === pid ? hit.folder : await folderOf(pid);
    if (folder === null) continue;
    view.argusPid.set(terminal.address, pid);
    if (view.argusFolder.get(terminal.address) !== folder) {
      view.argusFolder.set(terminal.address, folder);
      changed = true;
    }
  }
  for (const address of [...view.argusFolder.keys()]) {
    if (live.has(address)) continue;
    view.argusFolder.delete(address);
    view.argusPid.delete(address);
    changed = true;
  }
  return changed;
}

/** The account folder of a process from `ps`, or null when `ps` fails. */
async function folderOf(pid) {
  try {
    const reply = await exec("ps", ["eww", "-o", "command=", "-p", String(pid)], { timeout: PS_TIMEOUT });
    return reply.code === 0 ? configDirOf(reply.stdout, home()) : null;
  } catch {
    return null;
  }
}

/** Writes the view's lookups to shared state when they differ from what is there. */
function share(view) {
  const next = accountCache(view.argusText, view.argusKnown, view.argusFolder, view.argusPid);
  if (JSON.stringify(shared(CACHE_KEY)) !== JSON.stringify(next)) setShared(CACHE_KEY, next);
}
