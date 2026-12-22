#!/usr/bin/env node
// Shows the live Playwright browser of one agent in this terminal, and sends the
// mouse and keyboard to the page after "Take control".
//
//   node view.mjs --agent <terminal> --pid <agent pid> --browser <guid>

import { execFile, execFileSync, spawn } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { parseArgs } from "node:util";
import { VIEWER, isGuid, ownerArgs, parseDescriptor, registryDir } from "./browser-registry.js";
import { drawBar } from "./bar.js";
import { chooseBrowser } from "./choose.js";
import { createControl } from "./control.js";
import { openCommand } from "./file-view.js";
import { createFrames } from "./frames.js";
import { parseInput, pagePoint } from "./input.js";
import { clearImage, drawImage, fitPage } from "./kitty.js";

/** The shortest time between two pictures. */
const FRAME_MS = 100;
/** How long to wait for the terminal to confirm a picture. */
const ACK_MS = 1000;
/** How often to look for the agent's next browser and for the agent itself. */
const CHECK_MS = 2000;
/** How long a lone Esc byte waits for the rest of a sequence. */
const ESC_MS = 40;
/** How many times to try a browser that does not answer. */
const CONNECT_TRIES = 3;
const MAX_WIDTH = 1920;
const MAX_HEIGHT = 1200;
const BAR_ROWS = 1;

const { values } = parseArgs({ options: { agent: { type: "string" }, pid: { type: "string" }, browser: { type: "string" } } });
const agentPid = Number(values.pid);
const registry = registryDir(process.platform, homedir());
if (!Number.isInteger(agentPid) || agentPid <= 1 || !registry || !process.stdin.isTTY) {
  console.error("usage: view.mjs --agent <terminal> --pid <agent pid> --browser <guid>, in a terminal");
  process.exit(2);
}

const require = createRequire(import.meta.url);
const out = process.stdout;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = () => {};

const screen = { cols: out.columns, rows: out.rows, cellW: 10, cellH: 20 };
let pixels = false;
const control = createControl(() => paintBar());

let browser = null;
/** Browsers that ended or that belong to another agent. */
const passed = new Set();
/** Failed connections, by browser. */
const failed = new Map();
let page = null;
/** The page that the person picked; null follows the newest one. */
let picked = null;
let titles = new Map();
let cast = null;
let castRun = 0;

/** The pictures of the page: `{ png, width, height, done }`. */
const frames = createFrames();
let box = null;
let hits = [];
let ackWaiter = null;

/** The output of a command, or null when it could not run or took too long. */
function run(command, args) {
  return new Promise((resolve) => {
    // `lsof` exits 1 when one of the sockets has no process, and still prints the others.
    execFile(command, args, { timeout: 10_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error && typeof error.code !== "number" ? null : stdout));
  });
}

// --- Drawing

function pages() {
  return browser ? browser.contexts().flatMap((context) => context.pages()) : [];
}

function paintBar() {
  const bar = drawBar({
    cols: screen.cols,
    control: control.on,
    closed: browser === null,
    url: page ? page.url() : "",
    pages: pages().map((entry) => ({ title: titles.get(entry) || entry.url(), current: entry === page })),
  });
  hits = bar.hits;
  out.write(`\x1b[1;1H\x1b[2K${bar.text}`);
}

async function readTitles() {
  const read = await Promise.all(pages().map(async (entry) => [entry, await Promise.race([entry.title().catch(() => ""), sleep(1000).then(() => "")])]));
  titles = new Map(read);
  paintBar();
}

/** Draws the newest picture, one at a time; the browser sends the next one after `done`. */
async function drawLoop() {
  for (;;) {
    const shown = frames.take();
    if (!shown) {
      await sleep(15);
      continue;
    }
    const started = Date.now();
    box = { ...fitPage(screen, shown, BAR_ROWS), page: { width: shown.width, height: shown.height } };
    const acked = new Promise((resolve) => {
      ackWaiter = resolve;
    });
    out.write(drawImage(shown.png, box));
    await Promise.race([acked, sleep(ACK_MS)]);
    ackWaiter = null;
    shown.done();
    await sleep(Math.max(0, FRAME_MS - (Date.now() - started)));
  }
}

function repaint() {
  out.write(`\x1b[2J${clearImage}`);
  paintBar();
  frames.again();
}

// --- The browser

/** Shows a page. `chosen` says that the person picked it, so control can go on there. */
async function show(next, chosen = false) {
  const mine = ++castRun;
  const old = cast;
  cast = null;
  control.follow(next, chosen);
  page = next;
  paintBar();
  if (old) await old.detach().catch(quiet);
  if (!next || mine !== castRun) return;
  try {
    const session = await next.context().newCDPSession(next);
    if (mine !== castRun) return void session.detach().catch(quiet);
    cast = session;
    session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const done = () => session.send("Page.screencastFrameAck", { sessionId }).catch(quiet);
      if (mine !== castRun) return void done();
      frames.put({ png: data, width: metadata.deviceWidth, height: metadata.deviceHeight, done });
    });
    await session.send("Page.startScreencast", {
      format: "png",
      maxWidth: Math.min(MAX_WIDTH, Math.max(320, Math.round(screen.cols * screen.cellW))),
      maxHeight: Math.min(MAX_HEIGHT, Math.max(200, Math.round((screen.rows - BAR_ROWS) * screen.cellH))),
    });
  } catch {
    // The page closed while its picture started; its close event shows another one.
  }
}

function followPage(entry) {
  entry.on("close", () => {
    if (picked === entry) picked = null;
    if (page === entry) show(pages().filter((other) => other !== entry).at(-1) ?? null);
    readTitles();
  });
  entry.on("framenavigated", (moved) => {
    if (moved === entry.mainFrame()) paintBar();
  });
  entry.on("load", readTitles);
}

function followContext(context) {
  context.pages().forEach(followPage);
  context.on("page", (entry) => {
    followPage(entry);
    if (!picked) show(entry);
    readTitles();
  });
}

async function attach({ guid, endpoint, lib }) {
  let next;
  try {
    // The browser's own Playwright, because both ends must have the same version.
    next = await require(lib).chromium.connect(endpoint, { timeout: 5000 });
  } catch {
    const tries = (failed.get(guid) ?? 0) + 1;
    failed.set(guid, tries);
    if (tries >= CONNECT_TRIES) passed.add(guid);
    return;
  }
  browser = next;
  picked = null;
  next.on("disconnected", () => {
    if (browser !== next) return;
    passed.add(guid);
    browser = null;
    page = null;
    cast = null;
    castRun++;
    control.follow(null);
    paintBar();
  });
  next.on("context", followContext);
  next.contexts().forEach(followContext);
  await show(pages().at(-1) ?? null);
  await readTitles();
}

async function describe(guid) {
  const parsed = parseDescriptor(await readFile(join(registry, guid), "utf8").catch(() => ""), guid);
  if (parsed === null) passed.add(guid);
  return parsed === null || parsed === "partial" ? null : parsed;
}

/** The browser that the toolbar asked for, then the agent's newest live one. */
async function findBrowser() {
  const names = (await readdir(registry).catch(() => [])).filter((name) => isGuid(name) && !passed.has(name));
  const found = (await Promise.all(names.map(describe))).filter(Boolean);
  if (found.length === 0) return null;
  const [sockets, tree] = await Promise.all([run("lsof", ownerArgs(found.map((entry) => entry.endpoint))), run("ps", ["-A", "-o", "pid=,ppid="])]);
  if (sockets === null || !tree) return null;
  const dated = await Promise.all(found.map(async (entry) => ({ ...entry, time: await stat(join(registry, entry.guid)).then((info) => info.mtimeMs, () => 0) })));
  const { next, others } = chooseBrowser(dated, sockets, tree, agentPid, values.browser);
  others.forEach((guid) => passed.add(guid));
  return next;
}

function agentAlive() {
  try {
    process.kill(agentPid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

async function browserLoop() {
  for (;;) {
    if (!agentAlive()) return quit(true);
    if (!browser) {
      const next = await findBrowser();
      if (next) await attach(next);
    }
    await sleep(CHECK_MS);
  }
}

// --- Input

function openPage() {
  const url = page?.url() ?? "";
  if (!/^https?:\/\//.test(url)) return;
  const { command, args } = openCommand(process.platform === "darwin" ? "macos" : "linux", url);
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", quiet);
  child.unref();
}

function clickBar(cell) {
  const hit = hits.find(({ from, to }) => cell >= from && cell < to);
  if (hit?.action === "control") control.set(!control.on);
  if (hit?.action === "open") openPage();
  if (hit?.action === "page") {
    picked = pages()[hit.index] ?? null;
    if (picked) show(picked, true);
  }
}

function onMouse(event) {
  // Without pixel reports a position is a cell; use the middle of it.
  const point = pixels ? event : { x: (event.x - 0.5) * screen.cellW + 1, y: (event.y - 0.5) * screen.cellH + 1 };
  if (event.type === "down" && point.y <= BAR_ROWS * screen.cellH) {
    if (event.button === "left") clickBar(Math.floor((point.x - 1) / screen.cellW));
    return;
  }
  if (box) control.mouse(event, pagePoint(point, box.rect, box.page));
}

function onEvent(event) {
  if (event.type === "ack") return void ackWaiter?.();
  if (event.type === "pixels") return void (pixels = event.on);
  if (event.type === "cell") {
    if (event.width > 0 && event.height > 0 && (event.width !== screen.cellW || event.height !== screen.cellH)) {
      Object.assign(screen, { cellW: event.width, cellH: event.height });
      repaint();
      if (page) show(page);
    }
    return;
  }
  if (event.type === "toggle") return control.set(!control.on);
  if (event.type === "text" || event.type === "key") return control.keyboard(event);
  onMouse(event);
}

const decoder = new StringDecoder("utf8");
let pending = "";
let escTimer = null;

function onInput(data, flush = false) {
  clearTimeout(escTimer);
  const { events, rest } = parseInput(pending + data, flush);
  pending = rest;
  events.forEach(onEvent);
  if (pending === "\x1b") escTimer = setTimeout(() => onInput("", true), ESC_MS);
}

// --- Start and end

let ended = false;

/**
 * Leaves the terminal as it was. With `closePane`, it also ends the shell that
 * Herdr runs the program in, so the pane closes.
 */
function quit(closePane = false) {
  if (ended) return;
  ended = true;
  out.write(`${clearImage}\x1b[?1016l\x1b[?1006l\x1b[?1003l\x1b[?2004l\x1b[?25h\x1b[?1049l`);
  if (closePane) {
    try {
      const parent = execFileSync("ps", ["-o", "args=", "-p", String(process.ppid)], { encoding: "utf8" });
      if (parent.includes(VIEWER)) process.kill(process.ppid, "SIGHUP");
    } catch {
      // The pane stays open with a shell.
    }
  }
  process.exit(0);
}

for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) process.on(signal, () => quit());
out.on("error", () => process.exit(0));
process.stdin.setRawMode(true);
process.stdin.on("data", (data) => onInput(decoder.write(data)));
process.stdin.on("end", () => quit());
out.on("resize", () => {
  Object.assign(screen, { cols: out.columns, rows: out.rows });
  out.write("\x1b[16t");
  repaint();
  if (page) show(page);
});

out.write(`\x1b]0;Browser\x07\x1b[?1049h\x1b[?25l\x1b[2J\x1b[?1003h\x1b[?1006h\x1b[?1016h\x1b[?2004h\x1b[?1016$p\x1b[16t`);
paintBar();
drawLoop();
browserLoop();
