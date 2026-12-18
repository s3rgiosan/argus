// The space groups of Argus's sidebar copies (`argus-spaces`, and `argus-sheet-side`
// for Herdr's `sheet-side` sidebar): group headers that fold and take drops, the
// group order of the spaces, and the buttons that open the group popups of
// `argus-space-groups`. The copy's hooks call these functions with the object that
// holds the space rows as `view`: the sidebar instance, or the `SpaceList`.
// While `argus-space-groups` is off in `argus.json`, the hooks keep Herdr's plain list.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared, setShared, spaces, machines, openOverlay, checking, readTextFile, appHome } from "herdr";
import {
  FOLDED_KEY,
  GROUP_POPUP,
  KEY,
  MENU_WIDTH,
  ORDER_KEY,
  NAME_HEIGHT,
  NO_GROUP,
  WIDE_WIDTH,
  checklist,
  createGuard,
  groupMenu,
  groupOf,
  guardPaused,
  guardStamp,
  memberKey,
  mergeOrder,
  orderKeep,
  pruneSpaces,
  allSpacesListed,
  readOrder,
  readStore,
  restoreOver,
  sections,
  setMember,
  sortRows,
  stickyKey,
  viewportShrank,
} from "./space-groups.js";
import { menuHeight } from "./menu.js";
import { iconButton } from "./ui.js";
import { iconResolver, probeIcons } from "./icons.js";
import { DISABLED_KEY, isModOff } from "./mod-switch.js";

/** True while `argus-space-groups` is turned off in `argus.json`. */
const groupsOff = () => isModOff(shared(DISABLED_KEY), GROUP_POPUP);

/** The copy's folder when its hooks do not name one. */
const COPY = "argus-spaces";
// Herdr's icons that the copy uses; its own copies in `icons/` stand in when Herdr has none.
const HERDR_NAMES = ["folder-plus", "chevron-down", "chevron-right"];
const icon = (view, name) => iconResolver(view.argusCopy ?? COPY, view.argusFound ?? new Set())(name);
const ellipsis = (view) => `mods/${view.argusCopy ?? COPY}/icons/ellipsis.svg`;
const chevron = (view, folded) => icon(view, `chevron-${folded ? "right" : "down"}`);
// The fold id of the section for spaces without a group.
const NONE = "none";
const machineOf = (space) => space.machine ?? null;
/** How often in ms a sidebar copy saves Herdr's space order. */
const SAVE_MS = 2000;

/**
 * Sets the group state of a sidebar instance when it is missing. A hot reload
 * keeps the instance and does not run `init` again, so a copy that had no
 * groups before the reload gets its state on the first hook call.
 *
 * @param {object} view
 */
function setUp(view) {
  if (view.argusGuard) return;
  let folded = [];
  try {
    const stored = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]");
    if (Array.isArray(stored)) folded = stored.filter((id) => typeof id === "string");
  } catch {
    folded = [];
  }
  view.argusFolded = new Set(folded);
  view.argusGuard = createGuard();
  view.argusKeys = new Map();
  // Each space's last repo key, kept while git for a new folder is read.
  view.argusLast = new Map();
  view.argusRows = [];
  view.argusOver = null;
  view.argusHover = null;
  view.argusFound = new Set();
  // A new copy puts the saved space order back until Herdr's order settles (`restoreOver`).
  view.argusRestoring = true;
  view.argusBorn = Date.now();
  // True when Herdr's order matched the target on the last sort, so the order is safe to save.
  view.argusSettled = false;
}

/**
 * Sets up the group state of a sidebar instance. Call it from `init`.
 *
 * @param {object} view The sidebar instance.
 * @param {object} cx The `init` context, for the icon probe.
 * @param {string} [copy] The copy's folder name, where its own icons are.
 */
export function argusInit(view, cx, copy = COPY) {
  setUp(view);
  view.argusCopy = copy;
  if (checking()) return;
  cx.spawn(async (cx) => {
    await cx.sleep(0);
    view.argusFound = await probeIcons(readTextFile, appHome(), HERDR_NAMES);
    cx.notify();
  });
  cx.timer.every(SAVE_MS, () => saveOrder(view));
}

/**
 * Saves Herdr's space order as membership keys, so a copy that starts later
 * can put it back. It waits for the restore to end and for a settled order,
 * and writes only a changed order.
 *
 * @param {object} view
 */
function saveOrder(view) {
  if (groupsOff() || view.argusRestoring || !view.argusSettled) return;
  const store = readStore(shared(KEY));
  if (store.groups.length === 0) return;
  const sp = spaces();
  const seen = sp.map((space) => view.argusKeys.get(space.id)).filter((key) => key !== undefined);
  const liveIds = allSpacesListed(machines()) ? new Set(sp.map((space) => space.id)) : null;
  const saved = readOrder(shared(ORDER_KEY));
  const next = mergeOrder(saved, seen, orderKeep(store, liveIds));
  const changed = JSON.stringify(next) !== JSON.stringify(saved);
  if (changed) setShared(ORDER_KEY, next);
}

/**
 * The sidebar rows in group order. It also keeps each space's membership key
 * and the Add spaces rows on `view`. A machine whose order two apps fight over
 * keeps Herdr's order (`guardPaused`). While the copy restores, the rows of a
 * group follow the saved order; after that, they follow Herdr's order.
 *
 * @param {object} view
 * @param {object[]} out The shipped sidebar's rows, each worktree after its main checkout.
 * @param {object[]} sp `spaces()`, in Herdr's order.
 * @param {(space: object) => object | null | undefined} gitOf The sidebar's git info of a space: undefined while unknown.
 * @returns {object[]}
 */
export function argusSort(view, out, sp, gitOf) {
  if (groupsOff()) return out;
  const store = readStore(shared(KEY));
  setUp(view);
  const keys = new Map(out.map((row) => [row.w.id, stickyKey(row.w, gitOf(row.w), view.argusLast.get(row.w.id))]));
  const keyOf = (row) => keys.get(row.w.id);
  view.argusKeys = keys;
  view.argusLast = new Map([...keys].filter(([, key]) => !key.startsWith('["space",')));
  const machineOfKey = new Map();
  for (const row of out) if (!machineOfKey.has(keyOf(row))) machineOfKey.set(keyOf(row), machineOf(row.w));
  // A row is named after the first space of its repo, as the sidebar shows it; repo folder names can repeat.
  view.argusRows = checklist(out, keyOf, (row) => row.w.name).map((entry) => ({ ...entry, machine: machineOfKey.get(entry.key) }));
  if (store.groups.length === 0) {
    view.argusSettled = false;
    return out;
  }
  const order = view.argusRestoring ? readOrder(shared(ORDER_KEY)) : [];
  const sorted = sortRows(out, store, keyOf, order);
  const now = Date.now();
  const result = [];
  let settledAll = true;
  for (const machine of [...new Set(out.map((row) => machineOf(row.w)))]) {
    const given = out.filter((row) => machineOf(row.w) === machine);
    const grouped = sorted.filter((row) => machineOf(row.w) === machine);
    const herdr = sp.filter((space) => machineOf(space) === machine).map((space) => space.id);
    const settled = herdr.length === grouped.length && grouped.every((row, i) => row.w.id === herdr[i]);
    const stamp = guardStamp(store, given, keyOf);
    const paused = guardPaused(view.argusGuard, { machine, stamp, settled, now });
    if (!settled && !paused) settledAll = false;
    result.push(...(paused ? given : grouped));
  }
  view.argusSettled = settledAll;
  if (view.argusRestoring) {
    const known = out.every((row) => gitOf(row.w) !== undefined);
    const look = { elapsed: now - view.argusBorn, ready: allSpacesListed(machines()), known, settled: settledAll };
    if (order.length === 0 || restoreOver(look)) view.argusRestoring = false;
  }
  return result;
}

/**
 * The list children of one machine's rows: a header per group, its rows, and
 * the No group section. Narrow, a divider sits between groups instead of headers.
 *
 * @param {object} view
 * @param {object[]} rows The rows of one machine, in order.
 * @param {(row: object) => object} draw Draws one row.
 * @param {object} t `theme()`.
 * @param {boolean} collapsed True for the narrow rail.
 * @param {string | null} machine The machine of the rows; null is this computer.
 * @returns {{ items: object[], active: number }} `active` is the index of the active space's row in `items`, or -1.
 */
export function argusSections(view, rows, draw, t, collapsed, machine) {
  setUp(view);
  // A drag that left the header for a row (which sets `over`) drops the header's drop fill.
  if (view.pressed === null || view.over !== null) view.argusOver = null;
  const store = readStore(shared(KEY));
  const keyOf = (row) => view.argusKeys.get(row.w.id) ?? memberKey(row.w, row.g);
  const items = [];
  let active = -1;
  const push = (row) => {
    if (row.w.active) active = items.length;
    items.push(draw(row));
  };
  if (groupsOff()) {
    rows.forEach(push);
    return { items, active };
  }
  const list = sections(rows, store, keyOf, { local: machine === null });
  if (list.length === 1 && !list[0].header) {
    rows.forEach(push);
    return { items, active };
  }
  if (collapsed) {
    list.filter((section) => section.rows.length > 0).forEach((section, n) => {
      if (n > 0) items.push(divider(t, `argus-divider-${machine ?? "local"}-${n}`));
      section.rows.forEach(push);
    });
    return { items, active };
  }
  for (const section of list) {
    const id = section.group?.id ?? NONE;
    const folded = view.argusFolded.has(id);
    items.push(header(view, t, section.group, store, machine, folded));
    if (folded) continue;
    if (section.group && section.rows.length === 0) {
      items.push(h_flex().id(`argus-group-empty-${machine ?? "local"}-${id}`).h(28).flex_none().px(8).items_center().text_size(12).text_color(t.dim).child("No spaces"));
    }
    section.rows.forEach(push);
  }
  return { items, active };
}

/**
 * The sidebar list's size changed. Brings the active space into view only when the list's
 * visible height shrank, for example when a block above grew. A size change while the
 * person scrolls leaves the list where it is.
 *
 * @param {object} view
 * @param {object} cx
 * @param {object} [scroll] The list's scroll handle; the sidebar's own `scroll` when left out.
 */
export function argusSizeReveal(view, cx, scroll = view.scroll) {
  const height = scroll.viewport_size().height;
  const last = view.argusViewport;
  view.argusViewport = height;
  if (view.activeAt >= 0 && viewportShrank(last, height)) {
    scroll.scroll_to_item(view.activeAt);
    cx.notify();
  }
}

/**
 * Puts the dragged space's repo in the group of the row it was dropped on.
 * Call it before the shipped drop moves the space.
 *
 * @param {object} view
 * @param {string | null} fromId The dragged space.
 * @param {{ id: string }} target The space it was dropped on.
 */
export function argusDropOnRow(view, fromId, target) {
  setUp(view);
  if (groupsOff() || fromId === null || fromId === target.id) return;
  // The drag sets the order, so the saved order is not put back over it.
  view.argusRestoring = false;
  const targetKey = view.argusKeys.get(target.id);
  if (targetKey === undefined) return;
  const store = readStore(shared(KEY));
  assign(view, fromId, groupOf(store, targetKey));
}

/**
 * The New group button of the sidebar's title row.
 *
 * @param {object} view
 * @param {object} t
 * @returns {object}
 */
export function argusNewGroupButton(view, t) {
  setUp(view);
  if (groupsOff()) return div();
  // Absolute, left of Herdr's "+" (26 px, 10 px from the right edge). The row spreads its children
  // apart, and a child that takes its free space (an auto margin, flex_1) hides both buttons in Herdr.
  return iconButton(t, "argus-group-new", icon(view, "folder-plus"), openNamePopup, { tooltip: "New group" }).absolute().top(2).right(38);
}

/** Puts the repo of space `spaceId` in group `groupId`, or in no group for null. One write. */
function assign(view, spaceId, groupId) {
  const key = view.argusKeys.get(spaceId);
  if (key === undefined) return;
  const store = readStore(shared(KEY));
  if (groupOf(store, key) === groupId) return;
  const next = setMember(store, key, groupId);
  // Members of a space on a machine that is not ready stay until the machine lists its spaces.
  setShared(KEY, allSpacesListed(machines()) ? pruneSpaces(next, new Set(spaces().map((space) => space.id))) : next);
}

/** A section header: the name, the options button on hover and the fold chevron. A drop on it sets the group. */
function header(view, t, group, store, machine, folded) {
  const id = group?.id ?? NONE;
  const elId = `argus-group-${machine ?? "local"}-${id}`;
  const over = view.argusOver === elId;
  const hovered = view.argusHover === elId;
  const options = (_e, cx) => {
    cx.stop_propagation();
    openGroupMenu(view, store, group, machine);
  };
  return h_flex()
    .id(elId)
    .h(26)
    .flex_none()
    .px(8)
    .gap(7)
    .items_center()
    .rounded(6)
    .text_size(11)
    .text_color(t.dim)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .when(over, (el) => el.bg(t.hover))
    .on_hover((on, cx) => {
      if (on) view.argusHover = elId;
      else if (view.argusHover === elId) view.argusHover = null;
      cx.notify();
    })
    .on_click((_e, cx) => {
      if (folded) view.argusFolded.delete(id);
      else view.argusFolded.add(id);
      try {
        localStorage.setItem(FOLDED_KEY, JSON.stringify([...view.argusFolded]));
      } catch {
        // The fold still works for this run.
      }
      cx.notify();
    })
    .when(Boolean(group), (el) => el.on_mouse_down("right", options))
    .on_mouse_move((_e, cx) => {
      if (view.pressed === null) return;
      const source = spaces().find((space) => space.id === view.pressed);
      const next = source && machineOf(source) === machine ? elId : null;
      if (view.argusOver === next) return;
      view.argusOver = next;
      view.over = null;
      cx.notify();
    })
    .on_mouse_up("left", (_e, cx) => {
      if (view.pressed !== null && view.argusOver === elId) assign(view, view.pressed, group?.id ?? null);
      view.pressed = null;
      view.over = null;
      view.argusOver = null;
      cx.notify();
    })
    .child(div().flex_1().min_w(0).truncate().child(group?.name ?? NO_GROUP))
    .when(hovered && Boolean(group), (el) =>
      el.child(
        div()
          .id(`${elId}-options`)
          .flex_none()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(iconButton(t, `${elId}-options-button`, ellipsis(view), options, { tooltip: "Group options" })),
      ),
    )
    .child(svg(chevron(view, folded)).size(11).flex_none());
}

/** A 1 px line between groups in the narrow rail. */
function divider(t, id) {
  return h_flex().id(id).h(9).flex_none().items_center().justify_center().child(div().w(20).h(1).bg(t.border));
}

/** Opens the popup of `group`, with the Add spaces rows of `machine`. */
function openGroupMenu(view, store, group, machine) {
  if (!group) return;
  const rows = view.argusRows.filter((row) => row.machine === machine).map(({ key, name }) => ({ key, name }));
  const height = menuHeight(groupMenu(store, group.id).length);
  openOverlay({ mod: GROUP_POPUP, kind: "popup", width: MENU_WIDTH, height, props: { view: "group", group: group.id, rows } });
}

/** Opens the name dialog for a new group. A pointer popup closes when its text field takes focus, so it is a dialog. */
function openNamePopup() {
  openOverlay({ mod: GROUP_POPUP, kind: "dialog", width: WIDE_WIDTH, height: NAME_HEIGHT, props: { view: "name" } });
}
