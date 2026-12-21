import { test } from "node:test";
import assert from "node:assert/strict";
import { ALWAYS_ON, SWITCHABLE_MODS, agentAccounts, checkArgusFile, jobTemplates, modSwitches, sharedFolderPairs } from "../lib/argus-file.js";

const HOME = "/home/test";

test("checkArgusFile: blank text and an empty object have no problems", () => {
  assert.deepEqual(checkArgusFile("", HOME), []);
  assert.deepEqual(checkArgusFile("  \n", HOME), []);
  assert.deepEqual(checkArgusFile("{}", HOME), []);
});

test("checkArgusFile: text that is not JSON gives one line", () => {
  const lines = checkArgusFile("{", HOME);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^argus\.json is not valid JSON \(/);
});

test("checkArgusFile: JSON that is not an object", () => {
  assert.deepEqual(checkArgusFile("[]", HOME), ["the file is not an object"]);
});

test("checkArgusFile: a bad toolbar display", () => {
  assert.deepEqual(checkArgusFile('{"toolbar":{"display":"big"}}', HOME), ['toolbar.display is not "icons", "labels" or "both"']);
});

test("checkArgusFile: a problem in each section gives one line each", () => {
  const text = JSON.stringify({ toolbar: { display: "big" }, pullRequests: { review: { instructions: 5 } } });
  assert.deepEqual(checkArgusFile(text, HOME), ['toolbar.display is not "icons", "labels" or "both"', "pullRequests.review.instructions is not text"]);
});

test("checkArgusFile: a full valid file has no problems", () => {
  const text = JSON.stringify({
    toolbar: { order: ["argus-tsk"], display: "icons" },
    pullRequests: { review: { instructions: "Example", promptFile: "~/prompt.md", accounts: { "~/.claude-work": { instructions: "Example" } } } },
  });
  assert.deepEqual(checkArgusFile(text, HOME), []);
});

test("checkArgusFile: a refused report folder is one problem", () => {
  assert.equal(checkArgusFile('{"pullRequests":{"review":{"reportFolders":[".git"]}}}', HOME).length, 1);
});

test("agentAccounts: maps account folders to programs.json keys", () => {
  const read = agentAccounts('{"agents":{"accounts":{"~/.claude-work":{"program":" claude-work "},"/opt/claude":{"program":"other"}}}}', HOME);
  assert.equal(read.error, null);
  assert.deepEqual({ ...read.accounts }, {
    "/home/test/.claude-work": { key: "~/.claude-work", program: "claude-work" },
    "/opt/claude": { key: "/opt/claude", program: "other" },
  });
  assert.deepEqual({ ...agentAccounts(null, HOME).accounts }, {});
  assert.deepEqual({ ...agentAccounts('{"toolbar":{}}', HOME).accounts }, {});
});

test("agentAccounts: refuses bad keys and entries", () => {
  const error = (accounts) => agentAccounts(JSON.stringify({ agents: { accounts } }), HOME).error;
  assert.equal(agentAccounts('{"agents":{"accounts":[]}}', HOME).error, "agents.accounts is not an object");
  assert.match(String(error({ "": { program: "x" } })), /empty key/);
  assert.match(String(error({ "relative/dir": { program: "x" } })), /absolute or ~\/ folder/);
  assert.match(String(error({ "~/.claude-work": { program: "x" }, "/home/test/.claude-work": { program: "y" } })), /same account folder/);
  assert.match(String(error({ "~/.claude-work": "claude-work" })), /is not an object/);
  assert.match(String(error({ "~/.claude-work": { program: "" } })), /program is empty/);
  assert.match(String(error({ "~/.claude-work": { program: 3 } })), /program is not text/);
  assert.equal(checkArgusFile('{"agents":{"accounts":{"rel":{"program":"x"}}}}', HOME).length, 1);
});

const planBuildReview = {
  name: "Plan, build, review",
  steps: [
    { id: "plan", instruction: "Write a plan.", agent: "claude", wait: true },
    { id: "api", instruction: "Build the API part.", agent: "claude", after: ["plan"], worktree: true },
    { id: "ui", instruction: "Build the UI part.", agent: "claude", account: "~/.claude-work", after: ["plan"], worktree: true },
    { id: "review", instruction: "Review both branches.", agent: "claude", after: ["api", "ui"] },
  ],
};
const jobsText = (templates) => JSON.stringify({ jobs: { templates } });
const jobsError = (templates) => jobTemplates(jobsText(templates), HOME).error;
const step = (id, extra = {}) => ({ id, instruction: "Example step.", agent: "claude", ...extra });

test("jobTemplates reads a template with parallel steps", () => {
  const read = jobTemplates(jobsText([planBuildReview]), HOME);
  assert.equal(read.error, null);
  assert.equal(read.templates.length, 1);
  assert.equal(read.templates[0].name, "Plan, build, review");
  assert.deepEqual(read.templates[0].steps, [
    { id: "plan", instruction: "Write a plan.", agent: "claude", account: null, after: [], wait: true, worktree: false },
    { id: "api", instruction: "Build the API part.", agent: "claude", account: null, after: ["plan"], wait: false, worktree: true },
    { id: "ui", instruction: "Build the UI part.", agent: "claude", account: "~/.claude-work", after: ["plan"], wait: false, worktree: true },
    { id: "review", instruction: "Review both branches.", agent: "claude", account: null, after: ["api", "ui"], wait: false, worktree: false },
  ]);
});

test("jobTemplates gives none and no error for a missing key or blank text", () => {
  for (const text of [null, "", "  ", "{}", '{"jobs":{}}']) assert.deepEqual(jobTemplates(text), { templates: [], error: null });
});

test("jobTemplates refuses bad templates", () => {
  assert.equal(jobTemplates('{"jobs":{"templates":{}}}').error, "jobs.templates is not a list");
  assert.equal(jobsError([{ steps: [step("a")] }]), "jobs.templates[0].name is empty");
  assert.equal(jobsError([{ name: "Example", steps: [step("a")] }, { name: " Example ", steps: [step("a")] }]), "jobs.templates has two templates named Example");
  assert.equal(jobsError([{ name: "Example", steps: [step("a"), step("Bad id")] }]), "jobs.templates[0].steps[1].id is not a short name (a-z, 0-9 and -)");
  assert.equal(jobsError([{ name: "Example", steps: [step("plan"), step("plan")] }]), "jobs.templates[0] has two steps named plan");
  assert.equal(jobsError([{ name: "Example", steps: [step("plan"), step("api", { after: ["plan"] }), step("review", { after: ["build"] })] }]), "jobs.templates[0].steps[2].after names missing step build");
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { after: ["b"] }), step("b", { after: ["a"] })] }]), "jobs.templates[0] has a cycle: a, b");
  assert.equal(jobsError([{ name: "Example", steps: [step("a"), step("b", { after: ["b"] })] }]), "jobs.templates[0] has a cycle: b");
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { instruction: " " })] }]), "jobs.templates[0].steps[0].instruction is empty");
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { agent: "" })] }]), "jobs.templates[0].steps[0].agent is empty");
  assert.equal(jobsError([{ name: "Example", steps: [] }]), "jobs.templates[0] has no steps");
  assert.equal(jobsError(["Example"]), "jobs.templates[0] is not an object");
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { after: "b" })] }]), "jobs.templates[0].steps[0].after is not a list");
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { wait: "yes" })] }]), "jobs.templates[0].steps[0].wait is not true or false");
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { account: 5 })] }]), "jobs.templates[0].steps[0].account is not text");
  assert.deepEqual(jobTemplates(jobsText([{ name: "Example", steps: [] }]), HOME).templates, []);
});

test("sharedFolderPairs finds parallel steps in the job folder", () => {
  const plain = { name: "Example", steps: planBuildReview.steps.map((entry) => ({ ...entry, worktree: false })) };
  const [inFolder] = jobTemplates(jobsText([plain]), HOME).templates;
  assert.deepEqual(sharedFolderPairs(inFolder), [["api", "ui"]]);
  const oneTree = { name: "Example", steps: plain.steps.map((entry) => (entry.id === "ui" ? { ...entry, worktree: true } : entry)) };
  assert.deepEqual(sharedFolderPairs(jobTemplates(jobsText([oneTree]), HOME).templates[0]), []);
  const [trees] = jobTemplates(jobsText([planBuildReview]), HOME).templates;
  assert.deepEqual(sharedFolderPairs(trees), []);
});

test("checkArgusFile reports a bad jobs.templates", () => {
  assert.deepEqual(checkArgusFile('{"jobs":{"templates":{}}}', HOME), ["jobs.templates is not a list"]);
  assert.deepEqual(checkArgusFile(jobsText([planBuildReview]), HOME), []);
});

test("jobTemplates refuses unknown keys, so a typo cannot turn a gate off", () => {
  assert.equal(jobsError([{ name: "Example", steps: [step("a", { waits: true })] }]), "jobs.templates[0].steps[0] has an unknown key waits");
  assert.equal(jobsError([{ name: "Example", step: [], steps: [step("a")] }]), "jobs.templates[0] has an unknown key step");
  assert.equal(jobTemplates('{"jobs":[]}').error, "jobs is not an object");
  assert.equal(jobTemplates('{"jobs":"x"}').error, "jobs is not an object");
});

test("jobTemplates accepts account only on a Claude Code step, as an absolute or ~/ folder", () => {
  const at = "jobs.templates[0].steps[0]";
  const one = (extra) => jobsError([{ name: "Example", steps: [step("a", extra)] }]);
  assert.equal(one({ agent: "codex", account: "~/.claude-work" }), `${at}.account needs agent claude`);
  assert.equal(one({ account: "claude-work" }), `${at}.account must be an absolute or ~/ folder`);
  assert.equal(one({ account: "~/.claude-work/" }), null);
  assert.equal(one({ account: "/home/test/.claude-work" }), null);
  assert.equal(one({ agent: "codex", account: "  " }), null);
  assert.equal(checkArgusFile(jobsText([{ name: "Example", steps: [step("a", { account: "rel" })] }]), HOME).length, 1);
});

test("jobTemplates refuses an unknown key under jobs", () => {
  assert.equal(jobTemplates('{"jobs":{"tempaltes":[]}}').error, "jobs has an unknown key tempaltes");
  assert.equal(jobTemplates('{"jobs":{"templates":[]}}').error, null);
});

test("checkArgusFile reports a parent setting of the wrong type", () => {
  assert.deepEqual(checkArgusFile('{"pullRequests":5,"agents":5}', HOME), ["pullRequests is not an object", "agents is not an object"]);
  assert.deepEqual(checkArgusFile('{"pullRequests":{"review":"x"}}', HOME), ["pullRequests.review is not an object"]);
  assert.deepEqual(checkArgusFile('{"pullRequests":null,"agents":null}', HOME), []);
});

test("modSwitches: a missing file, key or list turns no mod off", () => {
  assert.deepEqual(modSwitches(null), { disabled: [], error: null, readable: true });
  assert.deepEqual(modSwitches(""), { disabled: [], error: null, readable: true });
  assert.deepEqual(modSwitches("[]"), { disabled: [], error: null, readable: false });
  assert.deepEqual(modSwitches('{"toolbar":{}}'), { disabled: [], error: null, readable: true });
  assert.deepEqual(modSwitches('{"mods":{}}'), { disabled: [], error: null, readable: true });
  assert.deepEqual(modSwitches('{"mods":null}'), { disabled: [], error: null, readable: true });
  assert.deepEqual(modSwitches('{"mods":{"disabled":[]}}'), { disabled: [], error: null, readable: true });
});

test("modSwitches reads the turned-off mods in file order, once each", () => {
  const read = modSwitches('{"mods":{"disabled":["argus-tsk","argus-stay-awake","argus-tsk"]}}');
  assert.deepEqual(read, { disabled: ["argus-tsk", "argus-stay-awake"], error: null, readable: true });
});

test("modSwitches: every switchable mod is an Argus mod and none is always on", () => {
  for (const name of SWITCHABLE_MODS) assert.match(name, /^argus-/);
  for (const name of ALWAYS_ON) assert.equal(SWITCHABLE_MODS.includes(name), false);
  assert.deepEqual(ALWAYS_ON, ["argus-settings", "argus-toolbar"]);
});

test("modSwitches keeps the toolbar and the settings on, with an error", () => {
  const read = modSwitches('{"mods":{"disabled":["argus-toolbar","argus-tsk"]}}');
  assert.deepEqual(read.disabled, ["argus-tsk"]);
  assert.equal(read.error, "mods.disabled[0] cannot be argus-toolbar: the toolbar and the settings always stay on.");
  assert.match(String(modSwitches('{"mods":{"disabled":["argus-settings"]}}').error), /cannot be argus-settings/);
});

test("modSwitches ignores a name that is not an Argus mod, with an error", () => {
  const read = modSwitches('{"mods":{"disabled":["argus-example","argus-tsk"]}}');
  assert.deepEqual(read.disabled, ["argus-tsk"]);
  assert.equal(read.error, 'mods.disabled[0] is "argus-example", which is not an Argus mod. mods.disabled takes Argus mod names only.');
});

test("checkArgusFile refuses a name that is not an Argus mod, so Save refuses it", () => {
  assert.deepEqual(checkArgusFile('{"mods":{"disabled":["argus-tsk","other-mod"]}}', HOME), [
    'mods.disabled[1] is "other-mod", which is not an Argus mod. mods.disabled takes Argus mod names only.',
  ]);
});

test("modSwitches refuses values of the wrong type", () => {
  assert.deepEqual(modSwitches('{"mods":[]}'), { disabled: [], error: "mods is not an object", readable: false });
  assert.deepEqual(modSwitches('{"mods":{"disabled":"argus-tsk"}}'), { disabled: [], error: "mods.disabled is not a list", readable: false });
  assert.deepEqual(modSwitches('{"mods":{"disabled":[5,"argus-tsk"]}}'), { disabled: ["argus-tsk"], error: "mods.disabled[0] is not text", readable: true });
  assert.deepEqual(modSwitches('{"mods":{"off":[]}}'), { disabled: [], error: "mods has an unknown key off", readable: false });
  assert.match(String(modSwitches("{").error), /^argus\.json is not valid JSON/);
  assert.equal(modSwitches("{").readable, false);
});

test("checkArgusFile reports a bad mods.disabled", () => {
  assert.deepEqual(checkArgusFile('{"mods":{"disabled":["argus-toolbar"]}}', HOME), [
    "mods.disabled[0] cannot be argus-toolbar: the toolbar and the settings always stay on.",
  ]);
  assert.deepEqual(checkArgusFile('{"mods":{"disabled":["argus-tsk"]}}', HOME), []);
});

test("modSwitches: an old mod name turns off the mod under its new name", () => {
  const text = JSON.stringify({ mods: { disabled: ["argus-markdown", "argus-tsk"] } });
  assert.deepEqual(modSwitches(text), { disabled: ["argus-preview", "argus-tsk"], error: null, readable: true });
  const both = JSON.stringify({ mods: { disabled: ["argus-markdown", "argus-preview"] } });
  assert.deepEqual(modSwitches(both).disabled, ["argus-preview"]);
});
