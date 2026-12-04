// Builds Argus's copy of Herdr's sidebar mod. The copy shows each space with no
// repo or branch text after its name; the ahead and behind counts stay.

/** The folder name of the copy in Herdr's mods folder. */
export const SIDEBAR = "argus-spaces";

/** The shipped mod the copy is made from. */
export const SHIPPED_SIDEBAR = "spaces";

const MARKER = "argus";

// The indent is spaces and tabs only, so a blank line before a match stays out of it.
const METHOD = /^([ \t]*)gitTail\(/gm;
const WHERE = /^([ \t]*)const where = (.+);$/gm;
const HERDR_IMPORT_LINE = /^import \{([^}]*)\} from "herdr";$/m;

/** Herdr's sidebar no longer has the lines the patch changes. */
export class SidebarError extends Error {
  constructor(reason) {
    super(`Herdr's sidebar changed (${reason})`);
    this.name = "SidebarError";
  }
}

/**
 * Herdr's sidebar source with the repo and branch text left out: the `where`
 * line of `gitTail` becomes an empty string.
 *
 * @param {string} source The shipped `mods/spaces/main.js`.
 * @returns {string}
 * @throws {SidebarError} When `gitTail`, its single `const where` line or its ahead and behind counts are not found.
 */
export function patchSidebar(source) {
  const methods = [...source.matchAll(METHOD)];
  if (methods.length !== 1) throw new SidebarError(`expected one gitTail method, found ${methods.length}`);
  const start = methods[0].index;
  // The method ends at the first line that closes a block at the method's own indent.
  const close = source.indexOf(`\n${methods[0][1]}}`, start);
  if (close < 0) throw new SidebarError("gitTail has no end");
  const body = source.slice(start, close);
  if (!body.includes("g.ahead") || !body.includes("g.behind")) throw new SidebarError("gitTail shows no ahead and behind counts");
  const wheres = [...body.matchAll(WHERE)];
  if (wheres.length !== 1) throw new SidebarError(`expected one "const where =" line in gitTail, found ${wheres.length}`);

  const [line, indent] = wheres[0];
  const at = start + wheres[0].index;
  const patched = `${indent}// Argus leaves out the repo and branch text; the ahead and behind counts stay.\n${indent}// The locals above stay unused.\n${indent}const where = "";`;
  return source.slice(0, at) + patched + source.slice(at + line.length);
}

/** The key of the Settings › Look switch that shows the repo and branch text on space rows. The `argus_` prefix keeps it apart from Herdr's own option keys. */
export const BRANCH_OPTION = "argus_space_branch";

/** The switch's declaration in the layout's `options`. Off by default: the rows show only the counts. */
export const BRANCH_OPTION_DECLARATION = {
  kind: "switch",
  label: "Branch in space rows",
  description: "Show the repo and git branch after each space's name in the sidebar.",
  default: false,
};

/**
 * Herdr's sidebar source with the repo and branch text behind the layout's
 * `argus_space_branch` switch: the `where` line of `gitTail` gives an empty string while
 * the switch is off. The ahead and behind counts always show.
 *
 * @param {string} source The shipped `mods/sheet-side/spaces.js`.
 * @returns {string}
 * @throws {SidebarError} When `gitTail`, its single `const where` line or its ahead and behind counts are not found.
 */
export function patchSidebarSwitch(source) {
  const methods = [...source.matchAll(METHOD)];
  if (methods.length !== 1) throw new SidebarError(`expected one gitTail method, found ${methods.length}`);
  const start = methods[0].index;
  const close = source.indexOf(`\n${methods[0][1]}}`, start);
  if (close < 0) throw new SidebarError("gitTail has no end");
  const body = source.slice(start, close);
  if (!body.includes("g.ahead") || !body.includes("g.behind")) throw new SidebarError("gitTail shows no ahead and behind counts");
  const wheres = [...body.matchAll(WHERE)];
  if (wheres.length !== 1) throw new SidebarError(`expected one "const where =" line in gitTail, found ${wheres.length}`);
  const imports = source.match(HERDR_IMPORT_LINE);
  if (!imports) throw new SidebarError('no import from "herdr"');
  if (/\bargusBranchShown\b/.test(source)) throw new SidebarError("it already has an argusBranchShown");
  const list = imports[1].split(",").map((name) => name.trim()).filter((name) => name !== "");
  if (list.some((name) => /^layoutOptions\s+as\b/.test(name))) throw new SidebarError("it imports layoutOptions under another name");

  const [line, indent, value] = wheres[0];
  const at = start + wheres[0].index;
  const patched = `${indent}// Argus shows the repo and branch text only while the layout's switch is on; the ahead and behind counts stay.\n${indent}const where = argusBranchShown() ? ${value} : "";`;
  const switched = source.slice(0, at) + patched + source.slice(at + line.length);
  if (!list.includes("layoutOptions")) list.push("layoutOptions");
  const importAt = switched.indexOf(imports[0]);
  const imported = `${switched.slice(0, importAt)}import { ${list.join(", ")} } from "herdr";${switched.slice(importAt + imports[0].length)}`;
  return `${imported.trimEnd()}

// The Argus layout's "${BRANCH_OPTION_DECLARATION.label}" switch in Settings › Look. Off by default.
function argusBranchShown() {
  return layoutOptions().${BRANCH_OPTION} === true;
}
`;
}

/**
 * A copy of `layout` that declares the branch switch in its `options`, after the ones it has.
 *
 * @param {object} layout
 * @returns {object}
 */
export function withBranchOption(layout) {
  const out = structuredClone(layout);
  const options = out.options && typeof out.options === "object" && !Array.isArray(out.options) ? out.options : {};
  out.options = { ...options, [BRANCH_OPTION]: structuredClone(BRANCH_OPTION_DECLARATION) };
  return out;
}

/**
 * The copy's `mod.json`: the shipped one, renamed, with a marker that says this
 * script owns the folder.
 *
 * @param {object} shipped The shipped `mods/spaces/mod.json`.
 * @returns {object}
 */
export function sidebarManifest(shipped) {
  const title = typeof shipped?.title === "string" && shipped.title !== "" ? shipped.title : "Spaces";
  return { ...shipped, title: `${title} (Argus)`, generated_by: MARKER };
}

/**
 * True when a mod folder holds a copy this script wrote, so it may be replaced.
 *
 * @param {object | null} manifest The folder's `mod.json`, or null when it has none.
 * @returns {boolean}
 */
export function ownsSidebar(manifest) {
  return manifest?.generated_by === MARKER;
}

/**
 * A copy of `layout` where every block that shows the shipped sidebar shows `mod`.
 *
 * @param {object} layout
 * @param {string} mod
 * @returns {object}
 */
export function useSidebar(layout, mod) {
  const out = structuredClone(layout);
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.content?.mod === SHIPPED_SIDEBAR) node.content.mod = mod;
    for (const child of node.children ?? []) visit(child);
  };
  visit(out);
  return out;
}

/** Herdr's sidebar no longer has the lines the groups hooks need. */
export class GroupsError extends Error {
  constructor(reason) {
    super(`the groups hooks do not apply (${reason})`);
    this.name = "GroupsError";
  }
}

/** The files the copy with groups needs next to its `main.js`: copy path to repo path. */
export const GROUP_FILES = {
  "space-groups.js": "lib/space-groups.js",
  "values.js": "lib/values.js",
  "space-groups-view.js": "lib/space-groups-view.js",
  "menu.js": "lib/menu.js",
  "ui.js": "lib/ui.js",
  "icons/ellipsis.svg": "mods/argus-space-groups/icons/ellipsis.svg",
  "icons/LICENSE-Lucide.txt": "mods/argus-space-groups/icons/LICENSE-Lucide.txt",
  "icons.js": "lib/icons.js",
  "icons/folder-plus.svg": "mods/argus-space-groups/icons/folder-plus.svg",
  "icons/chevron-down.svg": "mods/argus-space-groups/icons/chevron-down.svg",
  "icons/chevron-right.svg": "mods/argus-space-groups/icons/chevron-right.svg",
};

const GROUPS_IMPORT = 'import { argusInit, argusSort, argusSections, argusDropOnRow, argusNewGroupButton, argusSizeReveal } from "./space-groups-view.js";';
const HERDR_IMPORT = /^import \{[^}]*\} from "herdr";$/;
const ITEMS_START = "const items = [cell(head),";
const ITEMS_DRAW = "mine.length ? mine.map(draw) :";

/**
 * The lines of each anchor, found by their trimmed text. Each anchor must be
 * on exactly one line.
 */
const ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  init: (text) => text === "this.machines = [];",
  sort: (text) => text === "const order = sp.map(w => w.id);",
  // The sort hook reads the git info of a space with `where(w, ps)` in `ordered()`.
  where: (text) => text.startsWith("const where = (s, ps) =>"),
  spacesAndPanes: (text) => text === "const sp = spaces(), ps = panes();",
  // The names the hook lines use, so a rename in Herdr refuses the hooks.
  initCx: (text) => text === "init(_props, cx) {",
  outList: (text) => text === "const out = [];",
  groupedArgs: (text) => text === "grouped(t, collapsed) {",
  machineArg: (text) => text === "return machineNames.flatMap((m) => {",
  dragFrom: (text) => text === "const from = this.pressed;",
  renderTheme: (text) => text === "const t = theme();",
  renderCollapsed: (text) => text === "const collapsed = narrow();",
  localActive: (text) => text === "this.activeAt = rows.findIndex(r => r.w.active);",
  localReturn: (text) => text === "return rows.map(draw);",
  remoteItems: (text) => text.startsWith(ITEMS_START) && text.includes(ITEMS_DRAW),
  remoteFirst: (text) => text === "const first = folded ? -1 : mine.findIndex(r => r.w.active);",
  drop: (text) => text === "const index = spaces().findIndex(s => s.id === w.id);",
  title: (text) => text.startsWith('.child(div().id("space-new")'),
  sizeReveal: (text) => text === SIZE_REVEAL,
};

// The scroll list jumps back to the active space each time its size changes. In the copy with
// groups, this jump fought a scroll up and the list ran away, so the copy jumps only when the
// list's visible height shrinks (`argusSizeReveal`).
const SIZE_REVEAL = ".on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })";

/**
 * The patched sidebar source with the space groups hooks: one-line calls into
 * `space-groups-view.js`, which `build-layout` writes next to the copy. The
 * jump to the active space on a size change runs only when the list shrinks.
 * Every hook applies, or none does.
 *
 * @param {string} source The sidebar source after `patchSidebar`.
 * @returns {string}
 * @throws {GroupsError} When an anchor is missing or is on more than one line.
 */
export function addGroups(source) {
  const lines = source.split("\n");
  const at = {};
  for (const [name, matches] of Object.entries(ANCHORS)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new GroupsError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  if (at.localReturn !== at.localActive + 1) throw new GroupsError("the local return does not follow the active row");
  const indent = (i) => lines[i].match(/^[ \t]*/)[0];
  const before = new Map();
  const after = new Map();
  const replace = new Map();
  after.set(at.herdrImport, [GROUPS_IMPORT]);
  after.set(at.init, [`${indent(at.init)}argusInit(this, cx);`]);
  before.set(at.sort, [`${indent(at.sort)}out.splice(0, out.length, ...argusSort(this, out, sp, (w) => this.git[where(w, ps)]));`]);
  const local = indent(at.localActive);
  replace.set(at.localActive, [
    `${local}const argus = argusSections(this, rows, draw, t, collapsed, null);`,
    `${local}this.activeAt = argus.active;`,
    `${local}return argus.items;`,
  ]);
  replace.set(at.localReturn, []);
  before.set(at.remoteItems, [`${indent(at.remoteItems)}const argusMine = argusSections(this, mine, draw, t, collapsed, m);`]);
  // The group headers show also when this machine has no spaces, so an empty group stays reachable.
  replace.set(at.remoteItems, [lines[at.remoteItems].replace(ITEMS_DRAW, "argusMine.items.length ? argusMine.items :")]);
  replace.set(at.remoteFirst, [`${indent(at.remoteFirst)}const first = folded ? -1 : argusMine.active;`]);
  before.set(at.drop, [`${indent(at.drop)}argusDropOnRow(this, from, w);`]);
  before.set(at.title, [`${indent(at.title)}.when(!collapsed, el => el.child(argusNewGroupButton(this, t)))`]);
  replace.set(at.sizeReveal, [`${indent(at.sizeReveal)}.on_size_change((_size, cx) => argusSizeReveal(this, cx))`]);
  const out = [];
  lines.forEach((line, i) => {
    out.push(...(before.get(i) ?? []));
    out.push(...(replace.has(i) ? replace.get(i) : [line]));
    out.push(...(after.get(i) ?? []));
  });
  return out.join("\n");
}

/**
 * The line of each anchor, found by its trimmed text.
 * @param {string[]} lines
 * @param {Record<string, (text: string) => boolean>} anchors
 * @returns {Record<string, number>}
 * @throws {GroupsError} When an anchor is missing or is on more than one line.
 */
function findAnchors(lines, anchors) {
  const at = {};
  for (const [name, matches] of Object.entries(anchors)) {
    const found = lines.flatMap((line, i) => (matches(line.trim()) ? [i] : []));
    if (found.length !== 1) throw new GroupsError(`expected one ${name} line, found ${found.length}`);
    at[name] = found[0];
  }
  return at;
}

/**
 * `lines` with the lines of `before` and `after` around each line, and the lines of `replace` in its place.
 * @param {string[]} lines
 * @param {{ before?: Map<number, string[]>, after?: Map<number, string[]>, replace?: Map<number, string[]> }} edits
 * @returns {string}
 */
function editLines(lines, { before = new Map(), after = new Map(), replace = new Map() }) {
  const out = [];
  lines.forEach((line, i) => {
    out.push(...(before.get(i) ?? []));
    out.push(...(replace.has(i) ? replace.get(i) : [line]));
    out.push(...(after.get(i) ?? []));
  });
  return out.join("\n");
}

const indentOf = (line) => line.match(/^[ \t]*/)[0];

/** The anchors of `spaces.js` in Herdr's `sheet-side` sidebar. */
const SHEET_SPACES_ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  // The init hook uses `cx` of the SpaceList constructor.
  initCx: (text) => text === "constructor(cx, persist) {",
  init: (text) => text === "this.machines = [];",
  // The sort hook reads the git info of a space by its location key in `ordered()`.
  ordered: (text) => text === "ordered(sp, ms) {",
  locations: (text) => text === "const { locations } = spaceLocations(sp, panes());",
  outList: (text) => text === "const out = [];",
  sort: (text) => text === "const order = sp.map(w => w.id);",
  groupedArgs: (text) => text === "grouped(t, collapsed, sp, ms, colors) {",
  machineArg: (text) => text === "return machineNames.flatMap((m) => {",
  localActive: (text) => text === "this.activeAt = rows.findIndex(r => r.w.active);",
  localReturn: (text) => text === "return rows.map(draw);",
  remoteItems: (text) => text.startsWith(ITEMS_START) && text.includes(ITEMS_DRAW),
  remoteFirst: (text) => text === "const first = folded ? -1 : mine.findIndex(r => r.w.active);",
  dragFrom: (text) => text === "const from = this.pressed;",
  drop: (text) => text === "const index = spaces().findIndex(s => s.id === w.id);",
};

/**
 * `spaces.js` of Herdr's `sheet-side` sidebar, with or without `patchSidebarSwitch`, with the space groups
 * hooks. The view of the hooks is the `SpaceList`. `copy` names the copy's folder, where
 * the hooks find the group icons. Every hook applies, or none does.
 *
 * @param {string} source
 * @param {string} copy The copy's folder name.
 * @returns {string}
 * @throws {GroupsError} When an anchor is missing or is on more than one line.
 */
export function addSheetGroups(source, copy) {
  const lines = source.split("\n");
  const at = findAnchors(lines, SHEET_SPACES_ANCHORS);
  if (at.localReturn !== at.localActive + 1) throw new GroupsError("the local return does not follow the active row");
  const indent = (i) => indentOf(lines[i]);
  const before = new Map();
  const after = new Map();
  const replace = new Map();
  after.set(at.herdrImport, ['import { argusInit, argusSort, argusSections, argusDropOnRow } from "./space-groups-view.js";']);
  after.set(at.init, [`${indent(at.init)}argusInit(this, cx, ${JSON.stringify(copy)});`]);
  before.set(at.sort, [
    `${indent(at.sort)}const argusKeys = new Map(sp.map((w, i) => [w.id, locations[i].key]));`,
    `${indent(at.sort)}out.splice(0, out.length, ...argusSort(this, out, sp, (w) => this.git[argusKeys.get(w.id)]));`,
  ]);
  const local = indent(at.localActive);
  replace.set(at.localActive, [
    `${local}const argus = argusSections(this, rows, draw, t, collapsed, null);`,
    `${local}this.activeAt = argus.active;`,
    `${local}return argus.items;`,
  ]);
  replace.set(at.localReturn, []);
  before.set(at.remoteItems, [`${indent(at.remoteItems)}const argusMine = argusSections(this, mine, draw, t, collapsed, m);`]);
  // The group headers show also when this machine has no spaces, so an empty group stays reachable.
  replace.set(at.remoteItems, [lines[at.remoteItems].replace(ITEMS_DRAW, "argusMine.items.length ? argusMine.items :")]);
  replace.set(at.remoteFirst, [`${indent(at.remoteFirst)}const first = folded ? -1 : argusMine.active;`]);
  before.set(at.drop, [`${indent(at.drop)}argusDropOnRow(this, from, w);`]);
  return editLines(lines, { before, after, replace });
}

/** The size-change handler of the spaces list in `sheet-side/main.js`, one trimmed line each. */
const SHEET_SIZE_REVEAL = [
  ".on_size_change((_size, cx) => {",
  "if (this.spaces.activeAt < 0) return;",
  "this.revealSpace();",
  "cx.notify();",
  "})",
];

/** The anchors of `main.js` in Herdr's `sheet-side` sidebar. */
const SHEET_MAIN_ANCHORS = {
  herdrImport: (text) => HERDR_IMPORT.test(text),
  // The hooks reach the SpaceList as `this.spaces` and the list's scroll handle as `this.scroll`.
  spaceList: (text) => text === "this.spaces = new SpaceList(cx, persist);",
  scroll: (text) => text === "this.scroll = ScrollHandle.new();",
  heading: (text) => text.startsWith('.child(this.heading(t, narrow ? "" : "Spaces")'),
  newSpace: (text) => text.startsWith('.child(this.button(t, "sheet-new-space"'),
  sizeReveal: (text) => text === SHEET_SIZE_REVEAL[0],
};

/**
 * `main.js` of Herdr's `sheet-side` sidebar with the space groups hooks: the New group button
 * in the Spaces heading, and the jump to the active space on a size change only when the list
 * shrinks (`argusSizeReveal`). Every hook applies, or none does.
 *
 * @param {string} source
 * @returns {string}
 * @throws {GroupsError} When an anchor is missing or is on more than one line.
 */
export function addSheetGroupsMain(source) {
  const lines = source.split("\n");
  const at = findAnchors(lines, SHEET_MAIN_ANCHORS);
  if (at.newSpace <= at.heading || at.newSpace - at.heading > 3) throw new GroupsError("the New space button is not in the Spaces heading");
  const handler = lines.slice(at.sizeReveal, at.sizeReveal + SHEET_SIZE_REVEAL.length).map((line) => line.trim());
  if (handler.join("\n") !== SHEET_SIZE_REVEAL.join("\n")) throw new GroupsError("the size-change handler changed");
  const before = new Map();
  const after = new Map();
  const replace = new Map();
  after.set(at.herdrImport, ['import { argusNewGroupButton, argusSizeReveal } from "./space-groups-view.js";']);
  before.set(at.newSpace, [`${indentOf(lines[at.newSpace])}.when(!narrow, el => el.child(argusNewGroupButton(this.spaces, t)))`]);
  const indent = indentOf(lines[at.sizeReveal]);
  replace.set(at.sizeReveal, [
    `${indent}// A size change jumps to the active space only when the list shrinks, so a scroll up stays put.`,
    `${indent}.on_size_change((_size, cx) => argusSizeReveal(this.spaces, cx, this.scroll))`,
  ]);
  for (let i = 1; i < SHEET_SIZE_REVEAL.length; i++) replace.set(at.sizeReveal + i, []);
  return editLines(lines, { before, after, replace });
}
