// The snoozes of the Argus agents board, as kept in shared state: the tracker of each agent's
// state and the holds (snoozes) on it. The board writes them; agents lists read them.
// No Herdr imports, so Node can test it.

/** Shared state: the tracker, agent address to `{ s, at, gen, turn, seen? }`. */
export const TRACK_KEY = "argus-agents.track";
/** Shared state: the snoozes, agent address to `{ until, gen }`. */
export const HOLDS_KEY = "argus-agents.holds";

/** The categories the tracker stores. */
const KINDS = new Set(["waiting", "failed", "finished", "working", "idle"]);

const own = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const count = (value) => Number.isInteger(value) && value >= 0;

/** The tracker from shared state, with bad entries left out. */
export function normalizeTrack(value) {
  const track = {};
  if (!own(value)) return track;
  for (const [address, entry] of Object.entries(value)) {
    if (!own(entry) || !KINDS.has(entry.s) || typeof entry.at !== "number" || !count(entry.gen)) continue;
    track[address] = { s: entry.s, at: entry.at, gen: entry.gen, turn: typeof entry.turn === "number" ? entry.turn : null };
    if (typeof entry.seen === "number") track[address].seen = entry.seen;
  }
  return track;
}

/** The holds from shared state, with bad entries left out. */
export function normalizeHolds(value) {
  const holds = {};
  if (!own(value)) return holds;
  for (const [address, hold] of Object.entries(value)) {
    if (!own(hold) || !count(hold.gen)) continue;
    if (hold.until !== null && typeof hold.until !== "number") continue;
    holds[address] = { until: hold.until, gen: hold.gen };
  }
  return holds;
}

/** True while `hold` covers the agent: same change count and its time not past. */
export function holdActive(hold, entry, now) {
  if (!hold || !entry || hold.gen !== entry.gen) return false;
  return hold.until === null || hold.until > now;
}

/**
 * Whether Herdr's live `status` is still the tracked category `s`. The board moves the change
 * count only while it runs, so an agents list also checks the live status.
 * @param {string} s
 * @param {string} status Herdr's agent status.
 */
function stillTracked(s, status) {
  switch (s) {
    case "waiting":
      return status === "blocked";
    case "failed":
      return status !== "working";
    case "finished":
      return status === "done" || status === "idle";
    default:
      return false;
  }
}

/**
 * The agents with each snoozed one shown as idle, so an agents list puts it with the idle
 * agents and draws no attention mark. A snooze ends at its time, when the board counts a
 * change, or when the live status no longer matches what the board snoozed.
 * @template {{address: string, status: string}} A
 * @param {A[]} list Herdr's `agents()`.
 * @param {unknown} trackValue `shared(TRACK_KEY)`.
 * @param {unknown} holdsValue `shared(HOLDS_KEY)`.
 * @param {number} now
 * @returns {A[]} `list` itself when no agent is snoozed.
 */
export function snoozedAgents(list, trackValue, holdsValue, now) {
  const holds = normalizeHolds(holdsValue);
  if (Object.keys(holds).length === 0) return list;
  const track = normalizeTrack(trackValue);
  let changed = false;
  const out = list.map((agent) => {
    const entry = track[agent.address];
    if (agent.status === "idle" || !holdActive(holds[agent.address], entry, now) || !stillTracked(entry.s, agent.status)) return agent;
    changed = true;
    return { ...agent, status: "idle" };
  });
  return changed ? out : list;
}
