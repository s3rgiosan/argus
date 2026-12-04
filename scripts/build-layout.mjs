#!/usr/bin/env node
// Writes the Argus layout: Herdr's shipped main layout plus a keep-awake
// button and a toolbar beside the tab bar, a panel column for the installed
// panel mods, and Argus's copies of the mods the layout uses: the sidebar,
// the tab row and the pane header (`argus-sheet-side`, `argus-sheet-tabs` and
// `argus-sheet-pane` since Herdr 0.1.19, and `argus-spaces`, `argus-agent-list`,
// `argus-tabs` and `argus-pane` for Herdr's older mods). Run it again after a
// Herdr update or after installing a mod.
//
//   node scripts/build-layout.mjs [--name Argus] [--switch]

import { readFileSync, writeFileSync, readdirSync, existsSync, renameSync, rmSync, mkdirSync, mkdtempSync, statSync, lstatSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { toolbarSettings } from "../lib/argus-file.js";
import { PANE_HEADER, SHIPPED_HEADER, PaneHeaderError, addFolderOption, ownsHeader, paneHeaderManifest, patchPaneHeader, useHeader, withFolderOption } from "./pane-header.mjs";
import { GROUP_FILES, GroupsError, SIDEBAR, SHIPPED_SIDEBAR, SidebarError, addGroups, addSheetGroups, addSheetGroupsMain, ownsSidebar, sidebarManifest, patchSidebar, patchSidebarSwitch, useSidebar, withBranchOption } from "./sidebar.mjs";
import { AGENT_LIST, AGENT_LIST_FILES, AgentListError, SHIPPED_AGENT_LIST, addAccountHooks, addSheetAccountHooks, agentListManifest, ownsAgentList, useAgentList } from "./agent-list.mjs";
import { STYLE_FILES, StyleError, addStyleMarks, addStyleMenu, withMarksLabel } from "./space-style.mjs";
import { SHEET_PANE, SHEET_SIDE, SHEET_TABS, SHIPPED_SHEET_PANE, SHIPPED_SHEET_SIDE, SHIPPED_SHEET_TABS, SKIPPED_FILES, SheetCopyError, copyManifest, ownsCopy, renameCopy, useCopy } from "./sheet-copies.mjs";
import { SHIPPED_TAB_ROW, TAB_ROW, TAB_ROW_FILES, TabRowError, addTabAccountHooks, ownsTabRow, tabRowManifest, useTabRow } from "./tab-row.mjs";
import { buildLayout, panelsFromManifests, planLayoutFile, planStateFile, ArgusBlocksError, LAYOUT_NAME, LEGACY_NAME } from "./layout-build.mjs";

const MARKER = "argus";

const args = process.argv.slice(2);
let name = LAYOUT_NAME;
let switchTo = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--switch") switchTo = true;
  else if (args[i] === "--name" && args[i + 1]) name = args[++i];
  else {
    console.error("usage: node scripts/build-layout.mjs [--name Argus] [--switch]");
    process.exit(2);
  }
}
if (!/^[\w-]+$/.test(name) || ["main", "terminals", "win98"].includes(name)) {
  console.error(`build-layout: invalid layout name: ${name}`);
  process.exit(2);
}

const appHome = process.env.HERDR_APP_HOME || join(homedir(), ".config", "herdr-app");
const layouts = join(appHome, "layouts");
const target = join(layouts, `${name}.json`);

/** Renames through a temporary name so a case-only rename works; puts the file back when the second step fails. */
function moveViaTemp(from, to, temp) {
  renameSync(from, temp);
  try {
    renameSync(temp, to);
  } catch (error) {
    try {
      renameSync(temp, from);
    } catch {
      // The temporary file stays; its name says what it is.
    }
    throw error;
  }
}

const isOurs = (file) => {
  try {
    return JSON.parse(readFileSync(join(layouts, file), "utf8"))?.generated_by === MARKER;
  } catch {
    return false;
  }
};

// The legacy file is renamed through a temporary name, so a case-insensitive
// disk never holds two files for one layout.
let plan = { migrate: false, removeLegacy: false, error: null };
if (name === LAYOUT_NAME) {
  plan = planLayoutFile(existsSync(layouts) ? readdirSync(layouts) : [], isOurs);
  if (plan.error) {
    console.error(`build-layout: ${plan.error}; nothing written`);
    process.exit(1);
  }
} else if (existsSync(target) && !isOurs(`${name}.json`)) {
  console.error(`build-layout: ${target} exists and was not written by this script; pick another --name`);
  process.exit(1);
}

const mainPath = join(layouts, "main.json");
let main;
try {
  main = JSON.parse(readFileSync(mainPath, "utf8"));
} catch (error) {
  console.error(`build-layout: cannot read ${mainPath}: ${error.message}`);
  process.exit(1);
}

const modsDir = join(appHome, "mods");
/** The root of this repo, where the extra files of a copy come from. */
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(modsDir, "argus-toolbar", "main.js"))) {
  console.error("build-layout: install the toolbar first: sh scripts/install.sh argus-toolbar");
  process.exit(1);
}

const entries = readdirSync(modsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => {
    try {
      return { name: entry.name, manifest: JSON.parse(readFileSync(join(modsDir, entry.name, "mod.json"), "utf8")) };
    } catch {
      return { name: entry.name, manifest: {} };
    }
  });
const panels = panelsFromManifests(entries);

// The toolbar's first width follows the display set in argus.json; the toolbar mod measures it again once it shows.
let argusText = null;
try {
  argusText = readFileSync(join(appHome, "argus.json"), "utf8");
} catch {
  argusText = null;
}
const settings = toolbarSettings(argusText);
if (settings.error !== null) console.error(`build-layout: argus.json: ${settings.error}; an invalid setting uses its default`);

let layout;
try {
  layout = buildLayout(main, panels, {
    stayAwake: existsSync(join(modsDir, "argus-stay-awake", "main.js")),
    jobs: existsSync(join(modsDir, "argus-jobs", "main.js")),
    devServers: existsSync(join(modsDir, "argus-dev-servers", "main.js")),
    display: settings.display,
  });
} catch (error) {
  const reason = error instanceof ArgusBlocksError ? error.message : `Herdr's main layout changed shape (${error.message})`;
  console.error(`build-layout: ${reason}; nothing written`);
  process.exit(1);
}

if (name === LAYOUT_NAME) {
  try {
    if (plan.migrate) moveViaTemp(join(layouts, `${LEGACY_NAME}.json`), target, join(layouts, `${LEGACY_NAME}.migrating.json`));
    const state = join(layouts, ".state");
    const statePlan = planStateFile({
      legacy: existsSync(join(state, `${LEGACY_NAME}.json`)),
      target: existsSync(join(state, `${LAYOUT_NAME}.json`)),
    });
    if (statePlan.migrate) moveViaTemp(join(state, `${LEGACY_NAME}.json`), join(state, `${LAYOUT_NAME}.json`), join(state, `${LEGACY_NAME}.migrating.json`));
  } catch (error) {
    console.error(`build-layout: cannot rename the earlier layout (${error.message}); nothing changed`);
    process.exit(1);
  }
}
if (plan.removeLegacy) rmSync(join(layouts, `${LEGACY_NAME}.json`));

/** Reads a JSON file, or null when it is missing or does not parse. */
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/**
 * The first error line of `node --check` for an ES module source, or null when it parses.
 * @param {string} source
 * @returns {string | null}
 */
function syntaxError(source) {
  const dir = mkdtempSync(join(tmpdir(), "argus-pane-"));
  try {
    const file = join(dir, "main.mjs");
    writeFileSync(file, source);
    const check = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    if (check.status === 0) return null;
    return (check.stderr.split("\n").find((line) => /Error/.test(line)) ?? "node --check failed").trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Writes a file through a temporary file in the same folder, so a cut-off write
 * never leaves a half-written file at `path`.
 * @param {string} path
 * @param {string} text
 */
function writeAtomic(path, text) {
  const temp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, text);
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

/**
 * The files of a shipped mod that a copy takes, as paths inside its folder: every
 * file but the editor helpers and `mod.json`, which the copy writes itself.
 * @param {string} dir
 * @returns {string[]}
 */
function shippedFiles(dir) {
  const out = [];
  const walk = (sub) => {
    for (const entry of readdirSync(join(dir, sub), { withFileTypes: true })) {
      const path = sub ? `${sub}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && !(sub === "" && SKIPPED_FILES.has(entry.name))) out.push(path);
    }
  };
  walk("");
  return out.sort();
}

/**
 * Writes an Argus copy of a shipped mod again from the shipped files, so a Herdr
 * update reaches it on the next run. A missing shipped mod writes nothing and is
 * no error. The copy's folder may be missing, empty, or one this script wrote.
 *
 * A copy of `main.js` only (`all: false`) takes that file. A copy of the whole mod
 * (`all: true`) takes every shipped file, with its own asset paths and the popups it
 * opens on itself renamed to the copy. `patch` changes files by name and must apply.
 * Each `extends` step adds more to the patched files and writes its `files` (copy
 * path to repo path); a step that does not apply is left out, and its `warning` says so.
 * `applied` lists the steps that applied.
 * @param {{ shipped: string, copy: string, what: string, all?: boolean, patch: Record<string, (source: string) => string>,
 *   manifest: (shipped: object) => object, owns: (manifest: object | null) => boolean, errors: Function[],
 *   extends?: { apply: Record<string, (source: string) => string>, files: Record<string, string>, errors: Function[], warning: string }[] }} spec
 * @returns {{ written: boolean, error: string | null, warnings: string[], applied: object[] }}
 */
function writeCopy({ shipped, copy: name, what, all = false, patch, manifest, owns, errors, extends: steps = [] }) {
  const none = (error) => ({ written: false, error, warnings: [], applied: [] });
  const from = join(modsDir, shipped);
  if (!existsSync(join(from, "main.js"))) return none(null);
  const isPatchError = (error, classes) => classes.some((type) => error instanceof type);
  /** @type {Map<string, Buffer | string>} */
  const texts = new Map();
  try {
    for (const path of all ? shippedFiles(from) : ["main.js"]) {
      const data = readFileSync(join(from, path));
      texts.set(path, path.endsWith(".js") ? (all ? renameCopy(data.toString("utf8"), shipped, name) : data.toString("utf8")) : data);
    }
  } catch {
    return none(null);
  }
  const copy = join(modsDir, name);
  let linked = false;
  try {
    linked = lstatSync(copy).isSymbolicLink();
  } catch {
    linked = false;
  }
  if (linked) return none(`${copy} is a symbolic link`);
  if (existsSync(copy)) {
    let empty;
    try {
      empty = statSync(copy).isDirectory() && readdirSync(copy).length === 0;
    } catch (error) {
      return none(`cannot read ${copy} (${error.message})`);
    }
    if (!empty && !owns(readJson(join(copy, "mod.json")))) {
      return none(`${copy} exists and was not written by this script`);
    }
  }
  for (const [path, change] of Object.entries(patch)) {
    if (!texts.has(path)) return none(`Herdr's ${what} has no ${path}`);
    try {
      texts.set(path, change(texts.get(path)));
    } catch (error) {
      if (isPatchError(error, errors)) return none(error.message);
      throw error;
    }
  }
  for (const [path, text] of texts) {
    if (typeof text !== "string") continue;
    const parse = syntaxError(text);
    if (parse !== null) return none(`the patched ${what}${all ? ` (${path})` : ""} does not parse (${parse})`);
  }
  const warnings = [];
  const applied = [];
  const extra = {};
  for (const step of steps) {
    const result = extendCopy(texts, step, isPatchError);
    if (result.warning !== null) {
      warnings.push(`${result.warning}; ${step.warning}`);
      continue;
    }
    for (const [path, text] of result.sources) texts.set(path, text);
    Object.assign(extra, result.files);
    applied.push(step);
  }
  try {
    mkdirSync(copy, { recursive: true });
    // mod.json goes first: its marker lets the next run repair a copy that stopped half way.
    writeAtomic(join(copy, "mod.json"), JSON.stringify(manifest(readJson(join(from, "mod.json")) ?? {}), null, 2) + "\n");
    // The other files go before main.js, because main.js imports them.
    const files = [...Object.entries(extra), ...[...texts].filter(([path]) => path !== "main.js")];
    for (const [path, text] of files) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      writeAtomic(join(copy, path), text);
    }
    writeAtomic(join(copy, "main.js"), texts.get("main.js"));
  } catch (error) {
    return none(`cannot write ${copy} (${error.message})`);
  }
  return { written: true, error: null, warnings, applied };
}

/**
 * The sources of one `extends` step and the text of its files, or a warning when the
 * step, a changed source or a file fails. Every change of the step applies, or none does.
 * @param {Map<string, Buffer | string>} texts The copy's files so far.
 * @param {{ apply: Record<string, (source: string) => string>, files: Record<string, string>, errors: Function[] }} step
 * @param {(error: unknown, classes: Function[]) => boolean} isPatchError
 * @returns {{ sources: Map<string, string>, files: Record<string, string>, warning: string | null }}
 */
function extendCopy(texts, { apply, files, errors }, isPatchError) {
  const without = (warning) => ({ sources: new Map(), files: {}, warning });
  const sources = new Map();
  for (const [path, change] of Object.entries(apply)) {
    const text = texts.get(path);
    if (typeof text !== "string") return without(`the copy has no ${path}`);
    let source;
    try {
      source = change(text);
    } catch (error) {
      if (isPatchError(error, errors)) return without(error.message);
      throw error;
    }
    const parse = syntaxError(source);
    if (parse !== null) return without(`the extended copy does not parse (${parse})`);
    sources.set(path, source);
  }
  const read = {};
  for (const [path, from] of Object.entries(files)) {
    // A shipped file of the same name would replace this one, and the hooks would import Herdr's file.
    if (texts.has(path)) return without(`Herdr's mod has its own ${path}`);
    try {
      read[path] = readFileSync(join(repoRoot, from), "utf8");
    } catch (error) {
      return without(`cannot read ${from} (${error.message})`);
    }
  }
  return { sources, files: read, warning: null };
}

const groups = existsSync(join(modsDir, "argus-space-groups", "main.js"));
// The switch steps: the layout declares a switch in Settings › Look only when its step applied.
const branchSwitch = { apply: { "spaces.js": patchSidebarSwitch }, files: {}, errors: [SidebarError], warning: "the space rows show the repo and branch" };
const folderSwitch = { apply: { "main.js": addFolderOption }, files: {}, errors: [PaneHeaderError], warning: "the pane headers always show the folder" };
const spaceStyle = existsSync(join(modsDir, "argus-space-style", "main.js"));
// The Space style hooks, with argus-space-style installed. When they apply, the layout's Letter marks read "Letter or icon".
const styleHooks = { apply: { "spaces.js": addStyleMarks, "menus.js": addStyleMenu }, files: STYLE_FILES, errors: [StyleError], warning: "the sidebar shows no space emoji and keeps Herdr's Color item" };
const copies = [
  {
    spec: { shipped: SHIPPED_HEADER, copy: PANE_HEADER, what: "pane header", patch: { "main.js": patchPaneHeader }, manifest: paneHeaderManifest, owns: ownsHeader, errors: [PaneHeaderError] },
    use: (out) => useHeader(out, PANE_HEADER),
  },
  {
    spec: {
      shipped: SHIPPED_SIDEBAR,
      copy: SIDEBAR,
      what: "sidebar",
      patch: { "main.js": patchSidebar },
      manifest: sidebarManifest,
      owns: ownsSidebar,
      errors: [SidebarError],
      // The groups hooks (section headers, the New group button) come only with argus-space-groups installed.
      extends: groups ? [{ apply: { "main.js": addGroups }, files: GROUP_FILES, errors: [GroupsError], warning: "the sidebar has no groups" }] : [],
    },
    use: (out) => useSidebar(out, SIDEBAR),
  },
  {
    spec: {
      shipped: SHIPPED_AGENT_LIST,
      copy: AGENT_LIST,
      what: "agents list",
      // The copy is Herdr's file as it is; the account hooks are the extend step.
      patch: {},
      manifest: agentListManifest,
      owns: ownsAgentList,
      errors: [AgentListError],
      extends: [{ apply: { "main.js": addAccountHooks }, files: AGENT_LIST_FILES, errors: [AgentListError], warning: "the agents list shows Herdr's icons" }],
    },
    use: (out) => useAgentList(out, AGENT_LIST),
  },
  {
    spec: {
      shipped: SHIPPED_TAB_ROW,
      copy: TAB_ROW,
      what: "tab row",
      // The copy is Herdr's file as it is; the account hooks are the extend step.
      patch: {},
      manifest: tabRowManifest,
      owns: ownsTabRow,
      errors: [TabRowError],
      extends: [{ apply: { "main.js": addTabAccountHooks }, files: TAB_ROW_FILES, errors: [TabRowError], warning: "the tab row shows Herdr's icons" }],
    },
    use: (out) => useTabRow(out, TAB_ROW),
  },
  // The mods of Herdr's main layout since Herdr 0.1.19. Each is a whole-mod copy.
  {
    spec: {
      shipped: SHIPPED_SHEET_SIDE,
      copy: SHEET_SIDE,
      what: "sidebar",
      all: true,
      patch: {},
      manifest: (shipped) => copyManifest(shipped, "Sidebar"),
      owns: ownsCopy,
      errors: [SheetCopyError],
      extends: [
        branchSwitch,
        ...(groups ? [{ apply: { "spaces.js": (source) => addSheetGroups(source, SHEET_SIDE), "main.js": addSheetGroupsMain }, files: GROUP_FILES, errors: [GroupsError], warning: "the sidebar has no groups" }] : []),
        { apply: { "agents.js": addSheetAccountHooks }, files: AGENT_LIST_FILES, errors: [AgentListError], warning: "the agents list shows Herdr's icons" },
        ...(spaceStyle ? [styleHooks] : []),
      ],
    },
    use: (out, applied) => {
      const used = useCopy(out, SHIPPED_SHEET_SIDE, SHEET_SIDE);
      const switched = applied.includes(branchSwitch) ? withBranchOption(used) : used;
      return applied.includes(styleHooks) ? withMarksLabel(switched) : switched;
    },
  },
  {
    spec: {
      shipped: SHIPPED_SHEET_TABS,
      copy: SHEET_TABS,
      what: "tab row",
      all: true,
      patch: {},
      manifest: (shipped) => copyManifest(shipped, "Tabs"),
      owns: ownsCopy,
      errors: [SheetCopyError],
      extends: [{ apply: { "main.js": addTabAccountHooks }, files: TAB_ROW_FILES, errors: [TabRowError], warning: "the tab row shows Herdr's icons" }],
    },
    use: (out) => useCopy(out, SHIPPED_SHEET_TABS, SHEET_TABS),
  },
  {
    spec: {
      shipped: SHIPPED_SHEET_PANE,
      copy: SHEET_PANE,
      what: "pane header",
      all: true,
      patch: { "main.js": patchPaneHeader },
      manifest: (shipped) => copyManifest(shipped, "Pane header"),
      owns: ownsCopy,
      errors: [PaneHeaderError, SheetCopyError],
      extends: [folderSwitch],
    },
    use: (out, applied) => {
      const used = useCopy(out, SHIPPED_SHEET_PANE, SHEET_PANE);
      return applied.includes(folderSwitch) ? withFolderOption(used) : used;
    },
  },
];
for (const { spec, use } of copies) {
  const result = writeCopy(spec);
  if (result.error !== null) console.error(`build-layout: ${result.error}; the layout uses Herdr's ${spec.what}`);
  for (const warning of result.warnings) console.error(`build-layout: ${warning}`);
  if (result.written) layout = use(layout, result.applied);
}

const preview = `layouts/${name}.svg`;
writeAtomic(join(layouts, `${name}.svg`), readFileSync(join(repoRoot, "layouts", "Argus.svg"), "utf8"));
writeAtomic(target, JSON.stringify({ ...layout, preview, generated_by: MARKER }, null, 2) + "\n");
console.log(`${name}: ${panels.length} panel(s): ${panels.map((p) => p.label).join(", ") || "none"}`);

// A shown layout that was just renamed would no longer exist, so show the new one.
let shown = null;
if (plan.migrate) {
  try {
    shown = JSON.parse(execFileSync("herdr-app", ["status"], { encoding: "utf8" })).layout;
  } catch {
    shown = null;
  }
}

if (switchTo || shown === LEGACY_NAME) {
  try {
    execFileSync("herdr-app", ["do", "layout.switch", JSON.stringify({ name })], { stdio: "inherit" });
  } catch (error) {
    const reason = error.code === "ENOENT" ? "herdr-app not found" : `herdr-app failed (${error.message})`;
    console.error(`build-layout: ${reason}; switch by hand: herdr-app do layout.switch '{"name":"${name}"}'`);
    process.exit(1);
  }
}
