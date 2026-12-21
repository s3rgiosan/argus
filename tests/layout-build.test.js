import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLayout, isArgusLayout, linkHandlersFor, panelsFromManifests, STAY_AWAKE_WIDTH, JOBS_ENGINE_ID, DEV_SERVERS_ID, ArgusBlocksError } from "../scripts/layout-build.mjs";
import { toolbarWidthFor } from "../scripts/toolbar-seed.mjs";

const main = () => ({
  id: "root",
  type: "row",
  titlebar: "none",
  children: [
    { id: "sidebar", type: "column", size: { px: 268 }, children: [{ id: "spaces", type: "block", content: { mod: "spaces" } }] },
    {
      id: "work",
      type: "column",
      children: [
        { id: "tabs", type: "block", size: { px: 42 }, content: { mod: "tabs" } },
        {
          id: "work-body",
          type: "row",
          children: [
            { id: "main", type: "block", content: { tab: "active" } },
            { id: "panel", type: "column", size: { px: 372 }, children: [{ id: "panel-body", type: "stack", children: [] }] },
          ],
        },
        { id: "status", type: "block", size: { px: 28 }, content: { mod: "workspace-status" } },
      ],
    },
  ],
});

const panels = [
  { id: "argus-claude-usage", label: "Usage", icon: "mods/argus-claude-usage/usage.svg" },
  { id: "ports", label: "Ports", icon: "mods/ports/ports.svg" },
];

const find = (node, id) => {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
};

test("wraps the tabs block in a row with the toolbar", () => {
  const out = buildLayout(main(), panels);
  const row = find(out, "argus-tabs-row");
  assert.equal(row.type, "row");
  assert.deepEqual(row.size, { px: 42 });
  assert.equal(row.resizable, false);
  assert.deepEqual(row.children.map((c) => [c.id, c.size]), [["tabs", { weight: 1 }], ["argus-toolbar", { px: toolbarWidthFor(panels, "both") }], ["argus-stay-awake", { px: STAY_AWAKE_WIDTH }]]);
  assert.deepEqual(find(out, "argus-stay-awake").content, { mod: "argus-stay-awake" });
  assert.deepEqual(find(out, "argus-toolbar").content, {
    mod: "argus-toolbar",
    props: { panel: "argus-panel", stack: "argus-panels", buttons: panels },
  });
  assert.deepEqual(find(out, "work").children.map((c) => c.id), ["argus-tabs-row", "work-body", "status"]);
});

test("adds a hidden panel column with one block per panel", () => {
  const out = buildLayout(main(), panels);
  const body = find(out, "work-body");
  assert.deepEqual(body.children.map((c) => c.id), ["main", "panel", "argus-panel"]);
  const column = find(out, "argus-panel");
  assert.deepEqual([column.type, column.size, column.hidden], ["column", { px: 372 }, true]);
  assert.deepEqual([column.min, column.max], [280, 900]);
  const stack = find(out, "argus-panels");
  assert.equal(stack.type, "stack");
  assert.equal(stack.active, "argus-claude-usage");
  assert.deepEqual(stack.children.map((c) => [c.id, c.content]), [
    ["argus-claude-usage", { mod: "argus-claude-usage", props: { bare: true } }],
    ["ports", { mod: "ports", props: { bare: true } }],
  ]);
});

test("the panel column copies size, min and max from Herdr's panel block", () => {
  const source = main();
  Object.assign(find(source, "panel"), { size: { px: 412 }, min: 300, max: 760 });
  const column = find(buildLayout(source, panels), "argus-panel");
  assert.deepEqual([column.size, column.min, column.max], [{ px: 412 }, 300, 760]);
});

test("the panel column falls back to 368, 280 and 900 without a Herdr panel block", () => {
  const source = main();
  const body = find(source, "work-body");
  body.children = body.children.filter((child) => child.id !== "panel");
  const column = find(buildLayout(source, panels), "argus-panel");
  assert.deepEqual([column.size, column.min, column.max], [{ px: 368 }, 280, 900]);
});

test("a Herdr panel block with only a size keeps the default min and max", () => {
  const source = main();
  find(source, "panel").size = { px: 401 };
  const column = find(buildLayout(source, panels), "argus-panel");
  assert.deepEqual([column.size, column.min, column.max], [{ px: 401 }, 280, 900]);
});

test("a Herdr panel block sized by weight is copied as it is", () => {
  const source = main();
  Object.assign(find(source, "panel"), { size: { weight: 2 }, min: 250 });
  const column = find(buildLayout(source, panels), "argus-panel");
  assert.deepEqual([column.size, column.min, column.max], [{ weight: 2 }, 250, 900]);
});

test("the copied panel size does not share objects with the input", () => {
  const source = main();
  Object.assign(find(source, "panel"), { size: { px: 377 } });
  const column = find(buildLayout(source, panels), "argus-panel");
  column.size.px = 1;
  assert.equal(find(source, "panel").size.px, 377);
});

test("same input, same output; input unchanged", () => {
  const input = main();
  const copy = structuredClone(input);
  assert.deepEqual(buildLayout(input, panels), buildLayout(main(), panels));
  assert.deepEqual(input, copy);
});

test("missing anchors throw", () => {
  const noTabs = main();
  noTabs.children[1].children.shift();
  assert.throws(() => buildLayout(noTabs, panels), /no tabs block/);
  const noBody = main();
  noBody.children[1].children.splice(1, 1);
  assert.throws(() => buildLayout(noBody, panels), /no work-body row/);
});

test("panelsFromManifests keeps mods that declare a panel", () => {
  const out = panelsFromManifests([
    { name: "ports", manifest: { panel: { label: "Ports", icon: "ports.svg" } } },
    { name: "argus-claude-usage", manifest: { panel: { label: "Usage", icon: "usage.svg" } } },
    { name: "spaces", manifest: { place: "left" } },
    { name: "bad", manifest: { panel: { icon: "x.svg" } } },
  ]);
  assert.deepEqual(out, panels);
});

test("panelsFromManifests drops icon paths that leave the mod folder", () => {
  const out = panelsFromManifests([
    { name: "a", manifest: { panel: { label: "A", icon: "../b/x.svg" } } },
    { name: "c", manifest: { panel: { label: "C", icon: "/etc/x.svg" } } },
    { name: "d", manifest: { panel: { label: "D", icon: "icons/ok.svg" } } },
  ]);
  assert.deepEqual(out.map((p) => p.icon), [null, null, "mods/d/icons/ok.svg"]);
});

test("refuses a layout that already contains the argus blocks", () => {
  assert.throws(() => buildLayout(buildLayout(main(), panels), panels), /main\.json already contains argus blocks/);
});

test("refuses a layout that has only the stay-awake block", () => {
  const out = buildLayout(main(), panels);
  const row = find(out, "argus-tabs-row");
  row.children = row.children.filter((c) => c.id !== "argus-toolbar");
  find(out, "work-body").children = find(out, "work-body").children.filter((c) => c.id !== "argus-panel");
  assert.throws(() => buildLayout(out, panels), /main\.json already contains argus blocks/);
});

test("the toolbar and keep-awake blocks drag the window like Herdr's tab bar block", () => {
  const out = buildLayout(main(), panels);
  assert.equal(find(out, "argus-toolbar").window_drag, true);
  assert.equal(find(out, "argus-stay-awake").window_drag, true);
});

test("a tabs block with window_drag keeps it on the first child of the row", () => {
  const source = main();
  find(source, "tabs").window_drag = true;
  assert.equal(find(buildLayout(source, panels), "tabs").window_drag, true);
});

test("the panel column resizes between 280 and 900 px", () => {
  const column = find(buildLayout(main(), panels), "argus-panel");
  assert.deepEqual([column.min, column.max], [280, 900]);
});

test("leaves out the stay-awake block when the mod is not installed", () => {
  const out = buildLayout(main(), panels, { stayAwake: false });
  assert.equal(find(out, "argus-stay-awake"), null);
  assert.deepEqual(find(out, "argus-tabs-row").children.map((c) => c.id), ["tabs", "argus-toolbar"]);
  assert.deepEqual(find(buildLayout(main(), panels, { stayAwake: true }), "argus-tabs-row").children.map((c) => c.id), ["tabs", "argus-toolbar", "argus-stay-awake"]);
});

test("toolbarWidthFor: both counts padding, icon, label and the gaps between buttons", () => {
  assert.equal(toolbarWidthFor(panels, "both"), 10 + 2 * (16 + 16 + 7 * 5) + 3);
  assert.equal(toolbarWidthFor([], "both"), 10);
  assert.equal(toolbarWidthFor([panels[0]], "both"), 10 + (16 + 16 + 7 * 5));
});

test("toolbarWidthFor: labels drop the icon slot, icons drop the label text", () => {
  assert.equal(toolbarWidthFor(panels, "labels"), 10 + 2 * (16 + 7 * 5) + 3);
  assert.equal(toolbarWidthFor(panels, "icons"), 10 + 2 * (16 + 16) + 3);
});

test("toolbarWidthFor: a panel without an icon has no icon slot and keeps its label in icons mode", () => {
  const mixed = [{ id: "a", label: "Usage", icon: "x.svg" }, { id: "b", label: "Ports", icon: null }];
  assert.equal(toolbarWidthFor(mixed, "icons"), 10 + (16 + 16) + (16 + 7 * 5) + 3);
  assert.equal(toolbarWidthFor(mixed, "both"), 10 + (16 + 16 + 7 * 5) + (16 + 7 * 5) + 3);
  assert.equal(toolbarWidthFor(mixed, "labels"), 10 + 2 * (16 + 7 * 5) + 3);
});

test("toolbarWidthFor: an unknown display counts as both", () => {
  assert.equal(toolbarWidthFor(panels, "x"), toolbarWidthFor(panels, "both"));
});

test("buildLayout sizes the toolbar for the given display", () => {
  const out = buildLayout(main(), panels, { display: "icons" });
  assert.deepEqual(find(out, "argus-toolbar").size, { px: toolbarWidthFor(panels, "icons") });
});

test("panelsFromManifests sorts by id ignoring case", () => {
  const entry = (name) => ({ name, manifest: { panel: { label: name } } });
  const out = panelsFromManifests([entry("Zeta"), entry("alpha"), entry("Beta"), entry("beta")]);
  assert.deepEqual(out.map((p) => p.id), ["alpha", "Beta", "beta", "Zeta"]);
});

test("buildLayout adds the jobs engine block only when jobs is true", () => {
  assert.equal(find(buildLayout(main(), panels), JOBS_ENGINE_ID), null);
  const out = buildLayout(main(), panels, { jobs: true });
  assert.deepEqual(find(out, "argus-tabs-row").children.map((c) => c.id), ["tabs", "argus-toolbar", "argus-stay-awake", "argus-jobs-engine"]);
  assert.deepEqual(find(out, JOBS_ENGINE_ID), { id: "argus-jobs-engine", type: "block", size: { px: 0 }, window_drag: true, content: { mod: "argus-jobs", props: { view: "engine" } } });
  assert.deepEqual(find(buildLayout(main(), panels, { stayAwake: false, jobs: true }), "argus-tabs-row").children.map((c) => c.id), ["tabs", "argus-toolbar", "argus-jobs-engine"]);
});

test("buildLayout refuses a main layout that already has argus-jobs-engine", () => {
  const input = main();
  input.children.push({ id: JOBS_ENGINE_ID, type: "block", content: { mod: "argus-jobs" } });
  assert.throws(() => buildLayout(input, panels), ArgusBlocksError);
});

// Herdr 0.1.19: the panes and Herdr's panel sit in a rounded `sheet` row, and layout options restyle the panel.
const sheetMain = () => ({
  id: "root",
  type: "row",
  options: {
    pane_gaps: {
      kind: "choice",
      default: "off",
      choices: [{ value: "off", label: "Off" }, { value: "8", label: "8" }],
      set: { "8": { sheet: { gap: 8 }, panel: { background: "background", padding: 0 } } },
    },
    space_marks: { kind: "choice", default: "color", choices: [] },
  },
  children: [
    {
      id: "work",
      type: "column",
      children: [
        { id: "tabs", type: "block", size: { px: 46 }, content: { mod: "sheet-tabs" } },
        {
          id: "work-body",
          type: "row",
          children: [
            { id: "sheet-left-margin", type: "row", hidden: true, children: [] },
            {
              id: "sheet",
              type: "row",
              children: [
                { id: "main", type: "block", content: { tab: "active" } },
                { id: "panel", type: "column", hidden: true, size: { px: 368 }, min: 280, max: 900, padding: [1, 0], children: [{ id: "panel-body", type: "stack", children: [] }] },
              ],
            },
            { id: "sheet-right-margin", type: "row", children: [] },
          ],
        },
      ],
    },
  ],
});

test("the panel column goes right after Herdr's panel inside the sheet", () => {
  const out = buildLayout(sheetMain(), panels);
  assert.deepEqual(find(out, "sheet").children.map((child) => child.id), ["main", "panel", "argus-panel"]);
  assert.deepEqual(find(out, "work-body").children.map((child) => child.id), ["sheet-left-margin", "sheet", "sheet-right-margin"]);
});

test("the panel column copies the look of Herdr's panel", () => {
  const out = buildLayout(sheetMain(), panels);
  assert.deepEqual(find(out, "argus-panel").padding, [1, 0]);
  assert.equal(find(out, "argus-panel").hidden, true);
});

test("each layout option that restyles Herdr's panel restyles the panel column the same way", () => {
  const main = sheetMain();
  const out = buildLayout(main, panels);
  assert.deepEqual(out.options.pane_gaps.set["8"]["argus-panel"], { background: "background", padding: 0 });
  assert.notEqual(out.options.pane_gaps.set["8"]["argus-panel"], out.options.pane_gaps.set["8"].panel);
  assert.deepEqual(out.options.space_marks, main.options.space_marks);
  assert.equal("argus-panel" in main.options.pane_gaps.set["8"], false);
});

test("beside Herdr's sheet-tabs, the toolbar and keep-awake blocks get the tab row's button line", () => {
  const out = buildLayout(sheetMain(), panels);
  assert.equal(find(out, "argus-toolbar").content.props.tabRow, 35);
  assert.deepEqual(find(out, "argus-stay-awake").content, { mod: "argus-stay-awake", props: { tabRow: 35 } });
  assert.deepEqual(find(out, "argus-stay-awake").size, { px: 38 });
});

test("beside Herdr's older tabs row, the blocks keep their centered look", () => {
  const out = buildLayout(main(), panels);
  assert.equal("tabRow" in find(out, "argus-toolbar").content.props, false);
  assert.deepEqual(find(out, "argus-stay-awake").content, { mod: "argus-stay-awake" });
  assert.deepEqual(find(out, "argus-stay-awake").size, { px: STAY_AWAKE_WIDTH });
});

test("an option that shows, hides or sizes Herdr's panel changes only the look of the panel column", () => {
  const main = sheetMain();
  main.options.pane_gaps.set["8"].panel = { hidden: false, size: { px: 500 }, min: 300, padding: 0 };
  main.options.space_marks.set = { letter: { panel: { hidden: false } } };
  const out = buildLayout(main, panels);
  assert.deepEqual(out.options.pane_gaps.set["8"]["argus-panel"], { padding: 0 });
  assert.equal("argus-panel" in out.options.space_marks.set.letter, false);
});

const sidebarMain = () => {
  const out = sheetMain();
  out.children.unshift({
    id: "sidebar",
    type: "column",
    size: { px: 268 },
    children: [
      { id: "sidebar-top", type: "block", size: { px: 46 }, content: { mod: "sheet-side", props: { part: "top" } } },
      { id: "sidebar-lists", type: "column", children: [] },
      { id: "sidebar-footer", type: "block", size: { px: 32 }, content: { mod: "sheet-side", props: { part: "foot" } } },
    ],
  });
  return out;
};

test("buildLayout puts the dev servers block above the sidebar footer only when devServers is true", () => {
  assert.equal(find(buildLayout(sidebarMain(), panels), DEV_SERVERS_ID), null);
  const out = buildLayout(sidebarMain(), panels, { devServers: true });
  assert.deepEqual(find(out, "sidebar").children.map((c) => c.id), ["sidebar-top", "sidebar-lists", "argus-dev-servers", "sidebar-footer"]);
  assert.deepEqual(find(out, DEV_SERVERS_ID), { id: "argus-dev-servers", type: "block", size: { px: 0 }, min: 0, content: { mod: "argus-dev-servers", props: { part: "sidebar" } } });
});

test("buildLayout puts the dev servers block last in the sidebar when it has no footer", () => {
  const out = buildLayout(main(), panels, { devServers: true });
  assert.deepEqual(find(out, "sidebar").children.map((c) => c.id), ["spaces", "argus-dev-servers"]);
});

test("buildLayout leaves out the dev servers block when the layout has no sidebar column", () => {
  const out = buildLayout(sheetMain(), panels, { devServers: true });
  assert.equal(find(out, DEV_SERVERS_ID), null);
});

test("buildLayout refuses a main layout that already has argus-dev-servers", () => {
  const out = sidebarMain();
  out.children[0].children.push({ id: DEV_SERVERS_ID, type: "block" });
  assert.throws(() => buildLayout(out, panels), ArgusBlocksError);
});

test("linkHandlersFor adds installed Argus mods that declare link rules", () => {
  const entries = [
    { name: "argus-preview", manifest: { link_handlers: [{}] } },
    { name: "argus-tsk", manifest: {} },
    { name: "my-viewer", manifest: { link_handlers: [{}] } },
  ];
  assert.deepEqual(linkHandlersFor(undefined, entries), ["argus-preview"]);
});

test("linkHandlersFor keeps the layout's own entries and their order first", () => {
  const entries = [{ name: "my-viewer", manifest: {} }, { name: "argus-preview", manifest: { link_handlers: [{}] } }];
  assert.deepEqual(linkHandlersFor(["my-viewer", "argus-preview"], entries), ["my-viewer", "argus-preview"]);
  assert.deepEqual(linkHandlersFor(["argus-preview", "my-viewer", "my-viewer"], entries), ["argus-preview", "my-viewer"]);
});

test("linkHandlersFor gives an old mod name its new name in the same place", () => {
  const entries = [{ name: "my-viewer", manifest: {} }, { name: "argus-preview", manifest: { link_handlers: [{}] } }];
  assert.deepEqual(linkHandlersFor(["argus-markdown", "my-viewer"], entries), ["argus-preview", "my-viewer"]);
});

test("linkHandlersFor drops entries of mods that are not installed", () => {
  assert.deepEqual(linkHandlersFor(["gone"], []), []);
});

test("linkHandlersFor ignores a value that is not a list of names", () => {
  assert.deepEqual(linkHandlersFor("x", []), []);
  assert.deepEqual(linkHandlersFor([1, null], []), []);
});

test("isArgusLayout: the marker, or Herdr's rewrite of the Argus layout after it adds a link mod", () => {
  const toolbar = { id: "root", type: "row", children: [{ id: "argus-toolbar", type: "mod" }] };
  assert.equal(isArgusLayout({ ...toolbar, generated_by: "argus" }, "Argus"), true);
  assert.equal(isArgusLayout({ ...toolbar, preview: "layouts/Argus.svg", link_handlers: ["argus-preview"] }, "Argus"), true);
  assert.equal(isArgusLayout({ ...toolbar, preview: "layouts/Argus.svg", generated_by: "someone" }, "Argus"), false);
  assert.equal(isArgusLayout({ ...toolbar, preview: "layouts/Other.svg" }, "Argus"), false);
  assert.equal(isArgusLayout({ id: "root", type: "row", children: [], preview: "layouts/Argus.svg" }, "Argus"), false);
  assert.equal(isArgusLayout(null, "Argus"), false);
  assert.equal(isArgusLayout([], "Argus"), false);
});
