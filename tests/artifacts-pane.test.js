import { test } from "node:test";
import assert from "node:assert/strict";
import { loadView } from "./herdr-stubs.js";

const DIR = "/home/test/.config/herdr-app";
const ACCOUNT = "/home/test/.claude";
const PLAN = "/home/test/repo/plan.md";
const KEY = `${ACCOUNT}|s-1`;
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** A board with one live agent in t1 that wrote plan.md. */
function board({ live = true } = {}) {
  return {
    readAt: 1,
    sessions: {
      [KEY]: {
        account: ACCOUNT,
        sessionId: "s-1",
        cwd: "/home/test/repo",
        transcript: `${ACCOUNT}/projects/-home-test-repo/s-1.jsonl`,
        terminal: "t1",
        live,
        agent: { space: "s1", spaceName: "Example space", tabName: "Example tab", title: "Example title" },
        lastSeen: 1,
        files: [{ path: PLAN, created: true }],
      },
    },
    files: { [PLAN]: { exists: true, mtime: 1000, crc: "11 5", size: 5 } },
    notes: [],
  };
}

/** A made-up Herdr with the board above, plan.md on disk, and an hc that records its calls. */
function fakeHerdr({ store = {}, view = "artifact", hcReply = { code: 0, stdout: "", stderr: "" } } = {}) {
  const herdr = {
    // Another copy holds the read lock, so this copy draws the board above and runs no read.
    store: { "argus-artifacts.board": board(), "argus-artifacts.selected": { path: PLAN }, "argus-artifacts.lock": { owner: "other", until: Date.now() + 60_000 }, ...store },
    files: { [PLAN]: "# Plan" },
    hcCalls: [],
    hcReply,
    execs: [],
    commands: [],
    toasts: [],
    appHome: () => DIR,
    home: () => "/home/test",
    checking: () => false,
    props: () => ({ view }),
    theme: () => ({}),
    window: () => ({ platform: "macos" }),
    focused: () => ({ space: "s1", tab: "tab1", pane: "p1" }),
    spaces: () => [{ id: "s1", active: true, tabs: [{ id: "tab1", active: true }] }],
    panes: () => [{ pane: "p1", terminal: "t1", tab: "tab1", focused: true }],
    terminals: () => [{ address: "t1", state: "live", program: { key: "claude" }, foreground: { pid: 101 } }],
    agents: () => [],
    readTextFile: async (path) => herdr.files[path] ?? null,
    watchFolder: () => Object.assign(new Promise(() => {}), { cancel() {} }),
    shared: (key) => herdr.store[key],
    setShared: (key, value) => {
      herdr.store[key] = value;
    },
    run: (name, args) => herdr.commands.push([name, args]),
    notify: (toast) => herdr.toasts.push(toast),
    closeOverlay: () => {},
    openOverlay: () => "o1",
    hc: async (args) => {
      herdr.hcCalls.push(args);
      return herdr.hcReply;
    },
    exec: async (command, args) => {
      herdr.execs.push([command, args]);
      return { code: 0, stdout: "", stderr: "" };
    },
  };
  globalThis.herdrStub = herdr;
  return herdr;
}

function fakeCx() {
  const cx = {
    clipboard: [],
    write_to_clipboard: (text) => cx.clipboard.push(text),
    spawn: (body) => body(cx),
    sleep: () => Promise.resolve(),
    notify: () => {},
    timer: { every: () => ({ cancel() {} }), after: () => ({ cancel() {} }) },
    focus_handle: () => ({ focus() {} }),
    stop_propagation() {},
  };
  return cx;
}

/** A text box that holds `text`, in place of the textarea the stubs cannot run. */
function fakeInput(text) {
  const input = { text, value: () => input.text, set_value: (next) => (input.text = next), on() {}, set_auto_grow() {}, focus() {} };
  return input;
}

async function openPane(herdr) {
  const View = await loadView("argus-artifacts");
  const view = new View();
  const cx = fakeCx();
  view.init({}, cx);
  view.feedback = fakeInput("");
  await settle();
  view.render(cx);
  await settle();
  return { view, cx };
}

test("the pane reads the selected file and names its pane after it", async () => {
  const herdr = fakeHerdr();
  const { view } = await openPane(herdr);
  assert.deepEqual(view.shown, { path: PLAN, crc: "11 5", kind: "text", text: "# Plan", image: null });
  assert.equal(herdr.store["argus-artifacts.paneTitle"], "plan.md");
  view.close();
});

test("the pane reads the file again when its checksum changes", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  herdr.files[PLAN] = "# Plan v2";
  herdr.store["argus-artifacts.board"] = { ...board(), files: { [PLAN]: { exists: true, mtime: 2000, crc: "22 8", size: 8 } } };
  view.render(cx);
  await settle();
  assert.equal(view.shown.text, "# Plan v2");
  assert.equal(view.shown.crc, "22 8");
  view.close();
});

test("Send to agent pastes the feedback into the agent's terminal and records it", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Split step 2 in two.";
  view.send(cx);
  await settle();
  assert.deepEqual(herdr.hcCalls, [["send", "t1", `\nReview of ${PLAN}:\n\nSplit step 2 in two.`]]);
  const review = herdr.store["argus-artifacts.reviews"][PLAN];
  assert.equal(review.kind, "feedback");
  assert.equal(review.crc, "11 5");
  assert.equal(view.feedback.text, "");
  assert.equal(view.sendError, null);
  view.close();
});

test("Send to agent sends the draft for the file it was written on, after the selection moved", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Split step 2 in two.";
  // Another copy selects a new file; this pane has not drawn it yet.
  herdr.store["argus-artifacts.selected"] = { path: "/home/test/repo/other.md" };
  view.send(cx);
  await settle();
  assert.deepEqual(herdr.hcCalls, [["send", "t1", `\nReview of ${PLAN}:\n\nSplit step 2 in two.`]]);
  assert.equal(herdr.store["argus-artifacts.reviews"][PLAN].kind, "feedback");
  view.close();
});

test("a failed send shows why and records nothing", async () => {
  const herdr = fakeHerdr({ hcReply: { code: 1, stdout: "", stderr: "t1 is blocked\n" } });
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Fix it.";
  view.send(cx);
  await settle();
  assert.equal(view.sendError, "Could not send the feedback: t1 is blocked");
  assert.equal(herdr.store["argus-artifacts.reviews"], undefined);
  assert.equal(view.feedback.text, "Fix it.");
  view.close();
});

test("nothing is sent when the agent has ended or the feedback is empty", async () => {
  const herdr = fakeHerdr({ store: { "argus-artifacts.board": board({ live: false }) } });
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Fix it.";
  view.send(cx);
  herdr.store["argus-artifacts.board"] = board();
  view.feedback.text = "   ";
  view.send(cx);
  await settle();
  assert.deepEqual(herdr.hcCalls, []);
  view.close();
});

test("Open in default app opens a document with its app and any other file as text", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  view.openInApp(cx, PLAN);
  view.openInApp(cx, "/home/test/repo/run.sh");
  await settle();
  assert.deepEqual(herdr.execs.filter(([command]) => command === "open"), [
    ["open", [PLAN]],
    ["open", ["-t", "/home/test/repo/run.sh"]],
  ]);
  view.close();
});

test("Mark reviewed records the checksum, and a second click takes the review back", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  const row = () => ({ path: PLAN, crc: "11 5", status: herdr.store["argus-artifacts.reviews"]?.[PLAN] ? "reviewed" : "new" });
  view.toggleReviewed(cx, row());
  assert.equal(herdr.store["argus-artifacts.reviews"][PLAN].kind, "reviewed");
  view.toggleReviewed(cx, row());
  assert.deepEqual(herdr.store["argus-artifacts.reviews"], {});
  view.close();
});

test("a copy reads only while it holds the lock, and gives the lock back when it closes", async () => {
  const herdr = fakeHerdr({ view: "board", store: { "argus-artifacts.lock": { owner: "other", until: Date.now() + 60_000 } } });
  const View = await loadView("argus-artifacts");
  const view = new View();
  view.init({}, fakeCx());
  await settle();
  // Another copy holds the lock: no ps runs.
  assert.equal(herdr.execs.filter(([command]) => command === "ps").length, 0);
  herdr.store["argus-artifacts.lock"] = { owner: "other", until: 0 };
  view.tick(fakeCx(), false);
  await settle();
  assert.equal(herdr.store["argus-artifacts.lock"].owner, view.owner);
  assert.equal(herdr.execs.filter(([command]) => command === "ps").length, 1);
  view.close();
  assert.equal(herdr.store["argus-artifacts.lock"].until, 0);
});
