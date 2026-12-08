import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { browserCheck, firstLine, githubCheck, nodeCheck, report } from "../scripts/doctor.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "doctor.mjs");

test("node is accepted from version 20", () => {
  assert.equal(nodeCheck("20.0.0").ok, true);
  assert.equal(nodeCheck("24.21.0").ok, true);
  assert.equal(nodeCheck("18.19.1").ok, false);
  assert.match(nodeCheck("18.19.1").detail, /older than 20/);
});

test("a missing browser and a missing or signed-out gh are reported with what follows", () => {
  assert.equal(browserCheck("/usr/bin/chromium").ok, true);
  assert.match(browserCheck(null).detail, /cannot take its own screenshots/);
  assert.match(githubCheck(null).detail, /not found/);
  assert.match(githubCheck("gh version 2.60.0", false).detail, /gh auth login/);
  assert.equal(githubCheck("gh version 2.60.0", true).ok, true);
});

test("a command that does not exist yields null, one that runs yields its first line", () => {
  assert.equal(firstLine("plumb-no-such-command", ["--version"]), null);
  assert.match(firstLine(process.execPath, ["--version"]), /^v\d+\./);
});

test("the report has one line per check and the command prints three", () => {
  assert.equal(report([{ name: "a", ok: true, detail: "x" }, { name: "b", ok: false, detail: "y" }]), "ok      a: x\nmissing b: y");
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(result.status, 0);
  const lines = result.stdout.trim().split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^ok {6}node: Node \d+/);
});
