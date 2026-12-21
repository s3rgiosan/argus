// The snooze hook of an agents list: an agent snoozed on the Argus agents board shows as idle
// until its snooze ends. While argus-agents is turned off, the list shows Herdr's states.

import { shared } from "herdr";
import { HOLDS_KEY, TRACK_KEY, snoozedAgents } from "./agent-holds.js";
import { DISABLED_KEY, isModOff } from "./mod-switch.js";

/**
 * `agents()` with the snoozed agents shown as idle. Reads shared state only, so render may call it.
 * @template {{address: string, status: string}} A
 * @param {A[]} list
 * @returns {A[]}
 */
export function argusSnoozed(list) {
  if (isModOff(shared(DISABLED_KEY), "argus-agents")) return list;
  return snoozedAgents(list, shared(TRACK_KEY), shared(HOLDS_KEY), Date.now());
}
