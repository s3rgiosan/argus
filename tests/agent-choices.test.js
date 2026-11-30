import { test } from "node:test";
import assert from "node:assert/strict";
import { agentArgv, agentChoices } from "../lib/agent-choices.js";

const known = [
  { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: true, agent: true, installed: true, run: ["claude"] },
  { key: "codex", name: "Codex", icon: null, tint: false, agent: true, installed: true, run: ["codex"] },
  { key: "gemini", name: "Gemini", icon: null, tint: false, agent: true, installed: false, run: ["gemini"] },
  { key: "nvim", name: "Neovim", icon: null, tint: false, agent: false, installed: true, run: ["nvim"] },
];
const profiles = [
  { folder: "/home/test/.claude", isDefault: true, label: "Personal", email: null, accountUuid: "a" },
  { folder: "/home/test/.claude-work", isDefault: false, label: ".claude-work", email: null, accountUuid: "b" },
];

test("agentChoices: installed agents, Claude Code once per account", () => {
  const choices = agentChoices(known, profiles, { names: { "~/.claude-work": "Work" }, hidden: [] }, "/home/test");
  assert.deepEqual(choices.map((c) => [c.label, c.argv, c.model]), [
    ["Claude Code · Personal", ["claude"], true],
    ["Claude Code · Work", ["env", "CLAUDE_CONFIG_DIR=/home/test/.claude-work", "claude"], true],
    ["Codex", ["codex"], false],
  ]);
});

test("agentChoices: hidden accounts are left out, and names fall back to the label", () => {
  const choices = agentChoices(known, profiles, { names: {}, hidden: ["~/.claude"] }, "/home/test");
  assert.deepEqual(choices.map((c) => c.label), ["Claude Code · .claude-work", "Codex"]);
});

test("agentChoices: no installed agent gives no choice", () => {
  assert.deepEqual(agentChoices([], profiles, { names: {}, hidden: [] }, "/home/test"), []);
});

test("agentChoices: Claude Code with no profile found runs the plain command", () => {
  assert.deepEqual(agentChoices(known.slice(0, 1), [], { names: {}, hidden: [] }, "/home/test").map((c) => c.argv), [["claude"]]);
});

test("agentChoices: ids are unique and icons come from the agent", () => {
  const choices = agentChoices(known, profiles, { names: {}, hidden: [] }, "/home/test");
  assert.deepEqual(choices.map((c) => c.id), ["claude:/home/test/.claude", "claude:/home/test/.claude-work", "codex"]);
  assert.deepEqual([choices[0].icon, choices[0].tint], ["icons/claude.svg", true]);
});

test("agentArgv: --model only for agents that take it, and only when set", () => {
  const [claude, , codex] = agentChoices(known, profiles, { names: {}, hidden: [] }, "/home/test");
  assert.deepEqual(agentArgv(claude, " sonnet "), ["claude", "--model", "sonnet"]);
  assert.deepEqual(agentArgv(claude, ""), ["claude"]);
  assert.deepEqual(agentArgv(codex, "o3"), ["codex"]);
});

test("agentChoices: every Claude account hidden leaves Claude Code out", () => {
  const choices = agentChoices(known, profiles, { names: {}, hidden: ["~/.claude", "~/.claude-work"] }, "/home/test");
  assert.deepEqual(choices.map((c) => c.label), ["Codex"]);
});

test("agentChoices: Claude Code choices carry their account folder, other agents null", () => {
  const choices = agentChoices(known, profiles, { names: {}, hidden: [] }, "/home/test");
  assert.deepEqual(choices.map((c) => c.folder), ["/home/test/.claude", "/home/test/.claude-work", null]);
  assert.deepEqual(agentChoices(known.slice(0, 1), [], { names: {}, hidden: [] }, "/home/test").map((c) => c.folder), ["/home/test/.claude"]);
});

const wrapper = { key: "claude-work", name: "Claude Work", icon: "my-icons/work.svg", tint: false, agent: true, installed: true, run: ["claude-work-wrapper"] };
const mapped = { "/home/test/.claude-work": { key: "~/.claude-work", program: "claude-work" } };

test("agentChoices: an agents.accounts entry merges into its account's tile and runs its command", () => {
  const choices = agentChoices([wrapper, ...known], profiles, { names: { "~/.claude-work": "Work" }, hidden: [] }, "/home/test", mapped);
  assert.deepEqual(choices.map((c) => [c.id, c.label, c.argv, c.icon, c.tint, c.folder, c.model]), [
    ["claude:/home/test/.claude", "Claude Code · Personal", ["claude"], "icons/claude.svg", true, "/home/test/.claude", true],
    ["claude:/home/test/.claude-work", "Claude Code · Work", ["claude-work-wrapper"], "my-icons/work.svg", false, "/home/test/.claude-work", true],
    ["codex", "Codex", ["codex"], null, false, null, false],
  ]);
  assert.deepEqual(agentArgv(choices[1], "opus"), ["claude-work-wrapper", "--model", "opus"]);
});

test("agentChoices: a mapped entry that is not installed keeps the env command and gives its icon", () => {
  const choices = agentChoices([{ ...wrapper, installed: false }, ...known], profiles, { names: {}, hidden: [] }, "/home/test", mapped);
  assert.deepEqual(choices.map((c) => [c.label, c.argv, c.icon]), [
    ["Claude Code · Personal", ["claude"], "icons/claude.svg"],
    ["Claude Code · .claude-work", ["env", "CLAUDE_CONFIG_DIR=/home/test/.claude-work", "claude"], "my-icons/work.svg"],
    ["Codex", ["codex"], null],
  ]);
});

test("agentChoices: a mapped entry of a hidden account is hidden too", () => {
  const choices = agentChoices([wrapper, ...known], profiles, { names: {}, hidden: ["~/.claude-work"] }, "/home/test", mapped);
  assert.deepEqual(choices.map((c) => c.label), ["Claude Code · Personal", "Codex"]);
});

test("agentChoices: a mapping with no known entry, or with no found account, changes nothing", () => {
  const none = agentChoices(known, profiles, { names: {}, hidden: [] }, "/home/test");
  assert.deepEqual(agentChoices(known, profiles, { names: {}, hidden: [] }, "/home/test", mapped), none);
  const other = { "/home/test/.claude-gone": { key: "~/.claude-gone", program: "claude-work" } };
  assert.deepEqual(agentChoices([wrapper, ...known], profiles, { names: {}, hidden: [] }, "/home/test", other).map((c) => c.label), [
    "Claude Work",
    "Claude Code · Personal",
    "Claude Code · .claude-work",
    "Codex",
  ]);
});

test("agentChoices: without Claude Code installed, a mapped entry keeps its own tile", () => {
  const choices = agentChoices([wrapper, { ...known[0], installed: false }], profiles, { names: {}, hidden: [] }, "/home/test", mapped);
  assert.deepEqual(choices.map((c) => [c.label, c.argv, c.folder]), [["Claude Work", ["claude-work-wrapper"], null]]);
});
