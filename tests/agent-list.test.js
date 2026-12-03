import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_LIST, AGENT_LIST_FILES, AgentListError, SHIPPED_AGENT_LIST, addAccountHooks, addSheetAccountHooks, agentListManifest, ownsAgentList, useAgentList } from "../scripts/agent-list.mjs";

const FIXTURE = readFileSync(new URL("./fixtures/agents-main.txt", import.meta.url), "utf8");

function parses(source) {
  const dir = mkdtempSync(join(tmpdir(), "argus-agent-list-"));
  try {
    writeFileSync(join(dir, "main.mjs"), source);
    return spawnSync(process.execPath, ["--check", join(dir, "main.mjs")]).status === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("addAccountHooks: imports the hooks, starts them in init and draws each agent's account icon", () => {
  const out = addAccountHooks(FIXTURE);
  assert.match(out, /^import \{ agents, terminals, theme, run \} from "herdr";\nimport \{ argusAccountsInit, argusProgram \} from "\.\/agent-accounts-view\.js";$/m);
  assert.match(out, /^    this\.folded = new Set\(\);\n    argusAccountsInit\(this, cx\);$/m);
  assert.ok(out.includes("const pic = icon(argusProgram(this, k), 14, t.foreground);"));
  assert.ok(out.includes("const pic = icon(argusProgram(this, a), 16, t.foreground);"));
  assert.doesNotMatch(out, /icon\(\w+\.program,/);
  assert.ok(parses(out));
});

test("addAccountHooks: refuses a list whose anchors changed", () => {
  const changes = [
    ['import { agents, terminals, theme, run } from "herdr";', 'import { agents, terminals, theme, run } from "herdr-kit";'],
    ["    this.folded = new Set();", "    this.folded = new Set([]);"],
    ["  init(_props, cx) {", "  init(_props, context) {"],
    ["function icon(p, size, color) {", "function iconOf(p, size, color) {"],
  ];
  for (const [anchor, changed] of changes) {
    assert.ok(FIXTURE.includes(anchor), anchor);
    assert.throws(() => addAccountHooks(FIXTURE.replace(anchor, changed)), AgentListError, anchor);
  }
  assert.throws(() => addAccountHooks(FIXTURE.replaceAll(".program, ", ".prog, ")), AgentListError);
  assert.throws(() => addAccountHooks(FIXTURE.replace("    this.folded = new Set();", "    this.folded = new Set();\n    this.folded = new Set();")), AgentListError);
});

test("agentListManifest and ownsAgentList: the copy is named and marked as Argus's", () => {
  const manifest = agentListManifest({ place: "none", title: "Agents" });
  assert.deepEqual(manifest, { place: "none", title: "Agents (Argus)", generated_by: "argus" });
  assert.equal(ownsAgentList(manifest), true);
  assert.equal(ownsAgentList({ title: "Agents" }), false);
  assert.equal(ownsAgentList(null), false);
});

test("useAgentList: every block that shows Herdr's agents list shows the copy", () => {
  const layout = { id: "root", children: [{ id: "agents", content: { mod: SHIPPED_AGENT_LIST } }, { id: "x", content: { mod: "argus-agents" } }] };
  const out = useAgentList(layout, AGENT_LIST);
  assert.equal(out.children[0].content.mod, "argus-agent-list");
  assert.equal(out.children[1].content.mod, "argus-agents");
  assert.equal(layout.children[0].content.mod, "agents");
});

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

test("addAccountHooks and addSheetAccountHooks: each refuses the other's list", () => {
  assert.throws(() => addAccountHooks(SHEET), AgentListError);
  assert.throws(() => addSheetAccountHooks(FIXTURE), AgentListError);
});
