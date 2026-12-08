import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScreen } from "../mods/argus-agents/screen.js";

const RULE = "─".repeat(40);
const screen = (lines) => lines.join("\n");
// The parsed screen without its block fingerprint, which the fingerprint tests check.
const withoutBlock = ({ block, ...rest }) => rest;

const permissionScreen = screen([
  "⏺ Write(notes.txt)",
  RULE,
  " Do you want to create notes.txt?",
  " ❯ 1. Yes",
  "   2. Yes, and don't ask again",
  "   3. No",
  "",
  " Esc to cancel · Tab to amend",
]);

test("permission prompt gives question, options and tool", () => {
  assert.deepEqual(withoutBlock(parseScreen(permissionScreen, "waiting", true)), {
    question: "Do you want to create notes.txt?",
    options: ["Yes", "Yes, and don't ask again", "No"],
    numbered: true,
    tool: "Write(notes.txt)",
  });
});

const optionScreen = (count) =>
  screen([
    "⏺ Bash(ls)",
    RULE,
    " Do you want to proceed?",
    ...Array.from({ length: count }, (_, i) => `${i === 0 ? " ❯" : "  "} ${i + 1}. Option ${i + 1}`),
    "",
    " Esc to cancel · Tab to amend",
  ]);

test("a permission prompt keeps every option up to 9, so each one can be answered", () => {
  const five = parseScreen(optionScreen(5), "waiting", true);
  assert.deepEqual(five.options, ["Option 1", "Option 2", "Option 3", "Option 4", "Option 5"]);
  assert.equal(five.numbered, true);
  assert.equal(parseScreen(optionScreen(9), "waiting", true).options.length, 9);
});

test("a permission prompt with more than 9 options shows 4 and is not answered from the card", () => {
  const ten = parseScreen(optionScreen(10), "waiting", true);
  assert.deepEqual(ten.options, ["Option 1", "Option 2", "Option 3", "Option 4"]);
  assert.equal(ten.numbered, undefined);
  assert.equal(ten.block, undefined);
});

test("a wrapped numbered option joins its indented lines", () => {
  const text = screen([
    "⏺ Write(notes.txt)",
    RULE,
    " Do you want to create notes.txt?",
    " ❯ 1. Yes",
    "   2. Yes, allow all edits during this",
    "      session (shift+tab)",
    "   3. No",
    "",
    " Esc to cancel · Tab to amend",
  ]);
  assert.deepEqual(parseScreen(text, "waiting", true).options, ["Yes", "Yes, allow all edits during this session (shift+tab)", "No"]);
});

test("options that do not count up from 1 give no options", () => {
  const text = screen([
    RULE,
    " Do you want to create notes.txt?",
    "   2. Yes, allow all edits",
    "   3. No",
    "",
    " Esc to cancel · Tab to amend",
  ]);
  const parsed = parseScreen(text, "waiting", true);
  assert.equal(parsed.question, "Do you want to create notes.txt?");
  assert.equal(parsed.options, undefined);
});

test("permission prompt with a file preview gives only the question", () => {
  const DASHES = "╌".repeat(40);
  const text = screen([
    "⏺ Write(notes.txt)",
    RULE,
    " Create file",
    " notes.txt",
    DASHES,
    "  1 hi",
    DASHES,
    " Do you want to create notes.txt?",
    " ❯ 1. Yes",
    "   2. No",
    "",
    " Esc to cancel · Tab to amend",
  ]);
  assert.deepEqual(withoutBlock(parseScreen(text, "waiting", true)), {
    question: "Do you want to create notes.txt?",
    options: ["Yes", "No"],
    numbered: true,
    tool: "Write(notes.txt)",
  });
});

test("trust prompt gives unnumbered options", () => {
  const text = screen([
    RULE,
    " Quick safety check: Is this a project you created or one you trust? (Like your own code)",
    "",
    " ❯ No, exit",
    "   Yes, I trust this folder",
    "",
    " Enter to confirm · Esc to cancel",
  ]);
  assert.deepEqual(parseScreen(text, "waiting", true), {
    question: "Is this a project you created or one you trust?",
    options: ["No, exit", "Yes, I trust this folder"],
  });
});

test("unknown blocked screen gives no question", () => {
  const text = screen(["Something happened", "Nothing to answer here"]);
  assert.deepEqual(parseScreen(text, "waiting", true), {});
});

test("waiting without a rule above the footer gives nothing", () => {
  const text = screen(["⏺ Should I continue?", "", "Something else", "Esc to cancel"]);
  assert.deepEqual(parseScreen(text, "waiting", true), {});
});

test("a ⏺ line inside the prompt block is not the question", () => {
  const text = screen([RULE, "⏺ Should I continue?", "❯ 1. Yes", "  2. No", "Esc to cancel"]);
  assert.deepEqual(parseScreen(text, "waiting", true), {});
  const indented = screen([RULE, "  ⏺ Should I continue?", "❯ 1. Yes", "  2. No", "Esc to cancel"]);
  assert.deepEqual(parseScreen(indented, "waiting", true), {});
});

test("options are capped at 4 and cut at 60", () => {
  const long = "x".repeat(70);
  const text = screen([
    RULE,
    "Pick one?",
    "❯ 1. First",
    "  2. Second",
    "  3. Third",
    "  4. Fourth",
    `  5. ${long}`,
    "Esc to cancel",
  ]);
  const parsed = parseScreen(text, "waiting", true);
  assert.equal(parsed.options.length, 4);
  assert.deepEqual(parsed.options, ["First", "Second", "Third", "Fourth"]);
  const cut = parseScreen(text.replace("4. Fourth", "4. " + long), "waiting", true);
  assert.equal(cut.options[3].length, 60);
  assert.ok(cut.options[3].endsWith("…"));
});

test("working gives the running command", () => {
  const text = screen(["⏺ Bash(npm test -- checkout)", "  Running npm test -- checkout… · 3s"]);
  assert.deepEqual(parseScreen(text, "working", true), { action: "npm test -- checkout…" });
});

test("working falls back to the last tool line", () => {
  const text = screen(["⏺ Read(a.txt)", "⏺ Bash(npm run build)", "  esc to interrupt"]);
  assert.deepEqual(parseScreen(text, "working", true), { action: "Bash(npm run build)" });
});

test("finished prefers a wrapped recap", () => {
  const text = screen([
    "⏺ Updated the example file.",
    "✻ Baked for 12s · done 4:18 PM",
    "※ recap: Example summary that",
    "  wraps to a second line.",
    "",
  ]);
  const parsed = parseScreen(text, "finished", true);
  assert.equal(parsed.recap, "Example summary that wraps to a second line.");
});

test("finished falls back to the last reply and skips compaction noise", () => {
  const text = screen([
    "⏺ Updated the example file.",
    "✻ Baked for 12s · done 4:18 PM",
    "⏺ Compacted while idle",
  ]);
  assert.deepEqual(parseScreen(text, "finished", true), { reply: ["Updated the example file."] });
});

test("failed gives the last 3 content lines above the input box", () => {
  const text = screen([
    "line one",
    "line two",
    "",
    "line three",
    "line four",
    RULE,
    "❯ ",
    RULE,
    "  footer text",
  ]);
  assert.deepEqual(parseScreen(text, "failed", true), { tail: ["line two", "line three", "line four"] });
});

test("other programs give nothing", () => {
  assert.deepEqual(parseScreen(permissionScreen, "waiting", false), {});
});

test("finished ignores a recap from an earlier turn", () => {
  const text = screen([
    "⏺ First reply.",
    "✻ Baked for 12s · done 4:18 PM",
    "※ recap: Old recap of turn one.",
    "",
    "> next example prompt",
    "⏺ Second reply.",
    "✻ Baked for 8s · done 4:30 PM",
  ]);
  assert.deepEqual(parseScreen(text, "finished", true), { reply: ["Second reply."] });
});

test("finished gives nothing when a reply follows the last finish line", () => {
  const text = screen([
    "⏺ First reply.",
    "✻ Baked for 12s · done 4:18 PM",
    "※ recap: Old recap of turn one.",
    "> next example prompt",
    "⏺ Second reply without a finish line.",
  ]);
  assert.deepEqual(parseScreen(text, "finished", true), {});
});

test("a wrapped tool line is not a reply", () => {
  const text = screen([
    "⏺ Updated the example file.",
    "⏺ Bash(npm run example -- --with-a-very-long-flag-that",
    "      wraps-to-the-next-line)",
    "  ⎿  done",
    "✻ Baked for 12s · done 4:18 PM",
  ]);
  assert.deepEqual(parseScreen(text, "finished", true), { reply: ["Updated the example file."] });
});

test("the last prompt line gives the prompt", () => {
  const text = screen([
    "❯ first example prompt",
    "⏺ First reply.",
    "✻ Baked for 12s · done 4:18 PM",
    "❯ second example prompt that wraps",
    "  onto a second line",
    "",
    "⏺ Second reply.",
    "✻ Baked for 8s · done 4:30 PM",
    RULE,
    "❯ a draft in the input box",
    RULE,
  ]);
  assert.deepEqual(parseScreen(text, "finished", true), {
    reply: ["Second reply."],
    prompt: "second example prompt that wraps onto a second line",
  });
  assert.equal(parseScreen(text, "working", true).prompt, "second example prompt that wraps onto a second line");
  assert.equal(parseScreen(text, "failed", true).prompt, "second example prompt that wraps onto a second line");
});

test("a prompt sent by another terminal loses its hc wrapper", () => {
  const text = screen(['❯ <hc from="t1">example task from a parent</hc>', "⏺ Bash(npm test)"]);
  assert.equal(parseScreen(text, "working", true).prompt, "example task from a parent");
});

test("a waiting prompt comes from above the prompt block", () => {
  const text = screen([
    "❯ example prompt",
    "⏺ Write(notes.txt)",
    RULE,
    "Do you want to create notes.txt?",
    "❯ 1. Yes",
    "  2. No",
    "Esc to cancel",
  ]);
  const parsed = parseScreen(text, "waiting", true);
  assert.equal(parsed.prompt, "example prompt");
  assert.deepEqual(parsed.options, ["Yes", "No"]);
});

test("a screen with no prompt line gives no prompt", () => {
  assert.equal(parseScreen(screen(["⏺ Bash(npm test)"]), "working", true).prompt, undefined);
});

const bashPrompt = (command) =>
  screen([
    "❯ example prompt",
    RULE,
    " Bash command",
    " Example description",
    "╌".repeat(40),
    ` ${command}`,
    "╌".repeat(40),
    " Do you want to proceed?",
    " ❯ 1. Yes",
    "   2. No",
    " Esc to cancel · Tab to amend",
  ]);

test("two permission prompts with other previews get other block fingerprints", () => {
  const a = parseScreen(bashPrompt("touch a.txt"), "waiting", true);
  const b = parseScreen(bashPrompt("touch b.txt"), "waiting", true);
  assert.equal(typeof a.block, "string");
  assert.equal(a.question, b.question);
  assert.deepEqual(a.options, b.options);
  assert.notEqual(a.block, b.block);
  assert.equal(parseScreen(bashPrompt("touch a.txt"), "waiting", true).block, a.block);
});

test("numbered options without the permission footer are not answerable", () => {
  const text = screen([
    "❯ example prompt",
    RULE,
    " Pick a color?",
    " ❯ 1. Red",
    "   2. Blue",
    " Enter to select · Esc to cancel",
  ]);
  const parsed = parseScreen(text, "waiting", true);
  assert.deepEqual(parsed.options, ["Red", "Blue"]);
  assert.equal(parsed.numbered, undefined);
  assert.equal(parsed.block, undefined);
});

test("a numbered option line at column 0 is never the prompt", () => {
  const text = screen([
    "❯ example prompt",
    RULE,
    "Which color do you pick?",
    "❯ 1. Red",
    "  2. Blue",
    RULE,
    "  3. Chat about this",
    "Enter to select · Esc to cancel",
  ]);
  assert.equal(parseScreen(text, "waiting", true).prompt, "example prompt");
  assert.equal(parseScreen(text, "working", true).prompt, "example prompt");
});

test("a draft of several lines in the input box is not the prompt", () => {
  const text = screen(["❯ example prompt", "⏺ Example reply.", "✻ Baked for 8s · done 4:30 PM", RULE, "❯ draft line one", "  draft line two", RULE]);
  assert.equal(parseScreen(text, "finished", true).prompt, "example prompt");
});
