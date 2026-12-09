// One manifest per coding agent describes the same plugin, so they must agree on its name and version.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const json = (path) => JSON.parse(read(path));

const MANIFESTS = [
  ".claude-plugin/plugin.json",
  ".codex-plugin/plugin.json",
  ".antigravity-plugin/plugin.json",
];

// Every file under a folder, as paths relative to the repository root.
function filesUnder(folder) {
  return readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name));
}

test("every manifest names the plugin plumb", () => {
  for (const path of MANIFESTS) assert.equal(json(path).name, "plumb", path);
});

test("every manifest carries the same version", () => {
  const version = json(MANIFESTS[0]).version;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  for (const path of MANIFESTS) assert.equal(json(path).version, version, path);
});

test("the changelog has an entry for the current version", () => {
  assert.ok(read("CHANGELOG.md").includes(`## ${json(MANIFESTS[0]).version} `));
});

test("the marketplace files parse and list plumb", () => {
  for (const path of [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
    assert.equal(json(path).plugins[0].name, "plumb", path);
  }
});

test("the Claude Code manifest points at a hooks file that exists", () => {
  const hooks = json(".claude-plugin/plugin.json").hooks;
  assert.ok(existsSync(join(root, hooks)), hooks);
  assert.ok(Object.keys(json(hooks).hooks).length > 0);
});

// Codex reads hooks/hooks.json by default, and Antigravity a hooks.json at the root.
test("no hooks file sits where another agent would read it as its own", () => {
  assert.equal(existsSync(join(root, "hooks/hooks.json")), false);
  assert.equal(existsSync(join(root, "hooks.json")), false);
});

// An agent file names its tools, and Antigravity refuses to start one whose tools it does not know.
test("the reviewer is where only Claude Code loads it as an agent", () => {
  assert.equal(existsSync(join(root, "agents")), false);
  for (const path of json(".claude-plugin/plugin.json").agents) assert.ok(existsSync(join(root, path)), path);
});

// Only Claude Code fills that variable in, so a skill that uses it breaks everywhere else.
test("no skill or agent text depends on a Claude Code variable", () => {
  for (const file of [...filesUnder("skills"), ...filesUnder("claude-code")]) {
    assert.equal(readFileSync(file, "utf8").includes("CLAUDE_PLUGIN_ROOT"), false, file);
  }
});
