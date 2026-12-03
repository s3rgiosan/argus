import { test } from "node:test";
import assert from "node:assert/strict";
import { SHEET_PANE, SHEET_SIDE, SHEET_TABS, SKIPPED_FILES, copyManifest, ownsCopy, renameCopy, useCopy } from "../scripts/sheet-copies.mjs";

test("the copies' folder names", () => {
  assert.deepEqual([SHEET_SIDE, SHEET_TABS, SHEET_PANE], ["argus-sheet-side", "argus-sheet-tabs", "argus-sheet-pane"]);
  assert.deepEqual([...SKIPPED_FILES].sort(), ["gpui-kit.d.ts", "jsconfig.json", "mod.json"]);
});

test("renameCopy: the mod's own asset paths and popups point to the copy", () => {
  const source = [
    'const foot = svg(`mods/sheet-tabs/foot-${side}.svg`);',
    'openOverlay({ mod: "sheet-tabs", kind: "popup" });',
    "openOverlay({ mod: 'sheet-tabs' });",
    'openOverlay({ mod: "new-menu", kind: "popup" });',
    'svg("mods/workspace-chrome/plus.svg");',
    'svg("mods/sheet-tabs-extra/x.svg");',
  ].join("\n");
  assert.equal(renameCopy(source, "sheet-tabs", "argus-sheet-tabs"), [
    'const foot = svg(`mods/argus-sheet-tabs/foot-${side}.svg`);',
    'openOverlay({ mod: "argus-sheet-tabs", kind: "popup" });',
    "openOverlay({ mod: 'argus-sheet-tabs' });",
    'openOverlay({ mod: "new-menu", kind: "popup" });',
    'svg("mods/workspace-chrome/plus.svg");',
    'svg("mods/sheet-tabs-extra/x.svg");',
  ].join("\n"));
});

test("copyManifest and ownsCopy: the copy is named and marked as Argus's", () => {
  assert.deepEqual(copyManifest({ place: "none", title: "Sheet tabs" }, "Tabs"), { place: "none", title: "Sheet tabs (Argus)", generated_by: "argus" });
  assert.deepEqual(copyManifest({ place: "none" }, "Sidebar"), { place: "none", title: "Sidebar (Argus)", generated_by: "argus" });
  assert.equal(ownsCopy(copyManifest({}, "Sidebar")), true);
  assert.equal(ownsCopy({ title: "Sidebar" }), false);
  assert.equal(ownsCopy(null), false);
});

test("useCopy: blocks and pane headers that show the shipped mod show the copy", () => {
  const layout = {
    id: "root",
    children: [
      { id: "spaces", content: { mod: "sheet-side", props: { part: "spaces" } } },
      { id: "main", content: { tab: "active", pane: { header: { content: { mod: "sheet-pane" } } } } },
      { id: "files", content: { mod: "files" } },
    ],
  };
  const side = useCopy(layout, "sheet-side", SHEET_SIDE);
  assert.equal(side.children[0].content.mod, "argus-sheet-side");
  assert.deepEqual(side.children[0].content.props, { part: "spaces" });
  assert.equal(side.children[1].content.pane.header.content.mod, "sheet-pane");
  const pane = useCopy(layout, "sheet-pane", SHEET_PANE);
  assert.equal(pane.children[1].content.pane.header.content.mod, "argus-sheet-pane");
  assert.equal(pane.children[2].content.mod, "files");
  assert.equal(layout.children[0].content.mod, "sheet-side");
});
