import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { contrastRatio, parseColour, report, verdict } from "../scripts/contrast.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "contrast.mjs");

test("colours parse from hex and rgb forms", () => {
  assert.deepEqual(parseColour("#fff"), [255, 255, 255]);
  assert.deepEqual(parseColour("2B1D14"), [43, 29, 20]);
  assert.deepEqual(parseColour("rgb(0, 128 255)"), [0, 128, 255]);
  assert.equal(parseColour("rgb(0, 0, 256)"), null);
  assert.equal(parseColour("#12345"), null);
  assert.equal(parseColour("tomato"), null);
});

test("ratios match the reference values", () => {
  assert.equal(contrastRatio([0, 0, 0], [255, 255, 255]), 21);
  assert.equal(contrastRatio([255, 255, 255], [255, 255, 255]), 1);
  assert.equal(contrastRatio([118, 118, 118], [255, 255, 255]).toFixed(2), "4.54");
  assert.equal(contrastRatio([255, 255, 255], [118, 118, 118]).toFixed(2), "4.54");
});

test("verdicts follow the thresholds", () => {
  assert.match(verdict(7), /AAA for all text/);
  assert.match(verdict(4.5), /AA for all text/);
  assert.match(verdict(3), /large text and interface parts only/);
  assert.match(verdict(2.99), /fails for all text/);
});

test("report names an unreadable colour instead of failing", () => {
  assert.deepEqual(report([["#000", "#fff"]]), ["#000 on #fff: 21.00:1, passes AAA for all text"]);
  assert.match(report([["tomato", "#fff"]])[0], /not a colour this tool reads/);
});

test("the command prints one line per pair and rejects an odd count", () => {
  const good = spawnSync(process.execPath, [script, "#000", "#fff", "#777", "#fff"], { encoding: "utf8" });
  assert.equal(good.status, 0);
  assert.equal(good.stdout.trim().split("\n").length, 2);
  assert.equal(spawnSync(process.execPath, [script, "#000"], { encoding: "utf8" }).status, 1);
  assert.equal(spawnSync(process.execPath, [script, "tomato", "#fff"], { encoding: "utf8" }).status, 1);
});
