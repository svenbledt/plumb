import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { browserCheck, firstLine, githubCheck, githubSignedIn, hostingCheck, mediaCheck, nodeCheck, report, tunnelCheck } from "../scripts/doctor.mjs";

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

test("sign-in is asked of the active github.com account, with a fallback for an older gh", () => {
  const calls = [];
  const answer = (results) => (command, args) => (calls.push(args.join(" ")), results.shift());
  assert.equal(githubSignedIn(answer(["ok"])), true);
  assert.deepEqual(calls, ["auth status --hostname github.com --active"]);
  assert.equal(githubSignedIn(answer([null, "ok"])), true, "an older gh refuses --active");
  assert.equal(calls.at(-1), "auth status --hostname github.com");
  assert.equal(githubSignedIn(answer([null, null])), false);
});

test("a command that does not exist yields null, one that runs yields its first line", () => {
  assert.equal(firstLine("plumb-no-such-command", ["--version"]), null);
  assert.match(firstLine(process.execPath, ["--version"]), /^v\d+\./);
});

test("a missing tunnel program is reported as needed only for sharing", () => {
  assert.equal(tunnelCheck(null).ok, false);
  assert.match(tunnelCheck(null).detail, /only to share/);
  assert.equal(tunnelCheck("cloudflared").ok, true);
});

test("a tunnel program too old to limit a share to named people is said to be", () => {
  const detail = (version) => tunnelCheck("/usr/bin/cloudflared", version, null).detail;
  const said = (number) => detail(`cloudflared version ${number} (built 2026-01-01-0000 UTC)`);
  for (const old of ["2026.8.0", "2026.9.1", "2025.12.3"]) {
    assert.match(said(old), /; too old to limit a share to named people \(needs 2026\.9\.2 or newer\)$/, old);
  }
  for (const enough of ["2026.9.2", "2026.11.1", "2027.1.0"]) assert.doesNotMatch(said(enough), /too old/, enough);
  assert.match(said("2026.9.2"), /2026\.9\.2/);
});

test("a tunnel program whose version cannot be read is still present", () => {
  for (const version of [null, "", "something else"]) {
    const check = tunnelCheck("/usr/bin/cloudflared", version, null);
    assert.equal(check.ok, true);
    assert.equal(check.detail, "/usr/bin/cloudflared, version unknown");
  }
});

test("a configuration file of cloudflared's own is named at the end of the line", () => {
  const detail = (number) => tunnelCheck("/usr/bin/cloudflared", `cloudflared version ${number}`, "/home/ana/.cloudflared/config.yml").detail;
  const warning = "; a cloudflared configuration file exists (/home/ana/.cloudflared/config.yml) and may affect sharing";
  assert.equal(detail("2026.11.1"), `/usr/bin/cloudflared, version 2026.11.1${warning}`);
  assert.equal(detail("2025.1.0"), `/usr/bin/cloudflared, version 2025.1.0; too old to limit a share to named people (needs 2026.9.2 or newer)${warning}`);
  assert.doesNotMatch(tunnelCheck(null, null, "/home/ana/.cloudflared/config.yml").detail, /configuration/, "of no interest without the program");
});

test("a PLUMB_TUNNEL that names a missing file is not reported as present", () => {
  const env = { ...process.env, PLUMB_TUNNEL: join(dirname(script), "no-such-tunnel") };
  const result = spawnSync(process.execPath, [script], { encoding: "utf8", env });
  assert.match(result.stdout, /^missing tunnel: cloudflared not found/m);
});

test("the report has one line per check and the command prints six", () => {
  assert.equal(report([{ name: "a", ok: true, detail: "x" }, { name: "b", ok: false, detail: "y" }]), "ok      a: x\nmissing b: y");
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(result.status, 0);
  const lines = result.stdout.trim().split("\n");
  assert.equal(lines.length, 6);
  assert.match(lines[0], /^ok {6}node: Node \d+/);
  assert.match(lines[3], /^(ok {5}|missing) tunnel: /);
  assert.match(lines[4], /^(ok {5}|missing) hosting: /);
  assert.match(lines[5], /^(ok {5}|missing) media: /);
});

test("ffmpeg and ffprobe are reported as optional and needed only for 3D scrolling worlds", () => {
  const none = mediaCheck({ ffmpeg: null, ffprobe: null }, null);
  assert.equal(none.ok, false);
  assert.match(none.detail, /needed only for 3D scrolling worlds/);

  const partial = mediaCheck({ ffmpeg: "/usr/bin/ffmpeg", ffprobe: null }, "ffmpeg version 7.1");
  assert.equal(partial.ok, false);
  assert.match(partial.detail, /ffprobe/);

  const both = mediaCheck({ ffmpeg: "/usr/bin/ffmpeg", ffprobe: "/usr/bin/ffprobe" }, "ffmpeg version 7.1 Copyright");
  assert.equal(both.ok, true);
  assert.match(both.detail, /\/usr\/bin\/ffmpeg/);
  assert.match(both.detail, /7\.1/);
});

test("Cloudflare's program counts as present only with a Node that can run it", () => {
  const cf = { entry: "/usr/lib/node_modules/cf/bin/cf", version: "1.4.0" };
  assert.deepEqual(hostingCheck(cf, true), { name: "hosting", ok: true, detail: `${cf.entry}, version 1.4.0` });
  assert.match(hostingCheck(null, true).detail, /cf not found; needed only to host a design/);
  const old = hostingCheck(cf, false);
  assert.equal(old.ok, false);
  assert.match(old.detail, /needs Node 22\.19 or newer/);
});
