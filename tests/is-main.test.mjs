import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let folder;
let linked;

before(() => {
  folder = mkdtempSync(join(tmpdir(), "plumb-linked-"));
  linked = join(folder, "plugin");
  symlinkSync(root, linked, "junction");
  mkdirSync(join(folder, "project"));
  writeFileSync(join(folder, "project", "DESIGN.md"), "<!-- plumb design file, format 1 -->\n# Design\n\n## Direction\n\nQuiet.\n\n## Tokens\n\n--ink: #112233\n");
  writeFileSync(join(folder, "project", "site.css"), ":root { --ink: #112233; }\n.a { color: #aa0000; }\n");
});

after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const run = (base, [file, ...args], input = "") => {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: join(folder, "project") };
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(base, file), ...args], { cwd: join(folder, "project"), env, encoding: "utf8", input, timeout: 60_000 });
  return { status, stdout, stderr };
};

for (const [args, input, read = (text) => text] of [
  [["scripts/preview.mjs", "status"]],
  // A program the doctor asks may answer in one run and miss its time limit in the next, so only the names count.
  [["scripts/doctor.mjs"], undefined, (text) => text.split("\n").map((line) => line.replace(/^\S+\s+/, "").split(":")[0])],
  [["scripts/screenshot.mjs"]],
  [["scripts/contrast.mjs", "#000000", "#ffffff"]],
  [["scripts/tokens.mjs", "site.css"]],
  [["hooks/session-start.mjs"], (cwd) => JSON.stringify({ cwd, source: "startup" })],
  [["hooks/token-drift.mjs"], (cwd) => JSON.stringify({ cwd, tool_input: { file_path: join(cwd, "site.css"), content: ".a { color: #aa0000; }" } })],
]) {
  test(`${args[0]} does the same when it is started through a linked folder`, () => {
    const given = input?.(join(folder, "project"));
    const direct = run(root, args, given);
    assert.notEqual(direct.stdout + direct.stderr, "", "it has something to say");
    const through = run(linked, args, given);
    assert.deepEqual({ ...through, stdout: read(through.stdout) }, { ...direct, stdout: read(direct.stdout) });
  });
}
