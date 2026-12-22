import { test } from "node:test";
import assert from "node:assert/strict";
import { agentOf, agentPanes, isGuid, isNode, parseDescriptor, parseOwners, parseProgram, registryDir, viewerArgv, viewerPanes } from "../lib/browser-registry.js";

const LIB = "/home/test/node_modules/playwright-core";
const NAME = "browser@a1";
const descriptor = (over = {}, browser = {}) =>
  JSON.stringify({ playwrightLib: LIB, endpoint: "/tmp/a.sock", browser: { guid: "browser@a1", browserName: "chromium", ...browser }, ...over });

test("registryDir knows macOS and Linux only", () => {
  assert.equal(registryDir("macos", "/h"), "/h/Library/Caches/ms-playwright/b");
  assert.equal(registryDir("darwin", "/h"), "/h/Library/Caches/ms-playwright/b");
  assert.equal(registryDir("linux", "/h"), "/h/.cache/ms-playwright/b");
  assert.equal(registryDir("windows", "/h"), null);
});

test("parseDescriptor takes a local Chromium browser", () => {
  assert.deepEqual(parseDescriptor(descriptor(), NAME), { guid: "browser@a1", endpoint: "/tmp/a.sock", lib: LIB });
});

test("parseDescriptor: half-written text is partial, and an unusable browser is null", () => {
  for (const text of ["", null, '{"browser":']) assert.equal(parseDescriptor(text, NAME), "partial");
  for (const text of ["null", "3", "{}", descriptor({}, { browserName: "firefox" }), descriptor({ endpoint: "ws://127.0.0.1:1/" }), descriptor({ playwrightLib: "node_modules/playwright-core" }), descriptor({ playwrightLib: "/tmp/example.js" }), descriptor({}, { guid: "browser@b2" }), descriptor({}, { guid: "../x" })])
    assert.equal(parseDescriptor(text, NAME), null, text);
  assert.equal(isGuid("browser@a1"), true);
  assert.equal(isGuid(".DS_Store"), false);
});

test("parseOwners reads macOS and Linux output", () => {
  assert.deepEqual([...parseOwners("p10\nf20\nn/tmp/a.sock\nf21\nn->0xabc\np11\nf3\nn/tmp/b.sock type=STREAM (LISTEN)\n")], [["/tmp/a.sock", 10], ["/tmp/b.sock", 11]]);
  assert.equal(parseOwners("").size, 0);
  assert.equal(parseProgram("p10\nftxt\nn/opt/node\nftxt\nn/usr/lib/dyld\n"), "/opt/node");
  assert.equal(parseProgram(""), null);
});

const agent = (address, pid) => ({ address, state: "live", program: { agent: false, shell: false }, foreground: { pid } });

test("isNode knows Node by its file name", () => {
  for (const path of ["/opt/node", "/usr/bin/nodejs", "/usr/bin/node-22"]) assert.equal(isNode(path), true, path);
  for (const path of [null, "", "/tmp/example-program", "/opt/node/tool", "/opt/nodemon"]) assert.equal(isNode(path), false, String(path));
});

test("agentPanes leaves out shells, other machines and agents with no pane", () => {
  const terminals = [agent("t1", 10), agent("box/t2", 20), { ...agent("t3", 30), program: { shell: true } }, agent("t4", 40)];
  const panes = ["t1", "box/t2", "t3"].map((terminal) => ({ terminal, pane: `p-${terminal}`, tab: "tb" }));
  assert.deepEqual(agentPanes(terminals, panes), [{ address: "t1", pid: 10, pane: "p-t1", tab: "tb" }]);
});

test("agentOf tells two agents in one folder apart by process", () => {
  const ps = "11 10\n12 11\n21 20\n";
  const agents = [{ address: "t1", pid: 10 }, { address: "t2", pid: 20 }];
  assert.equal(agentOf(ps, 12, agents).address, "t1");
  assert.equal(agentOf(ps, 21, agents).address, "t2");
  assert.equal(agentOf(ps, 99, agents), null);
});

test("viewerPanes finds a viewer behind Herdr's shell, and not the shell it leaves", () => {
  const argv = ["/bin/zsh", "-lic", "x", ...viewerArgv("/opt/node", "/home/test/mods", { address: "t1", pid: 10 }, "browser@a1")];
  const panes = [{ terminal: "t9", pane: "p9" }];
  const terminal = { address: "t9", state: "live", argv, foreground: { argv: argv.slice(3) } };
  assert.deepEqual(viewerPanes([terminal], panes), [{ agent: "t1", pid: 10, pane: "p9" }]);
  assert.equal(viewerPanes([{ ...terminal, foreground: { argv } }], panes).length, 1);
  assert.deepEqual(viewerPanes([{ ...terminal, foreground: { argv: ["/bin/zsh", "-li"] } }], panes), []);
});
