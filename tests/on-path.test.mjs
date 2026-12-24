import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

import { firstLine } from "../scripts/doctor.mjs";
import { onPath } from "../scripts/on-path.mjs";
import { findBrowser } from "../scripts/screenshot.mjs";

const NAME = "plumb-planted";
const FILE = process.platform === "win32" ? `${NAME}.exe` : NAME;

// Runs `body` inside a fresh folder that holds a program of its own, as a cloned project could.
function inPlantedFolder(body) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "plumb-path-")));
  const project = join(root, "project");
  const elsewhere = join(root, "elsewhere");
  mkdirSync(project);
  mkdirSync(elsewhere);
  // A real program, so that running it by mistake would show in the result.
  copyFileSync(process.execPath, join(project, FILE));
  chmodSync(join(project, FILE), 0o755);
  // On Windows also a file of the bare name, which a plain existence check would take.
  if (FILE !== NAME) writeFileSync(join(project, NAME), "planted");
  const before = process.cwd();
  process.chdir(project);
  try {
    body({ project, elsewhere });
  } finally {
    process.chdir(before);
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

test("a program in the working folder is not found through PATH's empty, relative or own entries", () => {
  inPlantedFolder(({ project, elsewhere }) => {
    for (const path of [elsewhere, "", ".", project, [".", "", project, elsewhere].join(delimiter)]) {
      assert.equal(onPath(NAME, { PATH: path }), null, `PATH=${path}`);
    }
  });
});

test("a program in another of PATH's folders is found by its full path", () => {
  inPlantedFolder(({ project, elsewhere }) => {
    copyFileSync(join(project, FILE), join(elsewhere, FILE));
    chmodSync(join(elsewhere, FILE), 0o755);
    assert.equal(onPath(NAME, { PATH: [".", elsewhere].join(delimiter) }), join(elsewhere, FILE));
  });
});

test("the doctor does not run a program planted in the working folder", () => {
  inPlantedFolder(() => {
    const before = process.env.PATH;
    process.env.PATH = ["", "."].join(delimiter);
    try {
      assert.equal(firstLine(NAME, ["--version"]), null);
      assert.equal(firstLine(`./${FILE}`, ["--version"]), null);
    } finally {
      process.env.PATH = before;
    }
  });
});

// findBrowser reads the process's own PATH.
function withPath(folders, body) {
  const before = process.env.PATH;
  process.env.PATH = folders.join(delimiter);
  try {
    body();
  } finally {
    process.env.PATH = before;
  }
}

const copyTo = (folder, project) => {
  copyFileSync(join(project, FILE), join(folder, FILE));
  chmodSync(join(folder, FILE), 0o755);
};

test("a browser named by a bare or relative name is not taken from the working folder", () => {
  inPlantedFolder(({ project }) => {
    withPath(["", ".", project], () => {
      assert.equal(findBrowser([NAME]), null);
      assert.equal(findBrowser([FILE]), null);
      assert.equal(findBrowser([`./${FILE}`]), null);
    });
  });
});

test("a browser named with its extension is found in PATH", () => {
  inPlantedFolder(({ project, elsewhere }) => {
    copyTo(elsewhere, project);
    withPath([".", project, elsewhere], () => {
      assert.equal(findBrowser([FILE]), join(elsewhere, FILE));
      assert.equal(findBrowser([NAME]), join(elsewhere, FILE));
    });
  });
});
