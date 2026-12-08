// The agents board without Herdr imports, so Node can test it: what each
// agent needs (waiting, failed, finished, working, idle), the tracker that
// remembers it, snooze holds, and the board's sections and labels.

import { duration } from "./duration.js";

export { duration };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Tracker entries of agents that are gone are dropped this long after the agent was last seen. */
export const KEEP_GONE_MS = 7 * DAY;

/**
 * An entry's `seen` time moves only when it is older than this, so a steady
 * agent causes one tracker write an hour and not one a tick. A gone agent is
 * dropped up to this much later than `KEEP_GONE_MS`.
 */
const SEEN_STEP_MS = HOUR;

/** A finished row older than this moves from Finished to the Older fold. */
export const OLDER_MS = HOUR;

/** The categories the tracker stores. */
const KINDS = new Set(["waiting", "failed", "finished", "working", "idle"]);

/** The hour a "Tomorrow morning" snooze ends (today when it is earlier than this hour). */
const MORNING_HOUR = 9;

/** The snooze choices, in menu order. */
export const SNOOZES = [
  { id: "hour", label: "1 hour" },
  { id: "hours", label: "3 hours" },
  { id: "tomorrow", label: "Tomorrow morning" },
  { id: "change", label: "Until it changes" },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Drops what an agent puts before its title, as Herdr's agents list does: a
 * status glyph or spinner and the separator after it, a "[ ! ] " or "[ . ] "
 * mark, and the status marks ✋ and ⏳. A title that starts with a bracket, a
 * quote or another emoji keeps it.
 *
 * @param {unknown} title
 */
export function cleanTitle(title) {
  const text = typeof title === "string" ? title : "";
  return text
    .replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "")
    .trim();
}

/**
 * The board's rows from Herdr's live data. Every agent gets a row first. Then
 * a live terminal without a pane gets a row when a listed agent is above it,
 * at any depth. It also gets a row when its raw status is "error" and its
 * `herdr.space` label names a Herdr space. A sub-agent row, kept or paneless,
 * has `nested` set to the address of the top-most listed agent above it
 * (`topAgent`), so a sub-agent of a sub-agent is a kid of the top agent. An
 * agent whose parents form a loop is not nested. Nested rows follow the order
 * of `terminals()`.
 *
 * @param {object[]} agents `agents()`
 * @param {object[]} terminals `terminals()`
 * @param {{ id: string, name: string }[]} spaces `spaces()`
 */
export function boardItems(agents, terminals, spaces) {
  const raw = new Map();
  const order = new Map();
  for (const terminal of terminals ?? []) {
    if (typeof terminal?.address !== "string") continue;
    raw.set(terminal.address, terminal);
    order.set(terminal.address, order.size);
  }
  const rows = [];
  const listed = new Map();
  for (const a of agents ?? []) {
    const terminal = raw.get(a.address);
    const tab = typeof a.tab_name === "string" ? a.tab_name : "";
    const auto = tab === "" || /^\d+$/.test(tab);
    const detail = auto ? cleanTitle(a.title) || a.program?.name || "" : tab;
    const row = {
      address: a.address,
      pane: a.pane,
      peek: false,
      space: a.space_name ?? "",
      detail,
      program: a.program ?? null,
      app: typeof a.app === "string" ? a.app : null,
      pinned: Boolean(a.pinned),
      focused: Boolean(a.focused),
      status: a.status,
      raw: rawWord(terminal),
      turn: turnOf(terminal),
      nested: null,
    };
    rows.push(row);
    listed.set(a.address, row);
  }
  const tops = new Map(rows.map((row) => [row.address, topAgent(row.address, raw, listed)]));
  for (const row of rows) row.nested = tops.get(row.address);
  const spaceNames = new Map((spaces ?? []).map((s) => [s.id, s.name]));
  for (const terminal of terminals ?? []) {
    if (terminal?.state !== "live" || listed.has(terminal.address)) continue;
    const top = topAgent(terminal.address, raw, listed);
    const parent = top === null ? undefined : listed.get(top);
    if (parent) {
      rows.push({
        address: terminal.address,
        pane: null,
        peek: true,
        space: parent.space,
        detail: terminal.name || terminal.pane_name || cleanTitle(terminal.title) || terminal.program?.name || terminal.address,
        program: terminal.program ?? null,
        app: null,
        pinned: false,
        focused: false,
        status: subStatus(terminal.status),
        raw: rawWord(terminal),
        turn: turnOf(terminal),
        nested: top,
      });
      continue;
    }
    const space = spaceNames.get(terminal.labels?.["herdr.space"]);
    if (terminal.status !== "error" || typeof space !== "string") continue;
    rows.push({
      address: terminal.address,
      pane: null,
      peek: true,
      space,
      detail: terminal.name || terminal.template || terminal.program?.name || terminal.address,
      program: terminal.program ?? null,
      app: null,
      pinned: false,
      focused: false,
      status: "idle",
      raw: "error",
      turn: turnOf(terminal),
      nested: null,
    });
  }
  return nestedInOrder(rows, order);
}

/**
 * The top-most listed agent above `address`, through any terminals between
 * them, or null when no listed agent is above it or when its parents form a
 * loop. A sub-agent of a sub-agent is then a kid of the top agent, so the
 * board shows one level of kids.
 *
 * @param {string} address
 * @param {Map<string, { parent?: string }>} raw The terminals by address.
 * @param {Map<string, object>} listed The agent rows by address.
 * @returns {string | null}
 */
function topAgent(address, raw, listed) {
  const seen = new Set([address]);
  let top = null;
  let at = raw.get(address)?.parent;
  while (typeof at === "string") {
    if (seen.has(at)) return null;
    seen.add(at);
    if (listed.has(at)) top = at;
    at = raw.get(at)?.parent;
  }
  return top;
}

/** The status of a paneless sub-agent from its raw word. */
function subStatus(word) {
  switch (word) {
    case "blocked":
      return "blocked";
    case "working":
      return "working";
    default:
      return "idle";
  }
}

/** `rows` with the nested rows sorted by `order` and put back into the nested rows' places. */
function nestedInOrder(rows, order) {
  const rank = (row) => order.get(row.address) ?? Infinity;
  const sorted = rows.filter((row) => row.nested !== null).sort((x, y) => rank(x) - rank(y));
  let next = 0;
  return rows.map((row) => (row.nested === null ? row : sorted[next++]));
}

function rawWord(terminal) {
  return typeof terminal?.status === "string" ? terminal.status : null;
}

function turnOf(terminal) {
  const turn = terminal?.turn;
  return typeof turn === "number" && Number.isFinite(turn) ? turn : null;
}

/**
 * The category of an agent now, from its status, its raw terminal word and
 * the tracker's last entry. Idle after work, or after its turn count went
 * up, is finished. A finish while the agent's pane is the focused pane (the
 * person watched it) is idle: `row.focused` is read at the moment of the
 * change, and a finished entry stays finished after a later focus.
 */
function kindOf(row, prev) {
  if (row.raw === "error") return "failed";
  switch (row.status) {
    case "blocked":
      return "waiting";
    case "working":
      return "working";
    case "done":
      // Herdr says "done" only when you were not looking, also when another app is in front.
      return "finished";
    case "idle": {
      if (prev?.s === "working" || turnWentUp(row, prev)) return row.focused ? "idle" : "finished";
      if (prev?.s === "finished") return "finished";
      return "idle";
    }
    default:
      return "idle";
  }
}

function turnWentUp(row, prev) {
  return Boolean(prev) && row.turn !== null && typeof prev.turn === "number" && row.turn > prev.turn;
}

/**
 * The tracker after one look at `rows`. An entry is `{ s, at, gen, turn, seen? }`:
 * `s` the category, `at` when it last changed, `gen` a count of changes,
 * `turn` the terminal's turn count and `seen` when the agent was last seen
 * (kept to the hour; `at` when absent). An entry of a missing agent is
 * dropped `KEEP_GONE_MS` after it was last seen. A raised turn outside working counts as
 * a change too, because a whole working phase came and went.
 *
 * @param {Record<string, object>} track
 * @param {{ address: string, status: string, raw: string | null, turn: number | null, focused?: boolean }[]} rows
 * @param {number} now
 * @returns {{ track: Record<string, object>, changed: boolean }}
 */
export function advance(track, rows, now) {
  let changed = false;
  const next = { ...track };
  const seen = new Set();
  for (const row of rows) {
    seen.add(row.address);
    const prev = track[row.address];
    const s = kindOf(row, prev);
    if (!prev) {
      next[row.address] = { s, at: now, gen: 0, turn: row.turn };
      changed = true;
    } else if (prev.s !== s || (s !== "working" && turnWentUp(row, prev))) {
      next[row.address] = { s, at: now, gen: prev.gen + 1, turn: row.turn };
      changed = true;
    } else {
      const turnMoved = row.turn !== null && row.turn !== prev.turn;
      if (turnMoved || now - (prev.seen ?? prev.at) >= SEEN_STEP_MS) {
        next[row.address] = { ...prev, turn: turnMoved ? row.turn : prev.turn, seen: now };
        changed = true;
      }
    }
  }
  for (const [address, entry] of Object.entries(track)) {
    if (seen.has(address) || now - (entry.seen ?? entry.at) <= KEEP_GONE_MS) continue;
    delete next[address];
    changed = true;
  }
  return changed ? { track: next, changed } : { track, changed };
}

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

/**
 * When a snooze ends: a time in ms, null for "until the agent changes", or
 * undefined for an unknown choice.
 *
 * @param {string} id One of `SNOOZES`.
 * @param {number} now
 */
export function snoozeUntil(id, now) {
  switch (id) {
    case "hour":
      return now + HOUR;
    case "hours":
      return now + 3 * HOUR;
    case "tomorrow": {
      const date = new Date(now);
      if (date.getHours() >= MORNING_HOUR) date.setDate(date.getDate() + 1);
      date.setHours(MORNING_HOUR, 0, 0, 0);
      return date.getTime();
    }
    case "change":
      return null;
    default:
      return undefined;
  }
}

/** True while `hold` covers the agent: same change count and its time not past. */
export function holdActive(hold, entry, now) {
  if (!hold || !entry || hold.gen !== entry.gen) return false;
  return hold.until === null || hold.until > now;
}

/**
 * The holds with a new snooze for `address`, or null when the agent has no
 * tracker entry or the choice is unknown.
 */
export function snoozeHold(holds, track, address, id, now) {
  const entry = track[address];
  const until = snoozeUntil(id, now);
  if (!entry || until === undefined) return null;
  return { ...holds, [address]: { until, gen: entry.gen } };
}

/** The holds without `address`, or null when it has none. */
export function reopenHold(holds, address) {
  if (!Object.prototype.hasOwnProperty.call(holds, address)) return null;
  const next = { ...holds };
  delete next[address];
  return next;
}

/** The holds without the ones that ended (time past, agent changed or gone). */
export function pruneHolds(holds, track, now) {
  const next = {};
  let changed = false;
  for (const [address, hold] of Object.entries(holds)) {
    if (holdActive(hold, track[address], now)) next[address] = hold;
    else changed = true;
  }
  return changed ? { holds: next, changed } : { holds, changed };
}

const isClaude = (row) => row?.app === "claude-code" || row?.program?.key === "claude";

/**
 * The board's sections. Each row gets `kind`, `since` (when its state
 * started) and, when snoozed, `until`. Sections list pinned rows first, then
 * the newest change first. Each row also gets `closes`, the `{ address, pane }`
 * that its close button ends: the sub-agent that raised or snoozes the row,
 * else the row's own agent. `finished` holds the finished rows that are not
 * older than `OLDER_MS`; `older` holds the rest. A snoozed row goes to
 * `snoozed`, whatever its age. Working and idle rows take no snooze.
 *
 * A nested row has no row of its own. It is a kid of its parent: `kids` lists
 * `{ address, name, word }`. A kid with a hold raises no parent. A parent that
 * is not waiting takes its first waiting kid. A parent that is not waiting or
 * failed then takes its first failed kid. The row then shows the kid's `kind`
 * and `since`, and `urgent` names the kid. `read` is the address whose screen
 * the card shows, and `claude` tells if that agent is Claude Code.
 *
 * When no kid raised the row, a kid that a hold keeps from a raise puts the
 * row in `snoozed` with that kid's `kind`, `since` and `until`. Else the
 * parent's own hold snoozes the row. A snoozed row gets `held`, the address
 * of the hold that snoozes it.
 */
export function buildSections(rows, track, holds, now) {
  const sections = { waiting: [], failed: [], finished: [], working: [], idle: [], older: [], snoozed: [] };
  const byAddress = new Map(rows.map((row) => [row.address, row]));
  const kidsOf = new Map();
  for (const row of rows) {
    if (row.nested === null || row.nested === undefined) continue;
    if (!kidsOf.has(row.nested)) kidsOf.set(row.nested, []);
    kidsOf.get(row.nested).push(row);
  }
  for (const row of rows) {
    if (row.nested !== null && row.nested !== undefined) continue;
    const entry = track[row.address];
    if (!entry) continue;
    const kids = kidsOf.get(row.address) ?? [];
    const words = kids.map((kid) => {
      const kind = track[kid.address]?.s;
      return { address: kid.address, name: kid.detail, word: kind === "finished" ? "done" : (kind ?? "idle") };
    });
    let kind = entry.s;
    let since = entry.at;
    let urgent = null;
    let heldKid = null;
    if (kind !== "waiting") {
      // The first kid in state `want` whose hold is active (`held`) or not.
      const pick = (want, held) =>
        kids.find((kid) => {
          const kidEntry = track[kid.address];
          return kidEntry?.s === want && holdActive(holds[kid.address], kidEntry, now) === held;
        });
      const first = (held) => pick("waiting", held) ?? (kind === "failed" ? undefined : pick("failed", held));
      const kid = first(false);
      if (kid) urgent = { address: kid.address, pane: kid.pane ?? null, peek: Boolean(kid.peek) };
      else heldKid = first(true) ?? null;
      const shownKid = kid ?? heldKid;
      if (shownKid) {
        const kidEntry = track[shownKid.address];
        kind = kidEntry.s;
        since = kidEntry.at;
      }
    }
    const read = urgent?.address ?? row.address;
    // Close ends the sub-agent that the row shows, else the row's own agent.
    const target = urgent ?? heldKid ?? row;
    const closes = { address: target.address, pane: target.pane ?? null };
    const shown = { ...row, kind, since, kids: words, urgent, read, closes, claude: isClaude(byAddress.get(read)) };
    if (heldKid) {
      sections.snoozed.push({ ...shown, until: holds[heldKid.address].until, held: heldKid.address });
      continue;
    }
    if (kind === "working" || kind === "idle") {
      sections[kind].push(shown);
      continue;
    }
    const hold = holds[row.address];
    if (urgent === null && holdActive(hold, entry, now)) sections.snoozed.push({ ...shown, until: hold.until, held: row.address });
    else if (kind === "finished" && now - since > OLDER_MS) sections.older.push(shown);
    else sections[kind].push(shown);
  }
  const order = (x, y) => Number(y.pinned) - Number(x.pinned) || y.since - x.since;
  for (const list of Object.values(sections)) list.sort(order);
  return sections;
}

const pad = (n) => String(n).padStart(2, "0");

/** The wake time: "18:00" today, "Mon 09:00" on another day, or null for no time. */
export function wakeLabel(until, now) {
  if (until === null) return null;
  const date = new Date(until);
  const today = new Date(now);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
  return sameDay ? clock : `${WEEKDAYS[date.getDay()]} ${clock}`;
}

/** "Until 18:00", "Until Mon 09:00", or "Until it changes". */
export function untilLabel(until, now) {
  const wake = wakeLabel(until, now);
  return wake === null ? "Until it changes" : `Until ${wake}`;
}

/**
 * The state pill of a card: "Waiting 4m", "Failed 2m" or "18m ago". A
 * snoozed row shows the end of its snooze, and another kind shows the time.
 *
 * @param {{ kind: string, since: number, until?: number | null }} row
 * @param {number} now
 */
export function stateLabel(row, now) {
  if (row.until !== undefined) return untilLabel(row.until, now);
  const time = duration(now - row.since);
  switch (row.kind) {
    case "waiting":
      return `Waiting ${time}`;
    case "failed":
      return `Failed ${time}`;
    case "finished":
      return `${time} ago`;
    default:
      return time;
  }
}

/**
 * The text on the right of the header: "2 working · waited on you 38m",
 * with only the parts that apply. It is empty when no part applies.
 *
 * @param {number} working The number of working rows.
 * @param {number} waited The wait total in ms.
 */
export function boardSummary(working, waited) {
  const parts = [];
  if (working > 0) parts.push(`${working} working`);
  if (waited > 0) parts.push(`waited on you ${duration(waited)}`);
  return parts.join(" · ");
}

/**
 * The address that the snooze or reopen button of a row acts on. A snoozed
 * row gives `held`, the address of its hold, so Reopen removes that hold. A
 * raised row gives the address of its urgent sub-agent, so the snooze is for
 * the sub-agent. Another row gives its own address.
 *
 * @param {{ address: string, urgent?: { address: string } | null, until?: number | null, held?: string }} row
 */
export function holdTarget(row) {
  if (row.until !== undefined) return row.held ?? row.address;
  return row.urgent?.address ?? row.address;
}

/**
 * The Herdr command that the close button of a row runs, for `closes` (from
 * `buildSections`): the sub-agent that raised or snoozes the row, else the
 * row's own agent. `pane.close` closes an agent in a pane and ends its
 * terminal; `terminal.kill` ends a terminal without a pane. Both end the
 * agent's dependent sub-agents too.
 *
 * @param {{ address: string, pane: string | null, closes?: { address: string, pane: string | null } }} row
 * @returns {{ command: string, args: object }}
 */
export function closeCommand(row) {
  const target = row.closes ?? row;
  if (typeof target.pane === "string") return { command: "pane.close", args: { pane: target.pane } };
  return { command: "terminal.kill", args: { terminal: target.address } };
}
