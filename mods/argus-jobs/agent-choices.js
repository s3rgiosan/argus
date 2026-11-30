// The agents that a mod can start: each installed agent of Herdr's program list, with Claude Code
// once per account, and the command that starts each one.

import { visibleProfiles } from "./accounts.js";
import { expandHome, tildePath } from "./paths.js";

/** @typedef {import("./accounts.js").Profile} Profile */
/**
 * @typedef {{key: string, name: string, icon: string|null, tint: boolean, agent: boolean, installed: boolean, run: string[]}} KnownAgent
 * @typedef {{id: string, label: string, argv: string[], model: boolean, icon: string|null, tint: boolean, folder: string|null}} Choice
 */

/** The agents that take `--model <name>`. Only Claude Code is checked live. */
export const MODEL_AGENTS = new Set(["claude"]);

/**
 * The agents the dialog offers: each installed agent from Herdr's `knownAgents()`,
 * with Claude Code once per shown account. An extra account starts through `env`,
 * because `exec` and `space.new` take no environment.
 *
 * An `agents.accounts` entry from `argus.json` joins a found account to a `programs.json` agent:
 * the account's tile shows that agent's icon and, when it is installed, runs its command. That
 * agent gets no tile of its own, so each account shows once. The command must pass its arguments
 * on to Claude Code, because `--model` is added after it.
 * @param {KnownAgent[]} known
 * @param {Profile[]} profiles The Claude Code profiles found on this computer.
 * @param {{names: Record<string, string>, hidden: string[]}} settings The argus-claude-usage settings, read only.
 * @param {string} home
 * @param {Record<string, {program: string}>} [mapped] The `accounts` of `agentAccounts`, by account folder.
 * @returns {Choice[]}
 */
export function agentChoices(known, profiles, settings, home, mapped = {}) {
  const usable = (agent) => agent.agent && agent.installed && Array.isArray(agent.run) && agent.run.length > 0;
  const claude = known.find((agent) => agent.key === "claude");
  // The programs.json agent of each found account, and the keys whose tile the account's tile replaces.
  const accountAgent = new Map();
  const merged = new Set();
  if (claude && usable(claude)) {
    for (const profile of profiles) {
      const key = Object.hasOwn(mapped, profile.folder) ? mapped[profile.folder].program : null;
      const entry = key === null || key === "claude" ? undefined : known.find((agent) => agent.key === key && agent.agent);
      if (!entry) continue;
      accountAgent.set(profile.folder, entry);
      merged.add(entry.key);
    }
  }
  const choices = [];
  for (const agent of known) {
    if (!usable(agent) || merged.has(agent.key)) continue;
    const base = { model: MODEL_AGENTS.has(agent.key), icon: agent.icon ?? null, tint: Boolean(agent.tint) };
    const accounts = agent.key === "claude" ? visibleProfiles(profiles, settings.hidden, home) : [];
    // Accounts found but all hidden in the Usage panel: Claude Code is left out.
    if (agent.key === "claude" && profiles.length > 0 && accounts.length === 0) continue;
    if (accounts.length === 0) {
      // Claude Code with no profile found runs as the default account.
      choices.push({ ...base, id: agent.key, label: agent.name, argv: [...agent.run], folder: agent.key === "claude" ? expandHome("~/.claude", home) : null });
      continue;
    }
    // The default profile comes first, then the others by folder.
    const sorted = [...accounts].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
    for (const profile of sorted) {
      const name = settings.names[tildePath(profile.folder, home)] ?? profile.label;
      const entry = accountAgent.get(profile.folder);
      const icon = entry ? { icon: entry.icon ?? null, tint: Boolean(entry.tint) } : {};
      let argv = profile.isDefault ? [...agent.run] : ["env", `CLAUDE_CONFIG_DIR=${profile.folder}`, ...agent.run];
      if (entry && usable(entry)) argv = [...entry.run];
      choices.push({ ...base, ...icon, id: `${agent.key}:${profile.folder}`, label: `${agent.name} · ${name}`, argv, folder: profile.folder });
    }
  }
  return choices;
}

/**
 * The command that starts the picked agent, with `--model` when the agent takes it and a model is given.
 * @param {Choice} choice
 * @param {string} model
 * @returns {string[]}
 */
export function agentArgv(choice, model) {
  const name = String(model ?? "").trim();
  return choice.model && name !== "" ? [...choice.argv, "--model", name] : [...choice.argv];
}
