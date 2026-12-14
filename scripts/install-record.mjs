#!/usr/bin/env node
// Prints the install record that install.sh writes into each copied mod's
// .installed-from-argus file, as one line of JSON.
//
//   node scripts/install-record.mjs <package.json> <commit> <true|false> <clone path>
//
// The version is the top-level "version" of package.json, or "" when the file
// cannot be read or has none.

import { readFileSync } from "node:fs";

const [file, commit = "", changes = "false", repo = ""] = process.argv.slice(2);

let version = "";
try {
  const value = JSON.parse(readFileSync(file, "utf8")).version;
  if (typeof value === "string") version = value;
} catch {
  // No readable package.json: the version stays unknown.
}

process.stdout.write(`${JSON.stringify({ version, commit, changes: changes === "true", repo })}\n`);
