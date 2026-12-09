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

test("custom properties are found with every block that holds them, values kept as written", () => {
  const found = customProperties(css);
  assert.deepEqual(found.map((p) => `${p.blocks.join(" > ")}|${p.name}|${p.value}`), [
    ":root|--ink|#111",
    ":root|--border-subtle|rgb(255 255 255 / 0.08)",
    '@theme|--font-display|"Bricolage Grotesque", sans-serif',
    '@media (prefers-color-scheme: dark) > .dark, [data-theme="dark"]|--ink|#eee',
  ]);
});

test("a value set under a condition is printed under that condition", () => {
  const text = report(customProperties(":root{--ink:#111}@media (prefers-color-scheme:dark){:root{--ink:#eee;--a:1}}"));
  assert.equal(text, ":root {\n  --ink: #111;\n}\n@media (prefers-color-scheme:dark) {\n  :root {\n    --ink: #eee;\n    --a: 1;\n  }\n}");
  assert.equal(report([]), "");
});

test("semicolons and braces inside strings, urls and comments do not end a value", () => {
  const found = customProperties(`:root{--icon:url("data:image/svg+xml;base64,PHN2Zy8+");--q:"a;}b\\"c";/* } --no: 1; */--u:url(data:x;y)}`);
  assert.deepEqual(found.map((p) => `${p.name}=${p.value}`), [
    '--icon=url("data:image/svg+xml;base64,PHN2Zy8+")',
    '--q="a;}b\\"c"',
    "--u=url(data:x;y)",
  ]);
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
