import { test } from "node:test";
import assert from "node:assert/strict";
import { loadView } from "./herdr-stubs.js";

const DIR = "/home/test/.config/herdr-app";
const ACCOUNT = "/home/test/.claude";
const PLAN = "/home/test/repo/plan.md";
const KEY = `${ACCOUNT}|s-1`;
/** The build id of the loaded mod, so a lock can come from another copy of the same build. */
const { BUILD } = await import(new URL("../mods/argus-artifacts/sync.js", import.meta.url).href);
const OTHER = `${BUILD}/other`;
/** Waits until `view` has no read running. */
const idle = async (view) => {
  for (let i = 0; i < 200 && (view.reading || view.refreshQueued); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};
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
    store: { "argus-artifacts.board": board(), "argus-artifacts.selected": { path: PLAN }, "argus-artifacts.lock": { owner: OTHER, until: Date.now() + 60_000 }, ...store },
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
  assert.deepEqual(view.shown, { path: PLAN, crc: "11 5", textCrc: "11 5", kind: "text", text: "# Plan", image: null });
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
  assert.equal(view.sendErrors.has(PLAN), false);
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
  assert.equal(view.sendErrors.get(PLAN), "Could not send the feedback: t1 is blocked");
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
  const herdr = fakeHerdr({ view: "board", store: { "argus-artifacts.lock": { owner: OTHER, until: Date.now() + 60_000 } } });
  const View = await loadView("argus-artifacts");
  const view = new View();
  view.init({}, fakeCx());
  await settle();
  // Another copy holds the lock: no ps runs.
  assert.equal(herdr.execs.filter(([command]) => command === "ps").length, 0);
  herdr.store["argus-artifacts.lock"] = { owner: OTHER, until: 0 };
  view.tick(fakeCx(), false);
  await settle();
  assert.equal(herdr.store["argus-artifacts.lock"].owner, view.owner);
  assert.equal(herdr.execs.filter(([command]) => command === "ps").length, 1);
  view.close();
  assert.equal(herdr.store["argus-artifacts.lock"].until, 0);
});

/** An hc whose calls wait until the test settles them. */
function slowHc(herdr) {
  const calls = [];
  herdr.hc = (args) => {
    herdr.hcCalls.push(args);
    return new Promise((resolve, reject) => calls.push({ resolve, reject }));
  };
  return calls;
}

test("a send that fails after the timeout puts the text back in the box above what was typed since", async () => {
  const herdr = fakeHerdr();
  const calls = slowHc(herdr);
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Split step 2.";
  view.send(cx);
  await settle();
  assert.equal(view.feedback.text, "");
  view.feedback.text = "Also fix step 3.";
  calls[0].resolve({ code: 1, stdout: "", stderr: "t1 is gone\n" });
  await settle();
  assert.equal(view.feedback.text, "Split step 2.\n\nAlso fix step 3.");
  assert.equal(view.sendErrors.get(PLAN), "Could not send the feedback: t1 is gone");
  assert.equal(herdr.store["argus-artifacts.reviews"][PLAN], undefined);
  view.close();
});

test("a late failure after the pane moved to another file keeps the text in that file's draft", async () => {
  const herdr = fakeHerdr();
  const calls = slowHc(herdr);
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Split step 2.";
  view.send(cx);
  await settle();
  view.swapDraft("/home/test/repo/other.md");
  view.drafts.set(PLAN, "Typed later.");
  calls[0].reject(new Error("t1 is gone"));
  await settle();
  assert.equal(view.drafts.get(PLAN), "Split step 2.\n\nTyped later.");
  assert.equal(view.feedback.text, "");
  assert.equal(view.sendErrors.get(PLAN), "Could not send the feedback: t1 is gone");
  // The pane shows another file, so a toast says that the feedback did not go.
  assert.equal(herdr.toasts.length, 1);
  assert.equal(herdr.toasts[0].level, "error");
  assert.match(herdr.toasts[0].title, /plan\.md/);
  view.close();
});

test("send state is kept per file: another file keeps its error, and a send for one file does not block another", async () => {
  const herdr = fakeHerdr({ hcReply: { code: 1, stdout: "", stderr: "t1 is blocked\n" } });
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Fix it.";
  view.send(cx);
  await settle();
  view.swapDraft("/home/test/repo/other.md");
  assert.equal(view.sendErrors.get(PLAN), "Could not send the feedback: t1 is blocked");
  assert.equal(view.sendErrors.has("/home/test/repo/other.md"), false);
  view.sendingPaths.add("/home/test/repo/other.md");
  assert.equal(view.sendingPaths.has(PLAN), false);
  // A new send for the path clears its error.
  view.swapDraft(PLAN);
  view.send(cx);
  assert.equal(view.sendErrors.has(PLAN), false);
  await settle();
  view.close();
});

test("Mark reviewed records the checksum of the text on screen, and waits while the file loads", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  herdr.store["argus-artifacts.board"] = { ...board(), files: { [PLAN]: { exists: true, mtime: 2000, crc: "22 8", size: 8 } } };
  let finish;
  herdr.readTextFile = () => new Promise((resolve) => (finish = resolve));
  view.render(cx);
  await settle();
  assert.equal(view.shown.crc, "22 8");
  assert.equal(view.shown.textCrc, "11 5");
  view.toggleReviewed(cx, { path: PLAN, crc: "22 8", status: "new" });
  assert.equal(herdr.store["argus-artifacts.reviews"][PLAN].crc, "11 5");
  view.close();
  // A file with no text yet cannot be marked.
  const second = await openPane(fakeHerdr());
  second.view.shown = { path: PLAN, crc: "11 5", textCrc: null, kind: "loading", text: "", image: null };
  second.view.toggleReviewed(second.cx, { path: PLAN, crc: "11 5", status: "new" });
  assert.equal(globalThis.herdrStub.store["argus-artifacts.reviews"], undefined);
  finish?.("");
  second.view.close();
});

test("a Refresh during a running read runs when that read ends, and the spinner stops after it", async () => {
  const herdr = fakeHerdr({ view: "board", store: { "argus-artifacts.lock": null } });
  const View = await loadView("argus-artifacts");
  const view = new View();
  let release;
  herdr.exec = async (command, args) => {
    herdr.execs.push([command, args]);
    if (command === "ps" && !release) await new Promise((resolve) => (release = resolve));
    return { code: 0, stdout: "", stderr: "" };
  };
  const cx = fakeCx();
  view.init({}, cx);
  await settle();
  const read = view.reader.read.bind(view.reader);
  let reads = 0;
  view.reader.read = (...args) => {
    reads += 1;
    return read(...args);
  };
  assert.equal(view.reading, true);
  view.refresh(cx);
  assert.equal(view.refreshing, true);
  release();
  await settle();
  await idle(view);
  assert.equal(reads, 1);
  assert.equal(view.refreshing, false);
  assert.equal(view.reading, false);
  view.close();
});

test("a read that outlasts the lock time keeps its result and renews the lock while this copy owns it", async () => {
  const herdr = fakeHerdr({ view: "board", store: { "argus-artifacts.lock": null } });
  const View = await loadView("argus-artifacts");
  const view = new View();
  let release;
  herdr.exec = async (command, args) => {
    herdr.execs.push([command, args]);
    if (command === "ps" && !release) await new Promise((resolve) => (release = resolve));
    return { code: 0, stdout: "", stderr: "" };
  };
  const cx = fakeCx();
  view.init({}, cx);
  await settle();
  assert.equal(herdr.store["argus-artifacts.lock"].owner, view.owner);
  herdr.store["argus-artifacts.lock"] = { owner: view.owner, until: Date.now() - 1000 };
  const before = JSON.stringify(herdr.store["argus-artifacts.board"]);
  release();
  await settle();
  await idle(view);
  assert.equal(herdr.store["argus-artifacts.lock"].until > Date.now(), true);
  assert.notEqual(JSON.stringify(herdr.store["argus-artifacts.board"]), before);
  view.close();
});

test("a read writes nothing when another copy took the lock or this copy gave it back", async () => {
  for (const lock of [() => ({ owner: OTHER, until: Date.now() + 60_000 }), (view) => ({ owner: view.owner, until: 0 })]) {
    const herdr = fakeHerdr({ view: "board", store: { "argus-artifacts.lock": null } });
    const View = await loadView("argus-artifacts");
    const view = new View();
    let release;
    herdr.exec = async (command, args) => {
      herdr.execs.push([command, args]);
      if (command === "ps" && !release) await new Promise((resolve) => (release = resolve));
      return { code: 0, stdout: "", stderr: "" };
    };
    const cx = fakeCx();
    view.init({}, cx);
    await settle();
    view.tick(cx, false);
    await settle();
    const taken = lock(view);
    herdr.store["argus-artifacts.lock"] = taken;
    const before = JSON.stringify(herdr.store["argus-artifacts.board"]);
    release();
    await settle();
    await idle(view);
    assert.deepEqual(herdr.store["argus-artifacts.lock"], taken);
    assert.equal(JSON.stringify(herdr.store["argus-artifacts.board"]), before);
  }
});

test("Send records the checksum of the text on screen while a changed file loads", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  herdr.store["argus-artifacts.board"] = { ...board(), files: { [PLAN]: { exists: true, mtime: 2000, crc: "22 8", size: 8 } } };
  herdr.readTextFile = () => new Promise(() => {});
  view.render(cx);
  await settle();
  view.feedback.text = "Split step 2.";
  view.send(cx);
  await settle();
  assert.equal(herdr.store["argus-artifacts.reviews"][PLAN].crc, "11 5");
  view.close();
});

test("Mark reviewed clears the file's send error, and a file that left the board loses its error", async () => {
  const herdr = fakeHerdr();
  const { view, cx } = await openPane(herdr);
  view.sendErrors.set(PLAN, "Could not send the feedback: t1 is gone");
  view.sendErrors.set("/home/test/repo/gone.md", "Could not send the feedback: t1 is gone");
  view.toggleReviewed(cx, { path: PLAN, crc: "11 5", status: "new" });
  assert.equal(view.sendErrors.has(PLAN), false);
  view.swapDraft(PLAN);
  assert.equal(view.sendErrors.has("/home/test/repo/gone.md"), false);
  view.close();
});

test("text typed while a send runs stays in the box after the send", async () => {
  const herdr = fakeHerdr();
  const calls = slowHc(herdr);
  const { view, cx } = await openPane(herdr);
  // The 15 s time limit does not end, so the send finishes when the call answers.
  cx.sleep = (ms) => (ms > 0 ? new Promise(() => {}) : Promise.resolve());
  view.feedback.text = "Split step 2.";
  view.send(cx);
  await settle();
  view.feedback.text = "Split step 2.\n\nAlso fix step 3.";
  calls[0].resolve({ code: 0, stdout: "", stderr: "" });
  await settle();
  assert.equal(view.feedback.text, "Also fix step 3.");
  view.close();
});

test("text typed while a send runs stays in the file's draft when the pane moved", async () => {
  const herdr = fakeHerdr();
  const calls = slowHc(herdr);
  const { view, cx } = await openPane(herdr);
  // The 15 s time limit does not end, so the send finishes when the call answers.
  cx.sleep = (ms) => (ms > 0 ? new Promise(() => {}) : Promise.resolve());
  view.feedback.text = "Split step 2.";
  view.send(cx);
  await settle();
  view.feedback.text = "Split step 2. Then rename it.";
  view.swapDraft("/home/test/repo/other.md");
  calls[0].resolve({ code: 0, stdout: "", stderr: "" });
  await settle();
  assert.equal(view.drafts.get(PLAN), "Then rename it.");
  view.close();
});

test("a copy reads at once when the lock comes from an earlier build of the mod", async () => {
  const herdr = fakeHerdr({ view: "board", store: { "argus-artifacts.lock": { owner: "old-build/copy", until: Date.now() + 60_000 } } });
  const View = await loadView("argus-artifacts");
  const view = new View();
  view.init({}, fakeCx());
  await settle();
  assert.equal(view.owner.startsWith(`${BUILD}/`), true);
  assert.equal(herdr.store["argus-artifacts.lock"].owner, view.owner);
  assert.equal(herdr.execs.filter(([command]) => command === "ps").length, 1);
  view.close();
});

test("a late failure does not put the text back twice when the box still holds it", async () => {
  const herdr = fakeHerdr();
  const calls = slowHc(herdr);
  const { view, cx } = await openPane(herdr);
  view.feedback.text = "Split step 2.";
  view.send(cx);
  await settle();
  // The person changed the start of the box while the send waited, so the sent text stayed in it.
  view.feedback.text = "Note: Split step 2.";
  calls[0].reject(new Error("t1 is gone"));
  await settle();
  assert.equal(view.feedback.text, "Note: Split step 2.");
  view.close();
});
