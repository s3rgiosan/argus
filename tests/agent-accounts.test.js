import { test } from "node:test";
import assert from "node:assert/strict";
import { accountCache, accountFolderOf, accountProgram, configDirOf, readAccountCache } from "../lib/agent-accounts.js";

const HOME = "/home/test";
const CLAUDE = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false, tile: null, color: null, shell: false, agent: true };
const KNOWN = [{ key: "claude-work", name: "Claude Work", icon: "my-icons/work.svg", tint: false, tile: null, color: null, run: ["claude-work"], installed: true }];
const ACCOUNTS = { "/home/test/.claude-work": { key: "~/.claude-work", program: "claude-work" } };

test("configDirOf: the CLAUDE_CONFIG_DIR of a ps eww line, else the default folder", () => {
  assert.equal(configDirOf("claude --resume TERM=xterm CLAUDE_CONFIG_DIR=/home/test/.claude-work HOME=/home/test", HOME), "/home/test/.claude-work");
  assert.equal(configDirOf("claude CLAUDE_CONFIG_DIR=~/.claude-work/ PATH=/bin", HOME), "/home/test/.claude-work");
  assert.equal(configDirOf("claude TERM=xterm HOME=/home/test", HOME), "/home/test/.claude");
  assert.equal(configDirOf("claude MY_CLAUDE_CONFIG_DIR=/x", HOME), "/home/test/.claude");
  assert.equal(configDirOf("", HOME), "/home/test/.claude");
});

test("accountProgram: a mapped Claude account takes its programs.json entry", () => {
  assert.deepEqual(accountProgram(CLAUDE, "/home/test/.claude-work", ACCOUNTS, KNOWN), {
    ...CLAUDE, key: "claude-work", name: "Claude Work", icon: "my-icons/work.svg", tint: false, tile: null, color: null,
  });
});

test("accountProgram: anything else keeps its program", () => {
  assert.equal(accountProgram(CLAUDE, "/home/test/.claude", ACCOUNTS, KNOWN), CLAUDE);
  assert.equal(accountProgram(CLAUDE, undefined, ACCOUNTS, KNOWN), CLAUDE);
  assert.equal(accountProgram(CLAUDE, "/home/test/.claude-work", ACCOUNTS, []), CLAUDE);
  const codex = { ...CLAUDE, key: "codex" };
  assert.equal(accountProgram(codex, "/home/test/.claude-work", ACCOUNTS, KNOWN), codex);
  assert.equal(accountProgram(null, "/home/test/.claude-work", ACCOUNTS, KNOWN), null);
});

test("accountCache: the view's lookups as a plain shared-state value", () => {
  const folders = new Map([["t1", "/home/test/.claude-work"], ["t2", "/home/test/.claude"]]);
  const pids = new Map([["t1", 101], ["t2", 102]]);
  assert.deepEqual(accountCache("{}", KNOWN, folders, pids), {
    text: "{}",
    known: KNOWN,
    agents: { t1: { pid: 101, folder: "/home/test/.claude-work" }, t2: { pid: 102, folder: "/home/test/.claude" } },
  });
  assert.deepEqual(accountCache(null, [], new Map([["t3", "/x"]]), new Map()).agents, {});
});

test("accountCache: the same lookups give the same JSON in any order", () => {
  const pids = new Map([["t1", 101], ["t2", 102]]);
  const one = accountCache("{}", KNOWN, new Map([["t1", "/a"], ["t2", "/b"]]), pids);
  const two = accountCache("{}", KNOWN, new Map([["t2", "/b"], ["t1", "/a"]]), pids);
  assert.equal(JSON.stringify(two), JSON.stringify(one));
});

test("readAccountCache: a valid value comes back, anything else is null", () => {
  const value = { text: "{}", known: KNOWN, agents: { t1: { pid: 101, folder: "/home/test/.claude-work" } } };
  assert.deepEqual(readAccountCache(value), value);
  assert.deepEqual(readAccountCache({ text: null, known: [], agents: {} }), { text: null, known: [], agents: {} });
  assert.deepEqual(readAccountCache({ text: "{}", known: KNOWN, agents: { t1: { pid: "x", folder: "/a" }, t2: { pid: 3, folder: 4 }, t3: null, t4: { pid: 5, folder: "/b" } } }).agents, {
    t4: { pid: 5, folder: "/b" },
  });
  for (const bad of [undefined, null, 3, "x", [], { text: 3, known: [], agents: {} }, { text: "{}", known: {}, agents: {} }, { text: "{}", known: [], agents: [] }]) {
    assert.equal(readAccountCache(bad), null);
  }
});

test("accountFolderOf reads a process's account folder with ps eww, and gives null when ps fails", async () => {
  const calls = [];
  const exec = async (command, args, options) => {
    calls.push([command, args, options]);
    return { code: 0, stdout: "claude CLAUDE_CONFIG_DIR=/home/test/.claude-work TERM=xterm\n", stderr: "" };
  };
  assert.equal(await accountFolderOf(exec, 42, HOME, 5000), "/home/test/.claude-work");
  assert.deepEqual(calls, [["ps", ["eww", "-o", "command=", "-p", "42"], { timeout: 5000 }]]);
  assert.equal(await accountFolderOf(async () => ({ code: 1, stdout: "", stderr: "no such process" }), 42, HOME, 5000), null);
  assert.equal(
    await accountFolderOf(
      async () => {
        throw new Error("ps not found");
      },
      42,
      HOME,
      5000,
    ),
    null,
  );
});
