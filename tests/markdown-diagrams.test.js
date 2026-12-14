import { test } from "node:test";
import assert from "node:assert/strict";
import { createDiagrams, newestFirst, withOwnPath } from "../mods/argus-markdown/diagrams.js";
import { diagramFile } from "../mods/argus-markdown/preview.js";

const APP = "/home/test/.config/herdr-app";
const DIR = `${APP}/argus-cache/markdown`;
const SVG = '<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg"></svg>';

/**
 * A made-up host: files in a map, and `exec` answered by `run(command, args)`.
 * By default `mmdc` writes SVG to its `-o` path.
 */
function fakeHost({ run } = {}) {
  const host = {
    files: new Map(),
    calls: [],
    appHome: () => APP,
    home: () => "/home/test",
    clock: 0,
    now: () => host.clock,
    readTextFile: async (path) => host.files.get(path) ?? null,
    writeTextFile: async (path, text, expected) => {
      if ((host.files.get(path) ?? null) !== expected) throw new Error("stale");
      host.files.set(path, text);
      return null;
    },
    exec: async (command, args = [], options = {}) => {
      host.calls.push([command, args, options]);
      if (run) return run(command, args);
      if (command === "mv") {
        host.files.set(args[2], host.files.get(args[1]));
        host.files.delete(args[1]);
        return { code: 0, stdout: "", stderr: "" };
      }
      if (command === "rm") {
        for (const path of args.slice(1)) host.files.delete(path);
        return { code: 0, stdout: "", stderr: "" };
      }
      if (args[0] === "--version") return { code: 0, stdout: "11.0.0", stderr: "" };
      if (!args.includes("-o")) return { code: 0, stdout: "", stderr: "" };
      host.files.set(args[args.indexOf("-o") + 1], SVG);
      return { code: 0, stdout: "", stderr: "" };
    },
  };
  return host;
}

const draws = (host) => host.calls.filter(([, args]) => args.includes("-i"));

test("find returns the first candidate whose --version exits 0", async () => {
  const host = fakeHost({
    run: async (command, args) => {
      if (command === "mmdc") throw new Error("not found");
      return { code: command === "env" && args[1] === "/opt/homebrew/bin/mmdc" ? 0 : 1, stdout: "", stderr: "" };
    },
  });
  const diagrams = createDiagrams(host);
  assert.equal(await diagrams.find(), "/opt/homebrew/bin/mmdc");
  const calls = host.calls.length;
  assert.equal(await diagrams.find(), "/opt/homebrew/bin/mmdc");
  assert.equal(host.calls.length, calls);
  assert.deepEqual(host.calls[0][1], ["--version"]);
  assert.equal(host.calls[0][2].timeout, 10000);
});

test("find returns null when no candidate runs", async () => {
  const host = fakeHost({ run: async () => { throw new Error("not found"); } });
  assert.equal(await createDiagrams(host).find(), null);
});

test("draw runs mmdc and returns the picture", async () => {
  const host = fakeHost();
  const name = diagramFile("graph TD", true);
  const result = await createDiagrams(host).draw("graph TD", true);
  assert.deepEqual(result, { kind: "ready", path: `argus-cache/markdown/${name}`, size: { w: 400, h: 200 } });
  const [command, args, options] = draws(host)[0];
  assert.equal(command, "mmdc");
  const stem = `${DIR}/${name.replace(/\.svg$/, "")}`;
  const own = args[1].slice(stem.length + 1).replace(/\.mmd$/, "");
  assert.match(own, /^[a-z0-9]+-\d+$/);
  assert.deepEqual(args, ["-i", `${stem}.${own}.mmd`, "-o", `${stem}.${own}.svg`, "-t", "dark", "-b", "transparent", "-c", `${DIR}/mermaid-config.json`]);
  assert.equal(options.timeout, 60000);
  assert.equal(host.files.get(`${DIR}/${name}`), SVG);
  const move = callsTo(host, "mv")[0];
  assert.deepEqual(move[1], ["-f", `${stem}.${own}.svg`, `${DIR}/${name}`]);
  assert.ok(host.calls.some(([cmd, a]) => cmd === "mkdir" && a[0] === "-p" && a[1] === DIR));
});

test("draw uses the default theme for a light background", async () => {
  const host = fakeHost();
  await createDiagrams(host).draw("graph TD", false);
  assert.equal(draws(host)[0][1][5], "default");
});

test("a drawn diagram on disk is reused", async () => {
  const host = fakeHost();
  host.files.set(`${DIR}/${diagramFile("graph TD", true)}`, SVG);
  const result = await createDiagrams(host).draw("graph TD", true);
  assert.equal(result.kind, "ready");
  assert.deepEqual(draws(host), []);
});

for (const [label, run] of [
  ["exit 0 with no SVG", async (command, args) => ({ code: 0, stdout: args[0] === "--version" ? "11" : "", stderr: "" })],
  ["an SVG with no viewBox", async (command, args) => {
    if (args.includes("-o")) hostRef.files.set(args[args.indexOf("-o") + 1], "<svg></svg>");
    return { code: 0, stdout: "", stderr: "" };
  }],
  ["exit 1", async (command, args) => ({ code: args.includes("-o") ? 1 : 0, stdout: "", stderr: "Parse error" })],
  ["an exec that throws", async (command, args) => {
    if (args.includes("-o")) throw new Error("timeout");
    return { code: 0, stdout: "", stderr: "" };
  }],
]) {
  test(`draw fails for ${label}`, async () => {
    const host = fakeHost({ run });
    hostRef = host;
    assert.deepEqual(await createDiagrams(host).draw("graph TD", true), { kind: "failed" });
  });
}
/** The host of the running failure test, for the runs that write files. */
let hostRef = null;

test("draws run one at a time", async () => {
  const host = fakeHost();
  const release = [];
  const order = [];
  host.exec = async (command, args = []) => {
    host.calls.push([command, args, {}]);
    if (!args.includes("-o")) return { code: 0, stdout: "", stderr: "" };
    order.push(`start ${args[1]}`);
    await new Promise((resolve) => release.push(resolve));
    host.files.set(args[args.indexOf("-o") + 1], SVG);
    order.push(`end ${args[1]}`);
    return { code: 0, stdout: "", stderr: "" };
  };
  const diagrams = createDiagrams(host);
  const first = diagrams.draw("graph A", true);
  const second = diagrams.draw("graph B", true);
  for (let i = 0; i < 20 && release.length === 0; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(release.length, 1);
  release.shift()();
  await first;
  for (let i = 0; i < 20 && release.length === 0; i += 1) await new Promise((resolve) => setImmediate(resolve));
  release.shift()();
  await second;
  assert.deepEqual(order.map((entry) => entry.split(" ")[0]), ["start", "end", "start", "end"]);
});

test("draw turns off HTML labels, which Herdr's SVG renderer does not draw", async () => {
  const host = fakeHost();
  await createDiagrams(host).draw("graph TD", true);
  const config = JSON.parse(host.files.get(`${DIR}/mermaid-config.json`));
  assert.equal(config.htmlLabels, false);
  assert.equal(config.flowchart.htmlLabels, false);
});

const NVM = (version) => `/home/test/.nvm/versions/node/${version}/bin/mmdc`;

test("find looks in nvm's node folders, newest first, and runs mmdc with its folder first on PATH", async () => {
  const host = fakeHost({
    run: async (command, args) => {
      if (command === "/bin/sh") return { code: 0, stdout: `${NVM("v20.11.0")}\n${NVM("v24.2.1")}\n${NVM("v9.9.9")}\n`, stderr: "" };
      if (command === "mkdir" || command === "mv") return { code: 0, stdout: "", stderr: "" };
      if (command !== "env") throw new Error("not found");
      if (args[2] === "--version") return { code: args[1] === NVM("v24.2.1") ? 0 : 1, stdout: "", stderr: "" };
      host.files.set(args[args.indexOf("-o") + 1], SVG);
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  const diagrams = createDiagrams(host);
  assert.equal(await diagrams.find(), NVM("v24.2.1"));
  const probes = host.calls.filter(([command, args]) => command === "env" && args[2] === "--version").map(([, args]) => args[1]).filter((path) => path.includes("/.nvm/"));
  assert.deepEqual(probes, [NVM("v24.2.1")]);
  assert.equal((await diagrams.draw("graph TD", true)).kind, "ready");
  const [command, args] = draws(host).at(-1);
  assert.equal(command, "env");
  assert.match(args[0], /^PATH=\/home\/test\/\.nvm\/versions\/node\/v24\.2\.1\/bin:/);
  assert.equal(args[1], NVM("v24.2.1"));
});

test("find asks again a minute after it found nothing", async () => {
  const host = fakeHost({ run: async () => { throw new Error("not found"); } });
  const diagrams = createDiagrams(host);
  assert.equal(await diagrams.find(), null);
  const calls = host.calls.length;
  assert.equal(await diagrams.find(), null);
  assert.equal(host.calls.length, calls);
  host.clock = 60001;
  assert.equal(await diagrams.find(), null);
  assert.ok(host.calls.length > calls);
});

test("callers during a new search after the expiry share one search", async () => {
  const host = fakeHost({ run: async () => { throw new Error("not found"); } });
  const diagrams = createDiagrams(host);
  assert.equal(await diagrams.find(), null);
  const calls = host.calls.length;
  host.clock = 60001;
  const answers = await Promise.all([diagrams.find(), diagrams.find(), diagrams.find()]);
  assert.deepEqual(answers, [null, null, null]);
  const searches = host.calls.slice(calls).filter(([command]) => command === "/bin/sh");
  assert.equal(searches.length, 1);
});

test("two drawers that both create the config file both draw", async () => {
  const host = fakeHost();
  const first = createDiagrams(host);
  const second = createDiagrams(host);
  const results = await Promise.all([first.draw("graph TD\nA-->B", true), second.draw("graph LR\nC-->D", true)]);
  assert.deepEqual(results.map((result) => result.kind), ["ready", "ready"]);
});

test("newestFirst sorts nvm paths by Node version", () => {
  assert.deepEqual(newestFirst([NVM("v9.9.9"), NVM("v24.2.1"), NVM("v20.11.0"), NVM("v24.10.0")]), [NVM("v24.10.0"), NVM("v24.2.1"), NVM("v20.11.0"), NVM("v9.9.9")]);
});

test("withOwnPath puts a path's folder first on PATH and leaves a bare name alone", () => {
  assert.deepEqual(withOwnPath("mmdc", ["--version"]), ["mmdc", ["--version"]]);
  const [command, args] = withOwnPath("/home/test/bin/mmdc", ["--version"]);
  assert.equal(command, "env");
  assert.deepEqual(args.slice(1), ["/home/test/bin/mmdc", "--version"]);
  assert.match(args[0], /^PATH=\/home\/test\/bin:\/opt\/homebrew\/bin:/);
});

test("an SVG over 1 MiB is sized from its start and reused", async () => {
  const host = fakeHost();
  const name = diagramFile("graph TD", true);
  const out = `${DIR}/${name}`;
  const read = host.readTextFile;
  host.readTextFile = async (path) => {
    if (path.endsWith(".svg") && host.files.has(path)) throw new Error("Text file exceeds 1 MiB");
    return read(path);
  };
  const exec = host.exec;
  host.exec = async (command, args = [], options = {}) => {
    if (command === "head") {
      host.calls.push([command, args, options]);
      return { code: 0, stdout: host.files.get(args[2]) ?? "", stderr: "" };
    }
    return exec(command, args, options);
  };
  const diagrams = createDiagrams(host);
  const first = await diagrams.draw("graph TD", true);
  assert.deepEqual(first, { kind: "ready", path: `argus-cache/markdown/${name}`, size: { w: 400, h: 200 } });
  assert.equal(draws(host).length, 1);
  assert.equal((await diagrams.draw("graph TD", true)).kind, "ready");
  assert.equal(draws(host).length, 1);
  const head = callsTo(host, "head").at(-1);
  assert.deepEqual(head.slice(0, 2), ["head", ["-c", "65536", out]]);
  assert.equal(head[2].timeout, 10000);
});

test("two panes drawing the same diagram at once use their own files and both get the picture", async () => {
  const host = fakeHost();
  let open;
  const gate = new Promise((resolve) => (open = resolve));
  const waiting = [];
  const exec = host.exec;
  host.exec = async (command, args = [], options = {}) => {
    if (!args.includes("-o")) return exec(command, args, options);
    host.calls.push([command, args, options]);
    waiting.push([args[args.indexOf("-i") + 1], args[args.indexOf("-o") + 1]]);
    await gate;
    host.files.set(args[args.indexOf("-o") + 1], SVG);
    return { code: 0, stdout: "", stderr: "" };
  };
  const first = createDiagrams(host).draw("graph TD", true);
  const second = createDiagrams(host).draw("graph TD", true);
  for (let i = 0; i < 50 && waiting.length < 2; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(waiting.length, 2);
  assert.notEqual(waiting[0][0], waiting[1][0]);
  assert.notEqual(waiting[0][1], waiting[1][1]);
  open();
  const results = await Promise.all([first, second]);
  assert.deepEqual(results.map((result) => result.kind), ["ready", "ready"]);
  const final = `${DIR}/${diagramFile("graph TD", true)}`;
  assert.equal(host.files.get(final), SVG);
  assert.deepEqual([...host.files.keys()].filter((path) => path.endsWith(".mmd") || (path.endsWith(".svg") && path !== final)), []);
});

test("one pane's draws each use their own files", async () => {
  const host = fakeHost();
  const diagrams = createDiagrams(host);
  await diagrams.draw("graph A", true);
  await diagrams.draw("graph B", true);
  const inputs = draws(host).map(([, args]) => args[1]);
  assert.equal(new Set(inputs).size, 2);
});

const callsTo = (host, command) => host.calls.filter(([name]) => name === command);

test("the input and temp files are removed after a successful run", async () => {
  const host = fakeHost();
  await createDiagrams(host).draw("graph TD", true);
  const [, args] = draws(host)[0];
  assert.ok(callsTo(host, "rm").some(([, rm]) => rm.join(" ") === `-f ${args[1]} ${args[3]}`));
});

test("the input and temp files are removed after a failed run", async () => {
  const host = fakeHost({ run: async (command, args) => ({ code: args.includes("-o") ? 1 : 0, stdout: "", stderr: "" }) });
  assert.deepEqual(await createDiagrams(host).draw("graph TD", true), { kind: "failed" });
  const rm = callsTo(host, "rm").at(-1);
  assert.match(rm[1].join(" "), /^-f \S+\.mmd \S+\.svg$/);
});

test("the first draw prunes drawings older than 30 days, once", async () => {
  const host = fakeHost();
  const diagrams = createDiagrams(host);
  await diagrams.draw("graph A", true);
  await diagrams.draw("graph B", true);
  const prunes = callsTo(host, "find");
  assert.equal(prunes.length, 1);
  assert.deepEqual(prunes[0][1], [DIR, "-type", "f", "-mtime", "+30", "-delete"]);
  assert.equal(prunes[0][2].timeout, 10000);
  assert.equal(callsTo(host, "find").length, 1);
});

test("a reused drawing gets its time refreshed", async () => {
  const host = fakeHost();
  const out = `${DIR}/${diagramFile("graph TD", true)}`;
  host.files.set(out, SVG);
  await createDiagrams(host).draw("graph TD", true);
  const touches = callsTo(host, "touch");
  assert.equal(touches.length, 1);
  assert.deepEqual(touches[0][1], [out]);
  assert.equal(touches[0][2].timeout, 10000);
});

test("a failing rm, find or touch does not change the result", async () => {
  const host = fakeHost();
  const exec = host.exec;
  host.exec = async (command, args = [], options = {}) => {
    if (["rm", "find", "touch"].includes(command)) {
      host.calls.push([command, args, options]);
      throw new Error("denied");
    }
    return exec(command, args, options);
  };
  const diagrams = createDiagrams(host);
  assert.equal((await diagrams.draw("graph TD", true)).kind, "ready");
  assert.equal((await diagrams.draw("graph TD", true)).kind, "ready");
  assert.ok(callsTo(host, "rm").length > 0 && callsTo(host, "find").length > 0 && callsTo(host, "touch").length > 0);
});
