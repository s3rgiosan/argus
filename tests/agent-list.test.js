import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_LIST_FILES, AgentListError, addSheetAccountHooks } from "../scripts/agent-list.mjs";

function parses(source) {
  const dir = mkdtempSync(join(tmpdir(), "argus-agent-list-"));
  try {
    writeFileSync(join(dir, "main.mjs"), source);
    return spawnSync(process.execPath, ["--check", join(dir, "main.mjs")]).status === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}





test("AGENT_LIST_FILES: the lib files the hooks import", () => {
  assert.deepEqual(AGENT_LIST_FILES, {
    "agent-accounts-view.js": "lib/agent-accounts-view.js",
    "agent-accounts.js": "lib/agent-accounts.js",
    "argus-file.js": "lib/argus-file.js",
    "paths.js": "lib/paths.js",
  "values.js": "lib/values.js",
  });
});

// The agents list of Herdr's sheet-side sidebar.
const SHEET = readFileSync(new URL("./fixtures/sheet-agents.txt", import.meta.url), "utf8");

test("addSheetAccountHooks: imports the hooks, starts them in the constructor and draws each agent's account icon", () => {
  const out = addSheetAccountHooks(SHEET);
  assert.match(out, /^import \{ agents, terminals, run, layoutOptions \} from "herdr";\nimport \{ argusAccountsInit, argusProgram \} from "\.\/agent-accounts-view\.js";$/m);
  assert.match(out, /^    this\.folded = new Set\(\);\n    argusAccountsInit\(this, cx\);$/m);
  assert.ok(out.includes("const pic = appIcon(argusProgram(this, a), 15, t);"));
  assert.ok(out.includes("const pic = appIcon(argusProgram(this, k), 14, t);"));
  assert.ok(out.includes("div().child(appIcon(argusProgram(this, a), 15, t) ?? div())"));
  assert.doesNotMatch(out, /appIcon\(\w+\.program,/);
  assert.ok(parses(out));
});

test("addSheetAccountHooks: refuses a list whose anchors changed", () => {
  const changes = [
    ['import { agents, terminals, run, layoutOptions } from "herdr";', 'import { agents, terminals, run, layoutOptions } from "herdr-kit";'],
    ["  constructor(cx, persist) {", "  constructor(context, persist) {"],
    ["    this.folded = new Set();", "    this.folded = new Set([]);"],
    ["function appIcon(program, size, t) {", "function programIcon(program, size, t) {"],
  ];
  for (const [anchor, changed] of changes) {
    assert.ok(SHEET.includes(anchor), anchor);
    assert.throws(() => addSheetAccountHooks(SHEET.replace(anchor, changed)), AgentListError, anchor);
  }
  assert.throws(() => addSheetAccountHooks(SHEET.replaceAll(".program, ", ".prog, ")), AgentListError);
});

