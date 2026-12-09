import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { customProperties, report } from "../scripts/tokens.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "tokens.mjs");
const css = `/* --not: a token; */
:root { --ink: #111; --border-subtle:  rgb(255 255 255 / 0.08) ; color: red }
@theme {
  --font-display: "Bricolage Grotesque", sans-serif;
}
@media (prefers-color-scheme: dark) { .dark, [data-theme="dark"] { --ink: #eee } }
--loose: 1;`;

test("custom properties are found with their block, values kept as written", () => {
  const found = customProperties(css);
  assert.deepEqual(found.map((p) => `${p.block}|${p.name}|${p.value}`), [
    ":root|--ink|#111",
    ":root|--border-subtle|rgb(255 255 255 / 0.08)",
    '@theme|--font-display|"Bricolage Grotesque", sans-serif',
    '.dark, [data-theme="dark"]|--ink|#eee',
  ]);
});

test("the report is CSS that can be pasted, one block per group", () => {
  assert.equal(report(customProperties(":root{--a:1;--b:2}.x{--a:3}")), ":root {\n  --a: 1;\n  --b: 2;\n}\n.x {\n  --a: 3;\n}");
  assert.equal(report([]), "");
});

test("the command prints the properties, and refuses no file or an unreadable one", () => {
  const dir = mkdtempSync(join(tmpdir(), "plumb-tokens-"));
  try {
    const file = join(dir, "app.css");
    writeFileSync(file, css);
    const result = spawnSync(process.execPath, [script, file], { encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /--border-subtle: rgb\(255 255 255 \/ 0\.08\);/);
    assert.equal(spawnSync(process.execPath, [script]).status, 1);
    assert.equal(spawnSync(process.execPath, [script, join(dir, "missing.css")]).status, 2);
    assert.equal(spawnSync(process.execPath, [script, dir]).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
