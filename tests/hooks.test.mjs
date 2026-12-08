import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { colourMentions, hexColours, sameColour, sectionLead } from "../hooks/lib.mjs";
import { sessionContext } from "../hooks/session-start.mjs";
import { addedText, driftNote, isCheckedFile } from "../hooks/token-drift.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const designFile = [
  "<!-- plumb design file, format 1 -->",
  "# Design",
  "## Direction",
  "",
  "**Shop door**: hand-lettered, warm, plain.",
  "## Tokens",
  "--ink: #2B1D14; --paper: #f6efe4; --accent: #B4421F;",
].join("\n");

function runHook(script, input, cwd) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: cwd };
  const result = spawnSync(process.execPath, [join(root, "hooks", script)], { input, cwd, env, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout };
}

function withProject(files, body) {
  const dir = mkdtempSync(join(tmpdir(), "plumb-test-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("hex colours are normalised and non-colours ignored", () => {
  assert.deepEqual([...hexColours("a #FFF b #2b1d14 c #12 d #abcdefg e #1234")].sort(), ["#11223344", "#2b1d14", "#ffffff"]);
});

test("section lead takes the first text line and strips markup", () => {
  assert.equal(sectionLead(designFile, "Direction"), "Shop door: hand-lettered, warm, plain.");
  assert.equal(sectionLead(designFile, "Reference"), "");
  assert.equal(sectionLead("## Direction\n## Tokens\ntext", "Direction"), "");
});

test("session context names the design file and quotes its direction", () => {
  assert.equal(sessionContext(null), "");
  const context = sessionContext(designFile);
  assert.match(context, /written by Plumb: DESIGN\.md/);
  assert.match(context, /"Shop door: hand-lettered, warm, plain\."/);
  assert.doesNotMatch(sessionContext("# Design\nnotes"), /written by Plumb/);
});

test("only interface files inside the project and outside design/ are checked", () => {
  const dir = join(tmpdir(), "project");
  assert.equal(isCheckedFile(join(dir, "src", "app.css"), dir), true);
  assert.equal(isCheckedFile(join(dir, "src", "Page.TSX"), dir), true);
  assert.equal(isCheckedFile(join(dir, "src", "server.ts"), dir), false);
  assert.equal(isCheckedFile(join(dir, "design", "home.html"), dir), false);
  assert.equal(isCheckedFile(join(dir, "..", "other", "app.css"), dir), false);
  assert.equal(isCheckedFile(undefined, dir), false);
});

test("added text comes from a write, an edit and a multi-edit", () => {
  assert.equal(addedText({ content: "a" }), "a");
  assert.equal(addedText({ old_string: "x", new_string: "b" }), "b");
  assert.equal(addedText({ edits: [{ new_string: "c" }, { new_string: "d" }, null] }), "c\nd");
  assert.equal(addedText(null), "");
});

test("drift note lists only colours the design file lacks", () => {
  assert.equal(driftNote(designFile, "app.css", "color: #2b1d14; background: #F6EFE4"), "");
  const note = driftNote(designFile, "app.css", "color: #6366f1; border: 1px solid #b4421f");
  assert.match(note, /#6366f1/);
  assert.doesNotMatch(note, /#b4421f/);
  assert.equal(driftNote("# Design\n#111111", "app.css", "color: #6366f1"), "", "a file Plumb did not write is left alone");
  assert.equal(driftNote(null, "app.css", "color: #6366f1"), "");
});

test("colours are read in hex, rgb, hsl and keyword notation", () => {
  const byText = Object.fromEntries(colourMentions(
    "a{color:#FFF; background: rgb(43, 29, 20); border-color: rgb(100% 0% 0% / 50%); fill: hsl(14deg 71% 41%);" +
      " outline-color: tomato; stroke: white; color: rgb(var(--ink)); width: 10px} .red { margin: 0 }",
  ).map((colour) => [colour.text, colour.hex]));
  assert.equal(byText["#ffffff"], "#ffffff");
  assert.equal(byText["rgb(43, 29, 20)"], "#2b1d14");
  assert.equal(byText["rgb(100% 0% 0% / 50%)"], "#ff0000");
  assert.equal(byText["hsl(14deg 71% 41%)"], "#b3411e");
  assert.equal(byText.tomato, null);
  assert.equal(byText.white, "#ffffff");
  assert.equal(Object.keys(byText).length, 6, "an unresolved variable and a class name are not colours");
});

test("colours one rounding step apart are the same", () => {
  assert.equal(sameColour("#b3411e", "#b4421f"), true);
  assert.equal(sameColour("#b3411e", "#b6411e"), false);
});

test("drift note covers every notation and knows a colour across notations", () => {
  assert.equal(driftNote(designFile, "app.css", "a{color: rgb(43 29 20); background: hsl(14 71% 41%)}"), "");
  const note = driftNote(designFile, "app.css", "a{color: rgb(99, 102, 241); border-color: tomato; fill: hsl(200 50% 50%)}");
  assert.match(note, /rgb\(99, 102, 241\)/);
  assert.match(note, /tomato/);
  assert.match(note, /hsl\(200 50% 50%\)/);
  assert.equal(driftNote(`${designFile}\naccent keyword: tomato`, "app.css", "a{color: tomato}"), "");
  assert.match(driftNote(designFile, "app.css", "a{color: white}"), /white/);
});

test("session hook prints context with a design file and nothing without", () => {
  withProject({ "DESIGN.md": designFile }, (dir) => {
    const { status, stdout } = runHook("session-start.mjs", JSON.stringify({ cwd: dir }), dir);
    assert.equal(status, 0);
    const output = JSON.parse(stdout);
    assert.equal(output.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(output.hookSpecificOutput.additionalContext, /DESIGN\.md/);
  });
  withProject({}, (dir) => {
    assert.deepEqual(runHook("session-start.mjs", JSON.stringify({ cwd: dir }), dir), { status: 0, stdout: "" });
  });
});

test("drift hook notes a new colour and stays silent on bad input", () => {
  withProject({ "DESIGN.md": designFile }, (dir) => {
    const edit = { cwd: dir, tool_name: "Write", tool_input: { file_path: join(dir, "app.css"), content: "a{color:#6366f1}" } };
    const { status, stdout } = runHook("token-drift.mjs", JSON.stringify(edit), dir);
    assert.equal(status, 0);
    assert.match(JSON.parse(stdout).hookSpecificOutput.additionalContext, /#6366f1/);
    for (const bad of ["", "not json", "[]", '{"tool_input":7}', '{"tool_input":{"file_path":42}}']) {
      assert.deepEqual(runHook("token-drift.mjs", bad, dir), { status: 0, stdout: "" }, bad);
    }
  });
});
