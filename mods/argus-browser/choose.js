// Which shared browser the viewer shows.

import { agentOf, parseOwners } from "./browser-registry.js";

/**
 * The browser to show: `asked` when the agent runs it, else the agent's newest one.
 * `others` are the browsers that ended or that belong to another agent.
 * @param {{guid: string, endpoint: string, time: number}[]} found
 * @param {string} sockets The output of `lsof` with `ownerArgs`.
 * @param {string} tree The output of `ps -A -o pid=,ppid=`.
 * @param {number} agentPid
 * @param {string} [asked]
 */
export function chooseBrowser(found, sockets, tree, agentPid, asked) {
  const owners = parseOwners(sockets);
  const isMine = ({ endpoint }) => owners.has(endpoint) && agentOf(tree, owners.get(endpoint), [{ pid: agentPid }]) !== null;
  const mine = found.filter(isMine).sort((a, b) => b.time - a.time);
  return {
    next: mine.find((entry) => entry.guid === asked) ?? mine[0] ?? null,
    others: found.filter((entry) => !mine.includes(entry)).map((entry) => entry.guid),
  };
}
