import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, rmSync, chmodSync, symlinkSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/build-layout.mjs", import.meta.url));
const MAIN = { id: "root", type: "row", children: [{ id: "work", type: "column", children: [{ id: "tabs", type: "block" }, { id: "work-body", type: "row", children: [] }] }] };

function home({ main = MAIN, mods = true, toolbar = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "argus-build-"));
  mkdirSync(join(dir, "layouts"));
  if (main !== null) writeFileSync(join(dir, "layouts", "main.json"), typeof main === "string" ? main : JSON.stringify(main));
  if (mods) mkdirSync(join(dir, "mods"));
  if (mods && toolbar) {
    mkdirSync(join(dir, "mods", "argus-toolbar"));
    writeFileSync(join(dir, "mods", "argus-toolbar", "main.js"), "");
  }
  return dir;
}
const run = (dir, ...args) =>
  spawnSync(process.execPath, [script, ...args], { env: { PATH: "/usr/bin:/bin", HERDR_APP_HOME: dir }, encoding: "utf8" });

test("missing main.json: clear message, nothing written", () => {
  const dir = home({ main: null });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^build-layout: cannot read .*main\.json/m);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
  assert.equal(readdirSync(join(dir, "layouts")).includes("Argus.json"), false);
});

test("invalid main.json: clear message", () => {
  const r = run(home({ main: "{bad" }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^build-layout: cannot read .*main\.json/m);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
});

test("missing mods folder: asks to install the toolbar", () => {
  const r = run(home({ mods: false }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /install the toolbar first/);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
});

test("--switch without herdr-app: clear message after writing", () => {
  const dir = home();
  const r = run(dir, "--switch");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /herdr-app not found/);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
  assert.equal(readdirSync(join(dir, "layouts")).includes("Argus.json"), true);
});

const names = (dir) => readdirSync(join(dir, "layouts")).sort();

test("writes layouts/Argus.json", () => {
  const dir = home();
  assert.equal(run(dir).status, 0);
  assert.deepEqual(names(dir), ["Argus.json", "Argus.svg", "main.json"]);
  assert.equal(JSON.parse(readFileSync(join(dir, "layouts", "Argus.json"), "utf8")).generated_by, "argus");
});

test("renames a generated argus.json to Argus.json and leaves one file", () => {
  const dir = home();
  writeFileSync(join(dir, "layouts", "argus.json"), JSON.stringify({ id: "old", generated_by: "argus" }));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(names(dir), ["Argus.json", "Argus.svg", "main.json"]);
  assert.equal(JSON.parse(readFileSync(join(dir, "layouts", "Argus.json"), "utf8")).id, "root");
});

test("rebuilds the Argus layout after Herdr wrote it again without the marker", () => {
  const dir = home();
  assert.equal(run(dir).status, 0);
  const file = join(dir, "layouts", "Argus.json");
  const { generated_by: _marker, ...rewritten } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...rewritten, link_handlers: ["my-viewer"] }));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).generated_by, "argus");
});

test("refuses an argus.json it did not write", () => {
  const dir = home();
  writeFileSync(join(dir, "layouts", "argus.json"), JSON.stringify({ id: "mine" }));
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /argus\.json was not written by this script/);
  assert.deepEqual(names(dir), ["argus.json", "main.json"]);
  assert.equal(JSON.parse(readFileSync(join(dir, "layouts", "argus.json"), "utf8")).id, "mine");
});

test("sets the preview picture and copies it next to the layout", () => {
  const dir = home();
  assert.equal(run(dir).status, 0);
  assert.equal(JSON.parse(readFileSync(join(dir, "layouts", "Argus.json"), "utf8")).preview, "layouts/Argus.svg");
  assert.match(readFileSync(join(dir, "layouts", "Argus.svg"), "utf8"), /^<svg /);
});

test("a layout that already has the argus blocks: clear message, nothing written", () => {
  const dir = home({ main: { ...MAIN, children: [{ id: "argus-toolbar", type: "block" }, ...MAIN.children] } });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /main\.json already contains argus blocks; nothing written/);
  assert.doesNotMatch(r.stderr, /changed shape/);
  assert.equal(readdirSync(join(dir, "layouts")).includes("Argus.json"), false);
});

test("keeps an existing layout state file", () => {
  const dir = home();
  mkdirSync(join(dir, "layouts", ".state"));
  writeFileSync(join(dir, "layouts", ".state", "argus.json"), '{"theme":"x"}');
  assert.equal(run(dir).status, 0);
  assert.equal(readFileSync(join(dir, "layouts", ".state", "argus.json"), "utf8"), '{"theme":"x"}');
});

const toolbarPx = (dir) => {
  const find = (node) => (node.id === "argus-toolbar" ? node : (node.children ?? []).map(find).find(Boolean));
  return find(JSON.parse(readFileSync(join(dir, "layouts", "Argus.json"), "utf8"))).size.px;
};
const withPanel = (dir, label = "Usage") => {
  mkdirSync(join(dir, "mods", "argus-claude-usage"));
  writeFileSync(join(dir, "mods", "argus-claude-usage", "mod.json"), JSON.stringify({ panel: { label, icon: "icons/x.svg" } }));
};

test("sizes the toolbar for the display set in argus.json", () => {
  const dir = home();
  withPanel(dir);
  assert.equal(run(dir).status, 0);
  const both = toolbarPx(dir);
  rmSync(join(dir, "layouts", "Argus.json"));
  writeFileSync(join(dir, "argus.json"), JSON.stringify({ toolbar: { display: "icons" } }));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(toolbarPx(dir), 10 + 16 + 16);
  assert.equal(both, 10 + 16 + 16 + 7 * 5);
});

test("an unreadable argus.json gives the default display and a warning", () => {
  const dir = home();
  withPanel(dir);
  writeFileSync(join(dir, "argus.json"), "{bad");
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(toolbarPx(dir), 10 + 16 + 16 + 7 * 5);
  assert.match(r.stderr, /^build-layout: argus\.json: .*; an invalid setting uses its default/m);
});

test("the preview svg is replaced atomically, never written through a link", () => {
  const dir = home();
  const victim = join(dir, "victim.svg");
  writeFileSync(victim, "keep");
  symlinkSync(victim, join(dir, "layouts", "Argus.svg"));
  assert.equal(run(dir).status, 0);
  assert.equal(readFileSync(victim, "utf8"), "keep");
  assert.equal(lstatSync(join(dir, "layouts", "Argus.svg")).isSymbolicLink(), false);
  assert.match(readFileSync(join(dir, "layouts", "Argus.svg"), "utf8"), /^<svg /);
  assert.deepEqual(names(dir), ["Argus.json", "Argus.svg", "main.json"]);
});

// The copies of Herdr 0.1.19's sheet mods: every shipped file, with the patches per file.
const SHEET_MAIN = {
  id: "root",
  type: "row",
  options: { pane_gaps: { kind: "choice", default: "off", choices: [] } },
  children: [
    {
      id: "sidebar",
      type: "column",
      children: [
        { id: "sidebar-top", type: "block", content: { mod: "sheet-side", props: { part: "top" } } },
        { id: "spaces", type: "block", content: { mod: "sheet-side", props: { part: "spaces" } } },
        { id: "agents", type: "block", content: { mod: "sheet-side", props: { part: "agents" } } },
      ],
    },
    {
      id: "work",
      type: "column",
      children: [
        { id: "tabs", type: "block", content: { mod: "sheet-tabs" } },
        {
          id: "work-body",
          type: "row",
          children: [
            {
              id: "sheet",
              type: "row",
              children: [
                { id: "main", type: "block", content: { tab: "active", pane: { header: { content: { mod: "sheet-pane" } } } } },
                { id: "panel", type: "column", hidden: true, children: [] },
              ],
            },
          ],
        },
      ],
    },
  ],
};
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const SHEET_PANE_MAIN = `import { View, div } from "gpui-kit";
import { panes, props, run, theme, home } from "herdr";
export default class Pane extends View {
  render() {
    const p = panes()[0];
    const name = p.name || p.title || "terminal";
    return div()
      .child(div().flex_none().truncate().max_w(260).child(name))
      .child(div().flex_1().truncate().child(folder(p.cwd)));
  }
}
`;
const SHEET_TABS_MAIN = `import { View, svg } from "gpui-kit";
import { panes, run } from "herdr";
import { SIDEBAR } from "./sidebar.js";
export default class SheetTabs extends View {
  init() {
    this.pressed = null;
  }
  onRowSize(width) {
    this.rowWidth = width;
  }
  render() {
    const lead = panes()[0];
    const program = lead?.program;
    return svg(\`mods/sheet-tabs/foot-left.svg\`).child(String(program) + SIDEBAR);
  }
}
`;
function writeMod(dir, name, files) {
  mkdirSync(join(dir, "mods", name), { recursive: true });
  for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, "mods", name, path), text);
}
function withSheet({ groups = true, devServers = false, spaces = fixture("sheet-spaces.txt"), pane = SHEET_PANE_MAIN } = {}) {
  const dir = home({ main: SHEET_MAIN });
  if (groups) writeMod(dir, "argus-space-groups", { "main.js": "" });
  if (devServers) writeMod(dir, "argus-dev-servers", { "main.js": "" });
  const helpers = { "gpui-kit.d.ts": "// types", "jsconfig.json": "{}" };
  writeMod(dir, "sheet-side", {
    ...helpers,
    "mod.json": JSON.stringify({ place: "none" }),
    "main.js": fixture("sheet-side-main.txt"),
    "spaces.js": spaces,
    "agents.js": fixture("sheet-agents.txt"),
    "menus.js": 'export const MENU = { mod: "sheet-side" };\n',
  });
  writeMod(dir, "sheet-tabs", { ...helpers, "mod.json": JSON.stringify({ place: "none", title: "Sheet tabs" }), "main.js": SHEET_TABS_MAIN, "sidebar.js": 'export const SIDEBAR = "sidebar";\n', "foot-left.svg": "<svg/>" });
  writeMod(dir, "sheet-pane", { ...helpers, "mod.json": JSON.stringify({ place: "none", title: "Sheet pane header" }), "main.js": pane });
  return dir;
}
const builtLayout = (dir) => JSON.parse(readFileSync(join(dir, "layouts", "Argus.json"), "utf8"));
const copyText = (dir, mod, path) => readFileSync(join(dir, "mods", mod, path), "utf8");
const blockMod = (layout, id) => {
  const find = (node) => (node.id === id ? node : (node.children ?? []).map(find).find(Boolean));
  return find(layout).content;
};

test("sheet side: copies every shipped file but the editor helpers, and the layout uses the copy in each part", () => {
  const dir = withSheet();
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const files = readdirSync(join(dir, "mods", "argus-sheet-side")).sort();
  for (const name of ["main.js", "spaces.js", "agents.js", "menus.js", "mod.json", "space-groups-view.js", "agent-accounts-view.js"]) assert.ok(files.includes(name), name);
  assert.equal(files.includes("gpui-kit.d.ts"), false);
  assert.equal(files.includes("jsconfig.json"), false);
  assert.deepEqual(JSON.parse(copyText(dir, "argus-sheet-side", "mod.json")), { place: "none", title: "Sidebar (Argus)", generated_by: "argus" });
  const layout = builtLayout(dir);
  for (const id of ["sidebar-top", "spaces", "agents"]) assert.equal(blockMod(layout, id).mod, "argus-sheet-side", id);
  assert.deepEqual(blockMod(layout, "spaces").props, { part: "spaces" });
});

test("sheet side: puts the branch text behind a switch, adds the groups and the account hooks, and opens its menus on itself", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  const spaces = copyText(dir, "argus-sheet-side", "spaces.js");
  assert.match(spaces, /^    const where = argusBranchShown\(\) \? /m);
  assert.match(spaces, /argusInit\(this, cx, "argus-sheet-side"\);/);
  assert.match(spaces, /mod: "argus-sheet-side"/);
  assert.match(copyText(dir, "argus-sheet-side", "main.js"), /argusNewGroupButton\(this\.spaces, t\)/);
  assert.match(copyText(dir, "argus-sheet-side", "main.js"), /mod: "argus-sheet-side"/);
  assert.match(copyText(dir, "argus-sheet-side", "menus.js"), /mod: "argus-sheet-side"/);
  assert.match(copyText(dir, "argus-sheet-side", "agents.js"), /argusAccountsInit\(this, cx\);/);
});

test("sheet side: without argus-space-groups the copy has no groups and still has the account hooks", () => {
  const dir = withSheet({ groups: false });
  const r = run(dir);
  assert.equal(r.stderr, "");
  assert.doesNotMatch(copyText(dir, "argus-sheet-side", "spaces.js"), /argusInit/);
  assert.equal(existsSync(join(dir, "mods", "argus-sheet-side", "space-groups-view.js")), false);
  assert.match(copyText(dir, "argus-sheet-side", "agents.js"), /argusAccountsInit/);
});

test("sheet side: group anchors that moved leave out the groups only, with a warning", () => {
  const dir = withSheet({ spaces: fixture("sheet-spaces.txt").replace("    this.machines = [];", "    this.machines = new Array();") });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: the groups hooks do not apply .*; the sidebar has no groups$/m);
  assert.doesNotMatch(copyText(dir, "argus-sheet-side", "spaces.js"), /argusInit/);
  assert.match(copyText(dir, "argus-sheet-side", "spaces.js"), /const where = argusBranchShown\(\)/);
  assert.match(copyText(dir, "argus-sheet-side", "agents.js"), /argusAccountsInit/);
  assert.equal(blockMod(builtLayout(dir), "spaces").mod, "argus-sheet-side");
});

test("sheet side: a space list without its branch text keeps the copy with its groups and account hooks, without the switch", () => {
  const dir = withSheet({ spaces: fixture("sheet-spaces.txt").replace("gitTail(g", "spaceTail(g") });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: Herdr's sidebar changed \(.*\); the space rows show the repo and branch$/m);
  const spaces = copyText(dir, "argus-sheet-side", "spaces.js");
  assert.doesNotMatch(spaces, /argusBranchShown/);
  assert.match(spaces, /argusInit\(this, cx, "argus-sheet-side"\);/);
  assert.match(copyText(dir, "argus-sheet-side", "agents.js"), /argusAccountsInit/);
  const layout = builtLayout(dir);
  assert.equal(blockMod(layout, "spaces").mod, "argus-sheet-side");
  assert.deepEqual(Object.keys(layout.options), ["pane_gaps", "argus_pane_folder"]);
});

test("sheet side: with argus-dev-servers the space rows end with the server dot, and its files come along", () => {
  const dir = withSheet({ devServers: true });
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const spaces = copyText(dir, "argus-sheet-side", "spaces.js");
  assert.match(spaces, /^import \{ argusServerDot \} from "\.\/space-servers-view\.js";$/m);
  assert.match(spaces, /^\s+\.children\(argusServerDot\(w, t\)\),$/m);
  assert.match(spaces, /argusInit\(this, cx, "argus-sheet-side"\);/);
  for (const name of ["space-servers-view.js", "space-servers.js", "values.js", "mod-switch.js", "argus-file.js", "paths.js"]) {
    assert.equal(copyText(dir, "argus-sheet-side", name), readFileSync(new URL(`../lib/${name}`, import.meta.url), "utf8"), name);
  }
});

test("sheet side: without argus-dev-servers the space rows have no server dot", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  assert.doesNotMatch(copyText(dir, "argus-sheet-side", "spaces.js"), /argusServerDot/);
  assert.equal(existsSync(join(dir, "mods", "argus-sheet-side", "space-servers-view.js")), false);
  assert.equal(existsSync(join(dir, "mods", "argus-sheet-side", "space-servers.js")), false);
});

test("sheet side: a space row without its git tail leaves out the server dot only, with a warning", () => {
  const dir = withSheet({ devServers: true, spaces: fixture("sheet-spaces.txt").replace(": div().flex_1()),", ": null),") });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: the dev server dots do not apply .*; the space rows show no dev server dots$/m);
  assert.doesNotMatch(copyText(dir, "argus-sheet-side", "spaces.js"), /argusServerDot/);
  assert.match(copyText(dir, "argus-sheet-side", "spaces.js"), /argusInit/);
});

test("sheet tabs: copies the mod with its pictures, the account hooks and its own asset paths", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  assert.equal(copyText(dir, "argus-sheet-tabs", "foot-left.svg"), "<svg/>");
  assert.equal(copyText(dir, "argus-sheet-tabs", "sidebar.js"), 'export const SIDEBAR = "sidebar";\n');
  const main = copyText(dir, "argus-sheet-tabs", "main.js");
  assert.match(main, /mods\/argus-sheet-tabs\/foot-left\.svg/);
  assert.match(main, /const program = argusProgram\(this/);
  assert.equal(blockMod(builtLayout(dir), "tabs").mod, "argus-sheet-tabs");
});

test("sheet tabs: the toolbar uses the shared width only when the tab row copy writes it", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  assert.match(copyText(dir, "argus-sheet-tabs", "main.js"), /argusTabWidth\(width\)/);
  assert.equal(blockMod(builtLayout(dir), "argus-toolbar").props.tabRoom, true);
});

test("sheet tabs: a row that no longer stores its width keeps the account icons and the toolbar's labels", () => {
  const dir = withSheet();
  writeFileSync(join(dir, "mods", "sheet-tabs", "main.js"), SHEET_TABS_MAIN.replace("this.rowWidth = width;", "this.width = width;"));
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: the tab width hook does not apply \(expected one row width line, found 0\); the toolbar keeps its labels and does not hide buttons$/m);
  assert.match(copyText(dir, "argus-sheet-tabs", "main.js"), /const program = argusProgram\(this/);
  assert.ok(!existsSync(join(dir, "mods", "argus-sheet-tabs", "tab-width.js")));
  assert.equal(blockMod(builtLayout(dir), "argus-toolbar").props.tabRoom, undefined);
});

test("sheet pane: the header copy shows mod titles and the folder switch, which the layout declares", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  const main = copyText(dir, "argus-sheet-pane", "main.js");
  assert.match(main, /paneTitle\(p\)/);
  assert.match(main, /argusFolderShown\(\)/);
  const layout = builtLayout(dir);
  assert.equal(blockMod(layout, "main").pane.header.content.mod, "argus-sheet-pane");
  assert.deepEqual(Object.keys(layout.options), ["pane_gaps", "argus_space_branch", "argus_pane_folder"]);
});

test("sheet pane: a header without the folder element keeps the copy, without the switch", () => {
  const dir = withSheet({ pane: SHEET_PANE_MAIN.replace(".child(folder(p.cwd))", '.child("")') });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: Herdr's pane header changed \(expected one folder element, found 0\); the pane headers always show the folder$/m);
  const layout = builtLayout(dir);
  assert.equal(blockMod(layout, "main").pane.header.content.mod, "argus-sheet-pane");
  assert.deepEqual(Object.keys(layout.options), ["pane_gaps", "argus_space_branch"]);
});

test("sheet copies: the Argus panel sits in the sheet, after Herdr's panel", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  const layout = builtLayout(dir);
  const sheet = layout.children[1].children[1].children[0];
  assert.deepEqual(sheet.children.map((child) => child.id), ["main", "panel", "argus-panel"]);
});

test("sheet side: a shipped file with the name of an Argus helper leaves out that step, with a warning", () => {
  const dir = withSheet();
  writeFileSync(join(dir, "mods", "sheet-side", "agent-accounts.js"), "export const HERDR = true;\n");
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: Herdr's mod has its own agent-accounts\.js; the agents list shows Herdr's icons$/m);
  assert.equal(copyText(dir, "argus-sheet-side", "agent-accounts.js"), "export const HERDR = true;\n");
  assert.doesNotMatch(copyText(dir, "argus-sheet-side", "agents.js"), /argusAccountsInit/);
  assert.match(copyText(dir, "argus-sheet-side", "spaces.js"), /argusInit/);
});

test("a symlinked mod folder still gives its panel to the toolbar", () => {
  const dir = home();
  const real = mkdtempSync(join(tmpdir(), "argus-linked-mod-"));
  writeFileSync(join(real, "mod.json"), JSON.stringify({ panel: { label: "Linked panel", icon: "icons/x.svg" } }));
  symlinkSync(real, join(dir, "mods", "argus-linked"));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 panel\(s\): Linked panel/);
});

test("a symlink to a file in mods is no mod and no panel", () => {
  const dir = home();
  const file = join(dir, "note.txt");
  writeFileSync(file, "x");
  symlinkSync(file, join(dir, "mods", "argus-note"));
  symlinkSync(join(dir, "missing"), join(dir, "mods", "argus-broken"));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /0 panel\(s\)/);
});

test("a copy drops files that the shipped mod and the script no longer write", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  const copy = join(dir, "mods", "argus-sheet-side");
  writeFileSync(join(copy, "removed.js"), "x");
  mkdirSync(join(copy, "old-dir", "deeper"), { recursive: true });
  writeFileSync(join(copy, "old-dir", "deeper", "gone.js"), "x");
  assert.equal(run(dir).status, 0);
  assert.equal(existsSync(join(copy, "removed.js")), false);
  assert.equal(existsSync(join(copy, "old-dir")), false);
  for (const kept of ["main.js", "spaces.js", "agents.js", "menus.js", "mod.json", "space-groups-view.js", "agent-accounts-view.js"]) assert.ok(existsSync(join(copy, kept)), kept);
});

test("a folder that the script did not write keeps every file", () => {
  const dir = withSheet();
  writeMod(dir, "argus-sheet-side", { "mod.json": '{ "title": "Mine" }', "keep.js": "x" });
  const r = run(dir);
  assert.match(r.stderr, /was not written by this script/);
  assert.ok(existsSync(join(dir, "mods", "argus-sheet-side", "keep.js")));
});

test("a written layout leaves no temporary file behind", () => {
  const dir = withSheet();
  assert.equal(run(dir).status, 0);
  assert.deepEqual(readdirSync(join(dir, "layouts")).filter((f) => f.endsWith(".tmp")), []);
  assert.deepEqual(readdirSync(join(dir, "mods", "argus-sheet-pane")).filter((f) => f.endsWith(".tmp")), []);
});

const paneMod = (dir) => blockMod(builtLayout(dir), "main").pane.header.content.mod;

test("sheet pane: a changed shipped header keeps the shipped one, with a message", () => {
  const dir = withSheet({ pane: SHEET_PANE_MAIN.replace("const name =", "const label =") });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: Herdr's pane header changed .*; the layout uses Herdr's pane header/m);
  assert.equal(existsSync(join(dir, "mods", "argus-sheet-pane")), false);
  assert.equal(paneMod(dir), "sheet-pane");
});

test("sheet pane: a run after a Herdr update writes the copy again", () => {
  const dir = withSheet();
  run(dir);
  writeFileSync(join(dir, "mods", "sheet-pane", "main.js"), SHEET_PANE_MAIN.replace('"terminal"', '"console"'));
  assert.equal(run(dir).status, 0);
  assert.match(copyText(dir, "argus-sheet-pane", "main.js"), /"console"/);
});

test("sheet pane: an empty folder is used, and a copy that stopped after its mod.json is written again", () => {
  const empty = withSheet();
  mkdirSync(join(empty, "mods", "argus-sheet-pane"));
  assert.equal(run(empty).status, 0);
  assert.equal(paneMod(empty), "argus-sheet-pane");
  const half = withSheet();
  writeMod(half, "argus-sheet-pane", { "mod.json": JSON.stringify({ generated_by: "argus" }) });
  assert.equal(run(half).status, 0);
  assert.match(copyText(half, "argus-sheet-pane", "main.js"), /paneTitle/);
});

test("sheet pane: a patched header that does not parse keeps the shipped one, with a message", () => {
  const dir = withSheet({ pane: SHEET_PANE_MAIN + "const broken = ;\n" });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /the patched pane header .*does not parse/);
  assert.equal(existsSync(join(dir, "mods", "argus-sheet-pane", "main.js")), false);
  assert.equal(paneMod(dir), "sheet-pane");
});

test("sheet pane: a folder it cannot write keeps the shipped one, with a message", () => {
  const dir = withSheet();
  writeMod(dir, "argus-sheet-pane", { "mod.json": JSON.stringify({ generated_by: "argus" }) });
  chmodSync(join(dir, "mods", "argus-sheet-pane", "mod.json"), 0o444);
  chmodSync(join(dir, "mods", "argus-sheet-pane"), 0o555);
  const r = run(dir);
  chmodSync(join(dir, "mods", "argus-sheet-pane"), 0o755);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: cannot write .*argus-sheet-pane.*; the layout uses Herdr's pane header/m);
  assert.equal(paneMod(dir), "sheet-pane");
});

test("sheet pane: a folder this script did not write, and a symbolic link, are left alone", () => {
  const foreign = withSheet();
  writeMod(foreign, "argus-sheet-pane", { "main.js": "// someone else's" });
  const r = run(foreign);
  assert.match(r.stderr, /argus-sheet-pane exists and was not written by this script; the layout uses Herdr's pane header/);
  assert.equal(copyText(foreign, "argus-sheet-pane", "main.js"), "// someone else's");
  assert.equal(paneMod(foreign), "sheet-pane");
  const linked = withSheet();
  const elsewhere = mkdtempSync(join(tmpdir(), "argus-elsewhere-"));
  symlinkSync(elsewhere, join(linked, "mods", "argus-sheet-pane"));
  const l = run(linked);
  assert.equal(l.status, 0, l.stderr);
  assert.match(l.stderr, /argus-sheet-pane is a symbolic link; the layout uses Herdr's pane header/);
  assert.deepEqual(readdirSync(elsewhere), []);
});

test("sheet side: a copy folder it cannot read keeps the shipped sidebar, and the other copies are written", () => {
  const dir = withSheet();
  writeMod(dir, "argus-sheet-side", { "mod.json": JSON.stringify({ generated_by: "argus" }) });
  chmodSync(join(dir, "mods", "argus-sheet-side"), 0o000);
  const r = run(dir);
  chmodSync(join(dir, "mods", "argus-sheet-side"), 0o755);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: cannot read .*argus-sheet-side.*; the layout uses Herdr's sidebar/m);
  assert.equal(blockMod(builtLayout(dir), "spaces").mod, "sheet-side");
  assert.equal(paneMod(dir), "argus-sheet-pane");
});

const LEGACY = ["argus-spaces", "argus-agent-list", "argus-tabs", "argus-pane"];

test("the unused earlier copies of Herdr's sidebar, agents list, tab row and pane header are removed when this script wrote them", () => {
  const dir = withSheet();
  for (const name of LEGACY) writeMod(dir, name, { "mod.json": JSON.stringify({ generated_by: "argus" }), "main.js": "" });
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  for (const name of LEGACY) {
    assert.equal(existsSync(join(dir, "mods", name)), false, name);
    assert.match(r.stdout, new RegExp(`^removed mods/${name}$`, "m"));
  }
  assert.equal(existsSync(join(dir, "mods", "argus-sheet-side", "main.js")), true);
});

test("an earlier copy that this script did not write, or a link with that name, stays", () => {
  const dir = withSheet();
  writeMod(dir, "argus-spaces", { "mod.json": JSON.stringify({ title: "Mine" }), "main.js": "" });
  writeMod(dir, "argus-agent-list", { "main.js": "" });
  const target = mkdtempSync(join(tmpdir(), "argus-legacy-link-"));
  writeFileSync(join(target, "mod.json"), JSON.stringify({ generated_by: "argus" }));
  symlinkSync(target, join(dir, "mods", "argus-tabs"));
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(dir, "mods", "argus-spaces", "main.js")), true);
  assert.equal(existsSync(join(dir, "mods", "argus-agent-list", "main.js")), true);
  assert.equal(lstatSync(join(dir, "mods", "argus-tabs")).isSymbolicLink(), true);
  assert.equal(existsSync(join(target, "mod.json")), true);
  assert.doesNotMatch(r.stdout, /^removed mods\//m);
});

const FILES_MAIN = `import { View, div, svg } from "gpui-kit";
import { panes, focused, readTextFile, theme, props } from "herdr";
const under = (root, path) => \`\${root.endsWith("/") ? root : root + "/"}\${path}\`;
export default class Files extends View {
  show(path, cx) {
    const context = this.context, root = this.root, on = this.on;
  }
  render() {
    const entry = { dir: false }, path = "a.md";
    return div()
      .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
      .child(svg(\`mods/files/file.svg\`));
  }
}
`;
const FILES_LAYOUT = {
  ...MAIN,
  children: [{ id: "files", type: "block", content: { mod: "files", props: { bare: true } } }, ...MAIN.children],
};
function withFiles({ markdown = true, main = FILES_MAIN } = {}) {
  const dir = home({ main: FILES_LAYOUT });
  if (markdown) writeMod(dir, "argus-markdown", { "mod.json": JSON.stringify({ place: "none" }), "main.js": "" });
  writeMod(dir, "files", { "gpui-kit.d.ts": "// types", "mod.json": JSON.stringify({ place: "none" }), "main.js": main, "file.svg": "<svg/>" });
  return dir;
}

test("files: with argus-markdown the Files panel is a copy whose file clicks open the Markdown preview", () => {
  const dir = withFiles();
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, "");
  const main = copyText(dir, "argus-files", "main.js");
  assert.match(main, /^import \{ argusOpenMarkdown \} from "\.\/markdown-open\.js";$/m);
  assert.match(main, /: \(argusOpenMarkdown\(under\(this\.root, path\), this\.on\) \|\| this\.show\(path, cx\)\)\)$/m);
  assert.match(main, /svg\(`mods\/argus-files\/file\.svg`\)/);
  assert.equal(copyText(dir, "argus-files", "file.svg"), "<svg/>");
  assert.equal(existsSync(join(dir, "mods", "argus-files", "gpui-kit.d.ts")), false);
  for (const name of ["markdown-open.js", "markdown-target.js", "mod-switch.js", "argus-file.js", "paths.js", "values.js"]) {
    assert.equal(copyText(dir, "argus-files", name), readFileSync(new URL(`../lib/${name}`, import.meta.url), "utf8"), name);
  }
  assert.deepEqual(JSON.parse(copyText(dir, "argus-files", "mod.json")), { place: "none", title: "Files (Argus)", generated_by: "argus" });
  const files = blockMod(builtLayout(dir), "files");
  assert.equal(files.mod, "argus-files");
  assert.deepEqual(files.props, { bare: true });
});

test("files: without argus-markdown the layout keeps Herdr's Files panel", () => {
  const dir = withFiles({ markdown: false });
  assert.equal(run(dir).status, 0);
  assert.equal(existsSync(join(dir, "mods", "argus-files")), false);
  assert.equal(blockMod(builtLayout(dir), "files").mod, "files");
});

test("files: a Files panel whose click changed keeps Herdr's panel in the layout, with a warning", () => {
  const dir = withFiles({ main: FILES_MAIN.replace("this.show(path, cx))", "this.open(path, cx))") });
  const r = run(dir);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^build-layout: the Markdown preview hook does not apply \(.*\); the layout uses Herdr's Files panel$/m);
  assert.doesNotMatch(copyText(dir, "argus-files", "main.js"), /argusOpenMarkdown/);
  assert.equal(existsSync(join(dir, "mods", "argus-files", "markdown-open.js")), false);
  assert.equal(blockMod(builtLayout(dir), "files").mod, "files");
});

test("files: without argus-markdown an earlier Files copy is removed when this script wrote it", () => {
  const dir = withFiles();
  assert.equal(run(dir).status, 0);
  rmSync(join(dir, "mods", "argus-markdown"), { recursive: true });
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^removed mods\/argus-files$/m);
  assert.equal(existsSync(join(dir, "mods", "argus-files")), false);
  assert.equal(blockMod(builtLayout(dir), "files").mod, "files");
});

test("files: a folder named argus-files that this script did not write stays", () => {
  const dir = withFiles({ markdown: false });
  writeMod(dir, "argus-files", { "mod.json": JSON.stringify({ title: "Mine" }), "main.js": "" });
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(dir, "mods", "argus-files", "main.js")), true);
  assert.doesNotMatch(r.stdout, /^removed mods\//m);
});
