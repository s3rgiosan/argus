import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { herdrRefusal, herdrWarning, MIN_HERDR } from "../scripts/herdr-version.mjs";

test("herdrRefusal: an older Herdr is refused, the same or a newer one passes", () => {
  assert.match(String(herdrRefusal("0.1.18", "herdr-app 0.1.17")), /^Argus needs Herdr 0\.1\.18 or later; this is 0\.1\.17\./);
  assert.equal(herdrRefusal("0.1.18", "herdr-app 0.1.18"), null);
  assert.equal(herdrRefusal("0.1.18", "herdr-app 0.2.0"), null);
  assert.equal(herdrRefusal("0.1.18", "herdr-app 0.1.18-rc1"), null);
});

test("herdrRefusal: a version it cannot read is no refusal", () => {
  assert.equal(herdrRefusal("0.1.18", ""), null);
  assert.equal(herdrRefusal("0.1.18", "herdr-app unknown"), null);
});

test("herdrWarning: a version it cannot read gives one warning line, a readable one gives none", () => {
  assert.match(String(herdrWarning("0.1.18", "herdr-app unknown")), /^cannot read the Herdr version from "herdr-app unknown"; Argus needs Herdr 0\.1\.18 or later$/);
  assert.match(String(herdrWarning("0.1.18", "")), /^cannot read the Herdr version/);
  assert.equal(herdrWarning("0.1.18", "herdr-app 0.1.17"), null);
  assert.equal(herdrWarning("0.1.18", "herdr-app 0.2.0"), null);
});

test("the CLI warns on stderr and exits 0 when the version cannot be read", () => {
  const dir = mkdtempSync(join(tmpdir(), "argus-version-"));
  writeFileSync(join(dir, "herdr-app"), "#!/bin/sh\necho 'herdr-app unknown'\n");
  chmodSync(join(dir, "herdr-app"), 0o755);
  const script = fileURLToPath(new URL("../scripts/herdr-version.mjs", import.meta.url));
  const r = spawnSync(process.execPath, [script], { env: { PATH: `${dir}:/usr/bin:/bin` }, encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stderr.trim().split("\n").length, 1);
  assert.match(r.stderr, /^herdr-version: cannot read the Herdr version/);
});

test("MIN_HERDR comes from package.json, and the README requirement line matches it", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(MIN_HERDR, pkg.herdr);
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.ok(readme.includes(`- Herdr desktop app ${pkg.herdr} or later`));
});
