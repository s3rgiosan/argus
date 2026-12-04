import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ROWS,
  rowsHeight,
  scriptRank,
  packageScripts,
  denoTasks,
  composerScripts,
  makeTargets,
  justRecipes,
  nodeRunner,
  pythonRunner,
  entriesAt,
  pickEntries,
  labelEntries,
  baseLabel,
  shellQuote,
  findProject,
  findUrl,
  portTarget,
  mergeUrls,
  healthOf,
  GRACE_MS,
  runningSince,
  shellIdle,
  stripAnsi,
  withTimeout,
  TimeoutError,
  isTimeout,
  PENDING_MS,
  pendingState,
  parseJson,
  isWatchPane,
  localWatchPanes,
  pollPlan,
  OTHERS_MS,
  MAX_OTHERS,
} from "../mods/argus-dev-servers/dev.js";

const pkg = (scripts, extra = {}) => JSON.stringify({ scripts, ...extra });

test("rowsHeight is 10 + 30 per row, or 0", () => {
  assert.equal(rowsHeight(0), 0);
  assert.equal(rowsHeight(1), 40);
  assert.equal(rowsHeight(3), 100);
});

test("scriptRank orders dev, watch, start, serve, api and their sub-scripts", () => {
  assert.equal(scriptRank("dev"), 0);
  assert.equal(scriptRank("dev:web"), 0);
  assert.equal(scriptRank("watch"), 1);
  assert.equal(scriptRank("start"), 2);
  assert.equal(scriptRank("serve"), 3);
  assert.equal(scriptRank("api"), 4);
  assert.equal(scriptRank("build"), -1);
  assert.equal(scriptRank("devtools"), -1);
  assert.equal(scriptRank("predev"), -1);
});

test("packageScripts keeps the dev-like scripts in file order", () => {
  assert.deepEqual(packageScripts(pkg({ build: "x", start: "y", dev: "z", "dev:api": "w" })), ["start", "dev", "dev:api"]);
  assert.deepEqual(packageScripts(pkg({})), []);
  assert.deepEqual(packageScripts("{ not json"), []);
  assert.deepEqual(packageScripts(JSON.stringify({ scripts: ["dev"] })), []);
});

test("denoTasks reads deno.json and deno.jsonc", () => {
  assert.deepEqual(denoTasks('{ "tasks": { "dev": "deno run -A main.ts", "test": "deno test" } }'), ["dev"]);
  const jsonc = `{
    // the dev server
    "tasks": { "start": "deno run main.ts", /* inline */ "url": "https://example.com/x" },
  }`;
  assert.deepEqual(denoTasks(jsonc), ["start"]);
});

test("composerScripts reads composer.json scripts", () => {
  assert.deepEqual(composerScripts(JSON.stringify({ scripts: { dev: ["npx concurrently"], test: "phpunit" } })), ["dev"]);
});

test("makeTargets finds dev-like targets and skips variables and specials", () => {
  const make = [".PHONY: dev serve", "CC := gcc", "X = 1", "dev: deps", "\tnpm run dev", "serve:", "build:", "watch::", "api.o: api.c"].join("\n");
  assert.deepEqual(makeTargets(make), ["dev", "serve", "watch"]);
});

test("justRecipes finds recipes with and without parameters", () => {
  const just = ["set dotenv-load := true", "alias d := dev", "export PORT := '3000'", "", "# run it", "dev port='3000':", "  npm run dev", "@serve: build", "  x", "build:", "  y", "  start: not-a-recipe"].join("\n");
  assert.deepEqual(justRecipes(just), ["dev", "serve"]);
});

test("nodeRunner reads packageManager first, then the lockfile", () => {
  assert.equal(nodeRunner({ packageManager: "pnpm@9.1.0", lockfiles: ["package-lock.json"] }), "pnpm");
  assert.equal(nodeRunner({ packageManager: null, lockfiles: ["yarn.lock"] }), "yarn");
  assert.equal(nodeRunner({ packageManager: null, lockfiles: ["bun.lockb"] }), "bun");
  assert.equal(nodeRunner({ packageManager: null, lockfiles: ["bun.lock"] }), "bun");
  assert.equal(nodeRunner({ packageManager: null, lockfiles: ["pnpm-lock.yaml"] }), "pnpm");
  assert.equal(nodeRunner({ packageManager: "unknown@1", lockfiles: [] }), "npm");
  assert.equal(nodeRunner({ packageManager: null, lockfiles: [] }), "npm");
});

test("pythonRunner picks uv, poetry or python3", () => {
  assert.equal(pythonRunner({ "uv.lock": "x" }), "uv run python");
  assert.equal(pythonRunner({ "poetry.lock": "x" }), "poetry run python");
  assert.equal(pythonRunner({}), "python3");
});

test("entriesAt lists every tool's entries in a folder", () => {
  const files = {
    "package.json": pkg({ dev: "vite", api: "node api.js" }),
    "composer.json": JSON.stringify({ scripts: { dev: "x" } }),
    Makefile: "serve:\n\tx\n",
    "bin/dev": "#!/bin/sh\n",
    Gemfile: "source 'https://rubygems.org'\n",
    "manage.py": "import django\n",
    "uv.lock": "",
  };
  assert.deepEqual(entriesAt(files, "pnpm"), [
    { tool: "pnpm", name: "dev", command: "pnpm run dev" },
    { tool: "pnpm", name: "api", command: "pnpm run api" },
    { tool: "composer", name: "dev", command: "composer run dev" },
    { tool: "make", name: "serve", command: "make serve" },
    { tool: "bin", name: "dev", command: "bin/dev" },
    { tool: "django", name: "runserver", command: "uv run python manage.py runserver" },
  ]);
  assert.deepEqual(entriesAt({}, "npm"), []);
  assert.deepEqual(entriesAt({ justfile: "dev:\n  x\n", "deno.jsonc": '{"tasks":{"watch":"x"}}' }, "npm"), [
    { tool: "deno", name: "watch", command: "deno task watch" },
    { tool: "just", name: "dev", command: "just dev" },
  ]);
});

test("pickEntries sorts by name rank, keeps the source order for ties, and takes at most four", () => {
  const e = (tool, name) => ({ tool, name, command: `${tool} ${name}` });
  const list = [e("npm", "api"), e("npm", "start"), e("make", "dev"), e("npm", "dev"), e("npm", "serve"), e("django", "runserver")];
  assert.deepEqual(pickEntries(list).map((x) => `${x.tool} ${x.name}`), ["make dev", "npm dev", "npm start", "npm serve"]);
  assert.equal(MAX_ROWS, 4);
});

test("labelEntries names panes like herdr-watch: bare for dev, the name otherwise, the tool on a clash", () => {
  const e = (tool, name) => ({ tool, name, command: "" });
  const out = labelEntries("web", [e("npm", "dev"), e("composer", "dev"), e("npm", "api"), e("django", "runserver")]);
  assert.deepEqual(out.map((x) => x.label), ["watch: web", "watch: web composer dev", "watch: web api", "watch: web runserver"]);
});

test("baseLabel is the folder, or repo@folder inside a linked worktree", () => {
  assert.equal(baseLabel("/home/test/app", null, null), "app");
  assert.equal(baseLabel("/home/test/app", "/home/test/app/.git", "/home/test/app/.git"), "app");
  assert.equal(baseLabel("/home/test/wt/feature", "/home/test/app/.git", "/home/test/app/.git/worktrees/feature"), "app@feature");
  assert.equal(baseLabel("/home/test/app/packages/web", "/home/test/app/.git", "/home/test/app/.git"), "web");
});

test("shellQuote quotes for sh and fish", () => {
  assert.equal(shellQuote("/home/test/app"), "'/home/test/app'");
  assert.equal(shellQuote("/home/test/it's"), "'/home/test/it'\\''s'");
});

test("findProject takes the nearest folder with entries and the lockfile above it", async () => {
  const disk = {
    "/home/test/mono/pnpm-lock.yaml": "",
    "/home/test/mono/package.json": pkg({ build: "x" }),
    "/home/test/mono/apps/web/package.json": pkg({ dev: "next dev" }),
  };
  const read = async (path) => disk[path] ?? null;
  const proj = await findProject("/home/test/mono/apps/web/src/pages", read, "/home/test");
  assert.equal(proj.dir, "/home/test/mono/apps/web");
  assert.deepEqual(proj.entries, [{ tool: "pnpm", name: "dev", command: "pnpm run dev" }]);
});

test("findProject stops at home and gives null without entries", async () => {
  const disk = { "/home/test/package.json": pkg({ dev: "x" }) };
  const read = async (path) => disk[path] ?? null;
  assert.equal(await findProject("/home/test/notes", read, "/home/test"), null);
  assert.equal(await findProject("/", read, "/home/test"), null);
});

test("findProject reads the packageManager field of a parent package.json", async () => {
  const disk = {
    "/home/test/mono/package.json": pkg({}, { packageManager: "yarn@4.0.0" }),
    "/home/test/mono/web/package.json": pkg({ start: "x" }),
  };
  const read = async (path) => disk[path] ?? null;
  const proj = await findProject("/home/test/mono/web", read, "/home/test");
  assert.equal(proj.entries[0].command, "yarn run start");
});

test("findProject treats a failed read as a missing file", async () => {
  const read = async (path) => {
    if (path.endsWith("Makefile")) throw new Error("is a directory");
    return path === "/home/test/app/package.json" ? pkg({ dev: "x" }) : null;
  };
  const proj = await findProject("/home/test/app", read, "/home/test");
  assert.equal(proj.entries.length, 1);
});

test("findUrl finds the last local URL and cleans it", () => {
  assert.equal(findUrl("  ➜  Local:   http://localhost:5173/\n  ➜  Network: http://192.168.1.2:5173/"), "http://localhost:5173/");
  assert.equal(findUrl("Listening on http://0.0.0.0:3000."), "http://localhost:3000");
  assert.equal(findUrl("Starting development server at http://127.0.0.1:8000/"), "http://127.0.0.1:8000/");
  assert.equal(findUrl("(http://[::1]:4000)"), "http://[::1]:4000");
  assert.equal(findUrl("ready on https://localhost:8443/app'"), "https://localhost:8443/app");
  assert.equal(findUrl("http://localhost without port"), null);
  assert.equal(findUrl("Local: http://localhost:5173/\nrestarting…\nLocal: http://localhost:5174/\n"), "http://localhost:5174/");
  assert.equal(findUrl(""), null);
});

test("portTarget gives the host and port to probe, without brackets", () => {
  assert.deepEqual(portTarget("http://localhost:5173/"), { host: "localhost", port: "5173" });
  assert.deepEqual(portTarget("http://127.0.0.1:8000/app"), { host: "127.0.0.1", port: "8000" });
  assert.deepEqual(portTarget("https://[::1]:8443"), { host: "::1", port: "8443" });
  assert.equal(portTarget("http://localhost/"), null);
  assert.equal(portTarget(null), null);
});

test("mergeUrls adds and changes URLs, drops closed terminals, and gives null without a change", () => {
  const live = ["t1", "t2"];
  assert.deepEqual(mergeUrls(undefined, live, { t1: "http://localhost:1" }), { t1: "http://localhost:1" });
  assert.equal(mergeUrls({ t1: "http://localhost:1" }, live, { t1: "http://localhost:1" }), null);
  assert.deepEqual(mergeUrls({ t1: "http://localhost:1" }, live, { t1: "http://localhost:2" }), { t1: "http://localhost:2" });
  assert.deepEqual(mergeUrls({ t1: "http://localhost:1", gone: "http://localhost:9" }, live, {}), { t1: "http://localhost:1" });
  assert.equal(mergeUrls({ t1: "http://localhost:1" }, live, { t2: null }), null);
  assert.deepEqual(mergeUrls("not an object", live, {}), {});
  assert.equal(mergeUrls({}, live, { t9: "http://localhost:9" }), null);
  assert.deepEqual(mergeUrls({ t1: 5 }, live, {}), {});
});

test("shellIdle is true when the shell itself is the terminal's foreground process", () => {
  assert.equal(shellIdle({ pid: 10, foreground: { pid: 10, name: "zsh" } }), true);
  assert.equal(shellIdle({ pid: 10, foreground: { pid: 42, name: "node" } }), false);
  assert.equal(shellIdle({ pid: 10 }), false);
  assert.equal(shellIdle(null), false);
});

test("healthOf: stopped when the shell is idle, whatever the URL says", () => {
  assert.equal(healthOf({ text: "", url: "http://localhost:1", answered: false, idle: true }), "stopped");
  assert.equal(healthOf({ text: "Error: boom", url: null, answered: false, idle: true }), "stopped");
});

test("healthOf: ok when the URL answers, down when not, error from the last lines, else starting", () => {
  assert.equal(healthOf({ text: "", url: "http://localhost:1", answered: true }), "ok");
  assert.equal(healthOf({ text: "", url: "http://localhost:1", answered: false }), "down");
  assert.equal(healthOf({ text: "Error: listen EADDRINUSE: address already in use", url: null, answered: false }), "error");
  assert.equal(healthOf({ text: " ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL", url: null, answered: false }), "error");
  assert.equal(healthOf({ text: "compiling…", url: null, answered: false }), "starting");
  const old = ["error: old"].concat(Array(20).fill("fine")).join("\n");
  assert.equal(healthOf({ text: old, url: null, answered: false }), "starting");
});

test("healthOf: a server with no URL and no error has no web page once GRACE_MS has passed", () => {
  assert.equal(GRACE_MS, 20_000);
  assert.equal(healthOf({ text: "watching for changes", url: null, answered: false, age: GRACE_MS - 1 }), "starting");
  assert.equal(healthOf({ text: "watching for changes", url: null, answered: false, age: GRACE_MS }), "nopage");
  // An error, a URL or an idle shell wins over the grace period.
  assert.equal(healthOf({ text: "error TS2304", url: null, answered: false, age: GRACE_MS }), "error");
  assert.equal(healthOf({ text: "", url: "http://localhost:1", answered: true, age: GRACE_MS }), "ok");
  assert.equal(healthOf({ text: "", url: null, answered: false, idle: true, age: GRACE_MS }), "stopped");
});

test("stripAnsi removes colors and cursor codes", () => {
  assert.equal(stripAnsi("\x1b[32mready\x1b[39m \x1b[2K\x1b[1Gok"), "ready ok");
});

test("isWatchPane matches a terminal pane named watch: …", () => {
  assert.equal(isWatchPane({ terminal: "t1", name: "watch: web" }), true);
  assert.equal(isWatchPane({ terminal: null, name: "watch: web" }), false);
  assert.equal(isWatchPane({ terminal: "t1", name: "web" }), false);
  assert.equal(isWatchPane({ terminal: "t1", name: null }), false);
});

test("sidebarNarrow reads the sidebar column's width", async () => {
  const { sidebarNarrow } = await import("../mods/argus-dev-servers/dev.js");
  const tree = (px) => ({ id: "root", children: [{ id: "sidebar", size: { px } }] });
  assert.equal(sidebarNarrow(tree(268)), false);
  assert.equal(sidebarNarrow(tree(44)), true);
  assert.equal(sidebarNarrow({ id: "root", children: [] }), false);
  assert.equal(sidebarNarrow(null), false);
});

test("entriesAt quotes a script name that is not a plain word", async () => {
  const { entriesAt: at } = await import("../mods/argus-dev-servers/dev.js");
  const files = { "package.json": pkg({ "dev:web": "x", "dev:a b": "y", "dev:x;rm": "z" }) };
  assert.deepEqual(at(files, "npm").map((e) => e.command), ["npm run dev:web", "npm run 'dev:a b'", "npm run 'dev:x;rm'"]);
});

test("entriesAt reads the Makefile that GNU make reads first", () => {
  assert.deepEqual(entriesAt({ GNUmakefile: "dev:\n", Makefile: "serve:\n" }, "npm").map((e) => e.name), ["dev"]);
});

test("entriesAt counts bin/dev only beside a Gemfile or a Procfile.dev", () => {
  assert.deepEqual(entriesAt({ "bin/dev": "#!/bin/sh\n" }, "npm"), []);
  assert.equal(entriesAt({ "bin/dev": "x", Gemfile: "source 'x'" }, "npm")[0].command, "bin/dev");
  assert.equal(entriesAt({ "bin/dev": "x", "Procfile.dev": "web: x" }, "npm")[0].command, "bin/dev");
});

test("findProject: a packageManager field higher up beats a nearer lockfile", async () => {
  const disk = {
    "/home/test/mono/package.json": pkg({}, { packageManager: "pnpm@9.0.0" }),
    "/home/test/mono/web/package.json": pkg({ dev: "x" }),
    "/home/test/mono/web/package-lock.json": "{}",
  };
  const proj = await findProject("/home/test/mono/web", async (p) => disk[p] ?? null, "/home/test");
  assert.equal(proj.entries[0].command, "pnpm run dev");
});

test("findProject: an unknown packageManager is skipped and the search goes on", async () => {
  const disk = {
    "/home/test/mono/yarn.lock": "",
    "/home/test/mono/web/package.json": pkg({ dev: "x" }, { packageManager: "other@1" }),
  };
  const proj = await findProject("/home/test/mono/web", async (p) => disk[p] ?? null, "/home/test");
  assert.equal(proj.entries[0].command, "yarn run dev");
});

test("ownsPane: a watcher pane belongs to the project when its folder is inside it", async () => {
  const { ownsPane } = await import("../mods/argus-dev-servers/dev.js");
  assert.equal(ownsPane("/home/test/a/web", { cwd: "/home/test/a/web" }), true);
  assert.equal(ownsPane("/home/test/a/web", { cwd: "/home/test/a/web/src" }), true);
  assert.equal(ownsPane("/home/test/a/web", { cwd: "/home/test/b/web" }), false);
  assert.equal(ownsPane("/home/test/a/web", { cwd: "/home/test/a/web2" }), false);
  assert.equal(ownsPane("/home/test/a/web", { cwd: null }), false);
});

test("withTimeout gives the result of a call that finishes in time", async () => {
  const sleep = () => new Promise(() => {});
  assert.equal(await withTimeout(Promise.resolve("done"), sleep, 100), "done");
});

test("withTimeout rejects when the sleep ends first", async () => {
  const never = new Promise(() => {});
  await assert.rejects(withTimeout(never, () => Promise.resolve(), 100), /timed out after 100 ms/);
});

test("withTimeout passes on the error of a call that fails in time", async () => {
  const sleep = () => new Promise(() => {});
  await assert.rejects(withTimeout(Promise.reject(new Error("boom")), sleep, 100), /boom/);
});

test("withTimeout hands the limit to the sleep", async () => {
  let seen = null;
  await withTimeout(Promise.resolve(1), (ms) => { seen = ms; return new Promise(() => {}); }, 250);
  assert.equal(seen, 250);
});

test("withTimeout rejects with a TimeoutError that isTimeout recognises", async () => {
  const never = new Promise(() => {});
  const error = await withTimeout(never, () => Promise.resolve(), 100).catch((e) => e);
  assert.ok(error instanceof TimeoutError);
  assert.equal(isTimeout(error), true);
});

test("isTimeout is false for other errors and values", async () => {
  const error = await withTimeout(Promise.reject(new Error("boom")), () => new Promise(() => {}), 100).catch((e) => e);
  assert.equal(isTimeout(error), false);
  assert.equal(isTimeout(new Error("The call timed out after 5 ms.")), false);
  assert.equal(isTimeout(null), false);
});

test("pendingState stays pending while the shell is idle and no URL shows", () => {
  const p = { until: 1000 };
  assert.equal(pendingState({ pending: p, now: 500, idle: true, url: null }), "pending");
  assert.equal(pendingState({ pending: p, now: 500, idle: null, url: null }), "pending");
});

test("pendingState clears when the shell is no longer idle or a URL shows", () => {
  const p = { until: 1000 };
  assert.equal(pendingState({ pending: p, now: 500, idle: false, url: null }), "cleared");
  assert.equal(pendingState({ pending: p, now: 500, idle: true, url: "http://localhost:3000" }), "cleared");
});

test("pendingState expires at the deadline, and clearing wins over expiry", () => {
  const p = { until: 1000 };
  assert.equal(pendingState({ pending: p, now: 1000, idle: true, url: null }), "expired");
  assert.equal(pendingState({ pending: p, now: 2000, idle: false, url: null }), "cleared");
});

test("PENDING_MS is a positive number of milliseconds", () => {
  assert.ok(PENDING_MS >= 60_000);
});

test("parseJson gives the value, or null for text that is not JSON", () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.equal(parseJson("{nope"), null);
});

test("localWatchPanes keeps the watcher panes of spaces on this computer", () => {
  const spaces = [
    { id: "s1", machine: null, tabs: [{ id: "t1" }] },
    { id: "s2", machine: "build-box", tabs: [{ id: "t2" }] },
  ];
  const panes = [
    { terminal: "a", tab: "t1", name: "watch: web" },
    { terminal: "b", tab: "t1", name: "shell" },
    { terminal: "c", tab: "t2", name: "watch: api" },
    { terminal: "d", tab: "t9", name: "watch: docs" },
  ];
  assert.deepEqual(localWatchPanes(panes, spaces).map((p) => p.terminal), ["a", "d"]);
});

test("pollPlan reads the project's watchers on every poll, and the others only when they are due", () => {
  const mine = [{ terminal: "m" }];
  const others = [{ terminal: "o1" }, { terminal: "o2" }];
  assert.equal(OTHERS_MS, 15_000);
  assert.deepEqual(pollPlan({ mine, others, due: true, cursor: 0 }).watchers.map((p) => p.terminal), ["m", "o1", "o2"]);
  assert.deepEqual(pollPlan({ mine, others, due: false, cursor: 0 }), { watchers: mine, cursor: 0, others: false });
  assert.deepEqual(pollPlan({ mine: [], others: [], due: true, cursor: 0 }), { watchers: [], cursor: 0, others: false });
  assert.equal(pollPlan({ mine, others, due: true, cursor: 0 }).others, true);
});

test("pollPlan reads at most MAX_OTHERS other watchers per turn, and the cursor goes on from there", () => {
  const others = Array.from({ length: MAX_OTHERS + 3 }, (_, i) => ({ terminal: `o${i}` }));
  const first = pollPlan({ mine: [], others, due: true, cursor: 0 });
  const second = pollPlan({ mine: [], others, due: true, cursor: first.cursor });
  assert.equal(first.watchers.length, MAX_OTHERS);
  assert.equal(second.watchers.length, MAX_OTHERS);
  assert.deepEqual(first.watchers.slice(0, 2).map((p) => p.terminal), ["o0", "o1"]);
  assert.deepEqual(second.watchers.slice(0, 3).map((p) => p.terminal), [`o${MAX_OTHERS}`, `o${MAX_OTHERS + 1}`, `o${MAX_OTHERS + 2}`]);
  assert.equal(new Set([...first.watchers, ...second.watchers]).size, others.length);
});

test("pollPlan keeps the cursor when the others are not due, so no watcher misses its turn", () => {
  const others = Array.from({ length: MAX_OTHERS + 3 }, (_, i) => ({ terminal: `o${i}` }));
  const skipped = pollPlan({ mine: [{ terminal: "m" }], others, due: false, cursor: 5 });
  assert.equal(skipped.cursor, 5);
  assert.equal(pollPlan({ mine: [], others, due: true, cursor: 5 }).watchers[0].terminal, "o5");
  // A cursor past a list that shrank starts again inside it.
  assert.equal(pollPlan({ mine: [], others, due: true, cursor: 40 }).watchers[0].terminal, `o${40 % others.length}`);
});

test("runningSince: no start time while the shell is idle, then the first running read starts it", () => {
  assert.equal(runningSince(undefined, true, 1000), undefined);
  assert.equal(runningSince(500, true, 1000), undefined);
  assert.equal(runningSince(undefined, false, 1000), 1000);
  assert.equal(runningSince(500, false, 1000), 500);
  // A stopped server reads the same on each poll, so its live entry does not change.
  const first = runningSince(undefined, true, 1000);
  assert.equal(runningSince(first, true, 6000), first);
});
