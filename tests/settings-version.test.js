import { test } from "node:test";
import assert from "node:assert/strict";
import { checkResult, compareVersions, latestTag, parseRecord, tagCommand, updateCommand, versionLabel, versionRows } from "../mods/argus-settings/version.js";

const home = "/home/u";
const record = (fields = {}) => ({ version: "1.2.0", commit: "abc1234", changes: false, repo: "/home/u/argus", ...fields });

test("parseRecord: a record from install.sh", () => {
  const text = '{"version":"1.2.0","commit":"abc1234","changes":true,"repo":"/home/u/argus"}\n';
  assert.deepEqual(parseRecord(text), record({ changes: true }));
});

test("parseRecord: no record in a missing, empty or broken file", () => {
  assert.equal(parseRecord(null), null);
  assert.equal(parseRecord(""), null);
  assert.equal(parseRecord("\n"), null);
  assert.equal(parseRecord("not json"), null);
  assert.equal(parseRecord("[1]"), null);
});

test("parseRecord: empty or wrong fields read as unknown", () => {
  assert.deepEqual(parseRecord('{"version":"","commit":"","changes":false,"repo":""}'), { version: null, commit: null, changes: false, repo: null });
  assert.equal(parseRecord('{"version":"1.2"}').version, null);
  assert.equal(parseRecord('{"version":"1.2.0","changes":"yes"}').changes, false);
});

test("compareVersions compares each part as a number", () => {
  assert.ok(compareVersions("1.9.0", "1.10.0") < 0);
  assert.ok(compareVersions("2.0.0", "1.99.99") > 0);
  assert.equal(compareVersions("1.2.3", "1.2.3"), 0);
});

test("tagCommand lists the tags of the clone's origin with git prompts off", () => {
  assert.deepEqual(tagCommand("/home/u/argus"), {
    command: "env",
    args: ["GIT_TERMINAL_PROMPT=0", "git", "-C", "/home/u/argus", "ls-remote", "--tags", "--refs", "origin"],
  });
});

test("checkResult: the latest tag, the first error line, or the exit code", () => {
  assert.deepEqual(checkResult({ code: 0, stdout: "a\trefs/tags/1.2.0\n", stderr: "" }), { latest: "1.2.0" });
  assert.deepEqual(checkResult({ code: 128, stdout: "", stderr: "fatal: no origin\nmore\n" }), { error: "fatal: no origin" });
  assert.deepEqual(checkResult({ code: 2, stdout: "", stderr: "" }), { error: "git exited with 2" });
  assert.deepEqual(checkResult({ code: null, stdout: "", stderr: "" }), { error: "git stopped without an exit code" });
});

test("updateCommand quotes a path that the shell would split, and keeps ~ outside the quotes", () => {
  assert.equal(updateCommand("/home/u/argus", home), "sh ~/argus/scripts/update.sh");
  assert.equal(updateCommand("/home/u/my argus", home), "sh ~/'my argus/scripts/update.sh'");
  assert.equal(updateCommand("/opt/it's argus", home), "sh '/opt/it'\\''s argus/scripts/update.sh'");
});

test("latestTag: the highest X.Y.Z tag, other tags left out", () => {
  const stdout = ["aaa\trefs/tags/1.9.0", "bbb\trefs/tags/1.10.0", "ccc\trefs/tags/v2.0.0", "ddd\trefs/tags/nightly", ""].join("\n");
  assert.equal(latestTag(stdout), "1.10.0");
  assert.equal(latestTag(""), null);
});

test("versionLabel: version and commit, with local changes noted", () => {
  assert.equal(versionLabel(record()), "1.2.0 (abc1234)");
  assert.equal(versionLabel(record({ commit: null })), "1.2.0");
  assert.equal(versionLabel(record({ changes: true })), "1.2.0 (abc1234), with local changes");
  assert.equal(versionLabel(null), "no record");
  assert.equal(versionLabel(record({ version: null })), "unknown version (abc1234)");
});

test("versionRows: up to date", () => {
  const rows = versionRows({ own: record(), mods: new Map([["argus-tsk", record()]]), check: { latest: "1.2.0" } }, home);
  assert.deepEqual(rows, [
    { title: "Argus", about: "1.2.0 (abc1234)" },
    { title: "Updates", about: "Up to date: 1.2.0 is the latest release." },
  ]);
});

test("versionRows: a newer release names the update command with ~", () => {
  const rows = versionRows({ own: record(), mods: new Map(), check: { latest: "1.3.0" } }, home);
  assert.equal(rows.at(-1).about, "Argus 1.3.0 is available. To update, run sh ~/argus/scripts/update.sh.");
});

test("versionRows: a version newer than the latest release is not an update", () => {
  const rows = versionRows({ own: record({ version: "1.3.0" }), mods: new Map(), check: { latest: "1.2.0" } }, home);
  assert.equal(rows.at(-1).about, "This version is newer than the latest release, 1.2.0.");
});

test("versionRows: the check running, failed, or with no tags", () => {
  const about = (check) => versionRows({ own: record(), mods: new Map(), check }, home).at(-1).about;
  assert.equal(about(null), "Checking for a newer release…");
  assert.equal(about({ error: "Could not resolve host: github.com" }), "Could not check for a newer release (Could not resolve host: github.com).");
  assert.equal(about({ latest: null }), "The clone's origin has no release tags.");
});

test("versionRows: mods on another version, A to Z, with no record counted as different", () => {
  const mods = new Map([
    ["argus-tsk", record({ version: "1.1.0", commit: "def5678" })],
    ["argus-jobs", null],
    ["argus-agents", record()],
  ]);
  const rows = versionRows({ own: record(), mods, check: { latest: "1.2.0" } }, home);
  assert.deepEqual(rows[1], {
    title: "Mods on another version",
    about: "argus-jobs: no record, argus-tsk: 1.1.0 (def5678). To install every mod from one version, run sh ~/argus/scripts/update.sh.",
  });
});

test("versionRows: the same commit with and without local changes differs", () => {
  const rows = versionRows({ own: record(), mods: new Map([["argus-tsk", record({ changes: true })]]), check: { latest: "1.2.0" } }, home);
  assert.equal(rows[1].title, "Mods on another version");
});

test("versionRows: a mod from the same version but with a commit when this one has none differs", () => {
  const rows = versionRows({ own: record({ commit: null }), mods: new Map([["argus-tsk", record()]]), check: { latest: "1.2.0" } }, home);
  assert.deepEqual(rows[1], { title: "Mods on another version", about: "argus-tsk: 1.2.0 (abc1234). To install every mod from one version, run sh ~/argus/scripts/update.sh." });
});

test("versionRows: a record without a version still shows its commit and cannot be compared", () => {
  const rows = versionRows({ own: record({ version: null }), mods: new Map(), check: null }, home);
  assert.deepEqual(rows, [
    { title: "Argus", about: "unknown version (abc1234)" },
    { title: "Updates", about: "No version is recorded, so the check cannot compare. To record it, run sh ~/argus/scripts/update.sh." },
  ]);
});

test("versionRows: the update command for a clone path with a space", () => {
  const rows = versionRows({ own: record({ repo: "/home/u/my argus" }), mods: new Map(), check: { latest: "1.3.0" } }, home);
  assert.equal(rows.at(-1).about, "Argus 1.3.0 is available. To update, run sh ~/'my argus/scripts/update.sh'.");
});

test("versionRows: no record of this mod", () => {
  const rows = versionRows({ own: null, mods: new Map(), check: null }, home);
  assert.equal(rows.length, 1);
  assert.match(rows[0].about, /^Not recorded\. .*run sh scripts\/update\.sh in your Argus clone\.$/);
});

test("versionRows: no recorded clone, so no check", () => {
  const rows = versionRows({ own: record({ repo: null }), mods: new Map(), check: null }, home);
  assert.equal(rows.at(-1).about, "No clone is recorded, so the check cannot run. Run sh scripts/update.sh in your Argus clone.");
});
