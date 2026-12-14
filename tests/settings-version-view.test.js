import { test } from "node:test";
import assert from "node:assert/strict";
import { loadView } from "./herdr-stubs.js";

const DIR = "/home/test/.config/herdr-app";
const REPO = "/home/test/argus";
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};
const record = (fields = {}) => `${JSON.stringify({ version: "1.2.0", commit: "abc1234", changes: false, repo: REPO, ...fields })}\n`;

/** A made-up Herdr with installed mods, their records, and the reply of the tag list. */
function fakeHerdr({ files, exec }) {
  const herdr = {
    calls: [],
    appHome: () => DIR,
    home: () => "/home/test",
    checking: () => false,
    readTextFile: async (path) => files[path.slice(DIR.length + 1)] ?? null,
    watchFolder: () => {
      const watch = /** @type {any} */ (new Promise(() => {}));
      watch.cancel = () => {};
      return watch;
    },
    shared: () => undefined,
    setShared: () => {},
    theme: () => ({}),
    settings: () => ({}),
    props: () => ({}),
    exec: async (command, args, options) => {
      herdr.calls.push([command, args, options]);
      return exec();
    },
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

function fakeCx() {
  const cx = { spawn: (body) => body(cx), sleep: () => Promise.resolve(), notify: () => {} };
  return cx;
}

async function open(herdr) {
  const View = await loadView("argus-settings");
  const view = new View();
  view.init({}, fakeCx());
  await settle();
  view.close();
  return view;
}

test("Settings reads the install records and checks the clone's origin for a newer release", async () => {
  const herdr = fakeHerdr({
    files: {
      "mods/argus-settings/.installed-from-argus": record(),
      "mods/argus-toolbar/.installed-from-argus": record(),
      "mods/argus-tsk/mod.json": "{}",
      "mods/argus-tsk/.installed-from-argus": record({ version: "1.1.0", commit: "def5678" }),
    },
    exec: () => ({ code: 0, stdout: "aaa\trefs/tags/1.1.0\nbbb\trefs/tags/1.3.0\n", stderr: "" }),
  });
  const view = await open(herdr);
  assert.equal(view.own.version, "1.2.0");
  assert.deepEqual([...view.records.keys()].sort(), ["argus-toolbar", "argus-tsk"]);
  assert.equal(view.records.get("argus-tsk").version, "1.1.0");
  assert.deepEqual(herdr.calls, [["env", ["GIT_TERMINAL_PROMPT=0", "git", "-C", REPO, "ls-remote", "--tags", "--refs", "origin"], { timeout: 15_000 }]]);
  assert.deepEqual(view.check, { latest: "1.3.0" });
});

test("Settings keeps the reason when the check fails", async () => {
  const herdr = fakeHerdr({
    files: { "mods/argus-settings/.installed-from-argus": record() },
    exec: () => ({ code: 128, stdout: "", stderr: "fatal: unable to access 'https://github.com/': Could not resolve host\nmore\n" }),
  });
  const view = await open(herdr);
  assert.deepEqual(view.check, { error: "fatal: unable to access 'https://github.com/': Could not resolve host" });
});

test("Settings keeps the reason when git cannot run", async () => {
  const herdr = fakeHerdr({
    files: { "mods/argus-settings/.installed-from-argus": record() },
    exec: () => {
      throw new Error("git not found");
    },
  });
  const view = await open(herdr);
  assert.deepEqual(view.check, { error: "git not found" });
});

test("Settings runs no check without a record of its own install", async () => {
  const herdr = fakeHerdr({ files: { "mods/argus-settings/.installed-from-argus": "" }, exec: () => ({ code: 0, stdout: "", stderr: "" }) });
  const view = await open(herdr);
  assert.equal(view.own, null);
  assert.deepEqual(herdr.calls, []);
  assert.equal(view.check, null);
});

test("Settings draws the Mods tab with the Version group, before and after the check", async () => {
  const herdr = fakeHerdr({
    files: { "mods/argus-settings/.installed-from-argus": record() },
    exec: () => ({ code: 0, stdout: "aaa\trefs/tags/1.3.0\n", stderr: "" }),
  });
  const View = await loadView("argus-settings");
  const view = new View();
  view.init({}, fakeCx());
  await settle();
  assert.notEqual(view.own, undefined);
  assert.doesNotThrow(() => view.render());
  view.check = null;
  assert.doesNotThrow(() => view.render());
  view.close();
});

test("Settings runs no check for a record without a version", async () => {
  const herdr = fakeHerdr({ files: { "mods/argus-settings/.installed-from-argus": record({ version: "" }) }, exec: () => ({ code: 0, stdout: "", stderr: "" }) });
  const view = await open(herdr);
  assert.equal(view.own.commit, "abc1234");
  assert.deepEqual(herdr.calls, []);
});

test("Settings shows nothing of the version while Herdr checks the mod", async () => {
  const herdr = fakeHerdr({ files: {}, exec: () => ({ code: 0, stdout: "", stderr: "" }) });
  herdr.checking = () => true;
  const view = await open(herdr);
  assert.equal(view.own, undefined);
  assert.deepEqual(herdr.calls, []);
});
