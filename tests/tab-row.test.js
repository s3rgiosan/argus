import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_LIST_FILES } from "../scripts/agent-list.mjs";
import { TAB_ROW_FILES, TAB_WIDTH_FILES, TabRowError, TabWidthError, addTabAccountHooks, addTabWidthHook } from "../scripts/tab-row.mjs";

const RAW = readFileSync(new URL("./fixtures/tabs-main.txt", import.meta.url), "utf8");
// Herdr's sheet-tabs stores its measured width in a size handler; the fixture predates it.
const WIDTH_METHOD = "\n  onRowSize(width) {\n    this.rowWidth = width;\n  }\n";
const FIXTURE = RAW.slice(0, RAW.lastIndexOf("\n}")) + WIDTH_METHOD + RAW.slice(RAW.lastIndexOf("\n}"));

function parses(source) {
  const dir = mkdtempSync(join(tmpdir(), "argus-tab-row-"));
  try {
    writeFileSync(join(dir, "main.mjs"), source);
    return spawnSync(process.execPath, ["--check", join(dir, "main.mjs")]).status === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("addTabAccountHooks: imports the hooks, starts them in init and draws the lead agent's account icon", () => {
  const out = addTabAccountHooks(FIXTURE);
  assert.match(out, /^import \{ spaces, panes, run, theme \} from "herdr";\nimport \{ argusAccountsInit, argusProgram \} from "\.\/agent-accounts-view\.js";$/m);
  assert.match(out, /^  init\(_props, cx\) \{\n    argusAccountsInit\(this, cx\);\n    this\.pressed = null;$/m);
  assert.ok(out.includes("const program = argusProgram(this, { address: lead?.terminal, program: lead?.program });"));
  assert.ok(!out.includes("const program = lead?.program;"));
  assert.ok(parses(out));
});

test("addTabAccountHooks: keeps an init that already takes cx", () => {
  const out = addTabAccountHooks(FIXTURE.replace("  init() {", "  init(_props, cx) {"));
  assert.match(out, /^  init\(_props, cx\) \{\n    argusAccountsInit\(this, cx\);$/m);
  assert.ok(parses(out));
});

test("addTabAccountHooks: refuses a tab row whose anchors changed", () => {
  const changes = [
    ['import { spaces, panes, run, theme } from "herdr";', 'import { spaces, panes, run, theme } from "herdr-kit";'],
    ["  init() {", "  init(props) {"],
    ["const program = lead?.program;", "const prog = lead?.program;"],
  ];
  for (const [anchor, changed] of changes) {
    assert.ok(FIXTURE.includes(anchor), anchor);
    assert.throws(() => addTabAccountHooks(FIXTURE.replace(anchor, changed)), TabRowError, anchor);
  }
  const doubledInit = FIXTURE.replace("  init() {", "  init() {\n  }\n  init() {");
  assert.throws(() => addTabAccountHooks(doubledInit), TabRowError);
});

test("addTabAccountHooks: the hidden-tabs popup of Herdr 0.1.21 starts the hooks and reads the account program", () => {
  // Herdr 0.1.21 opens the popup as a second Tabs view: init returns early, and renderMenu reads the lead pane's program.
  const popupInit = "  init() {\n    if (props()?.hidden) {\n      this.menu = { ids: props().hidden };\n      return;\n    }";
  const popup = "\n  renderMenu() {\n    const lead = null;\n    const program = lead?.program;\n    return program;\n  }\n";
  assert.ok(FIXTURE.includes("  init() {"));
  const withPopup = FIXTURE.replace("  init() {", popupInit);
  const at = withPopup.lastIndexOf("\n}");
  const out = addTabAccountHooks(withPopup.slice(0, at) + popup + withPopup.slice(at));
  assert.match(out, /^  init\(_props, cx\) \{\n    argusAccountsInit\(this, cx\);\n    if \(props\(\)\?\.hidden\) \{$/m);
  assert.equal(out.split("const program = argusProgram(this, { address: lead?.terminal, program: lead?.program });").length - 1, 2);
  assert.ok(!out.includes("const program = lead?.program;"));
  assert.ok(parses(out));
});



test("TAB_ROW_FILES: the same lib files as the agents list copy", () => {
  assert.deepEqual(TAB_ROW_FILES, AGENT_LIST_FILES);
});

test("addTabWidthHook: shares the row's width from the size handler", () => {
  const out = addTabWidthHook(FIXTURE);
  assert.ok(out.includes('import { argusTabWidth } from "./tab-width.js";'));
  assert.match(out, /^ {4}this\.rowWidth = width;\n {4}argusTabWidth\(width\);$/m);
  assert.ok(parses(out));
  assert.deepEqual(TAB_WIDTH_FILES, { "tab-width.js": "lib/tab-width.js" });
});

test("addTabWidthHook: refuses a row that stores its width zero times or twice", () => {
  assert.throws(() => addTabWidthHook(RAW), TabWidthError);
  assert.throws(() => addTabWidthHook(FIXTURE.replace(WIDTH_METHOD, WIDTH_METHOD + WIDTH_METHOD.replace("onRowSize", "onRowSize2"))), TabWidthError);
  assert.throws(() => addTabWidthHook(FIXTURE.replace('import { spaces, panes, run, theme } from "herdr";', "")), TabWidthError);
});

test("the account hooks do not depend on the width line", () => {
  assert.ok(addTabAccountHooks(RAW).includes("argusProgram"));
});
