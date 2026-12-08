import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_INPUT_BYTES = 4 * 1024 * 1024;
const MAX_DESIGN_FILE_BYTES = 512 * 1024;

export const DESIGN_FILE = "DESIGN.md";
export const FORMAT_MARKER = /<!--\s*plumb design file, format (\d+)\s*-->/;

// The hook's input is JSON on stdin. Anything unreadable yields null and the hook stays silent.
export function readHookInput() {
  try {
    const buffer = Buffer.alloc(MAX_INPUT_BYTES);
    let length = 0;
    for (;;) {
      const read = readSync(0, buffer, length, MAX_INPUT_BYTES - length, null);
      if (read === 0) break;
      length += read;
      if (length === MAX_INPUT_BYTES) return null;
    }
    const input = JSON.parse(buffer.subarray(0, length).toString("utf8"));
    return input !== null && typeof input === "object" ? input : null;
  } catch {
    return null;
  }
}

export function projectDir(input) {
  const dir = process.env.CLAUDE_PROJECT_DIR || (input && typeof input.cwd === "string" ? input.cwd : "");
  return dir || process.cwd();
}

// Returns the design file's text, or null when the project has none or it is too large to be one.
export function readDesignFile(dir) {
  const path = join(dir, DESIGN_FILE);
  try {
    if (!existsSync(path)) return null;
    const { size } = statSync(path);
    if (size === 0 || size > MAX_DESIGN_FILE_BYTES) return null;
    const buffer = Buffer.alloc(size);
    const fd = openSync(path, "r");
    try {
      const read = readSync(fd, buffer, 0, size, 0);
      return buffer.subarray(0, read).toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

// The first line of text under a "## <heading>" section, kept short and on one line.
export function sectionLead(text, heading, maxLength = 140) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
  if (start < 0) return "";
  for (const line of lines.slice(start + 1)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) return "";
    if (trimmed === "" || trimmed.startsWith("<!--")) continue;
    const plain = trimmed.replace(/[`*_>\[\]]/g, "").replace(/\s+/g, " ");
    return plain.length > maxLength ? `${plain.slice(0, maxLength - 1)}…` : plain;
  }
  return "";
}

// Every hex colour in the text, as lower-case #rrggbb or #rrggbbaa.
export function hexColours(text) {
  const found = new Set();
  for (const match of text.matchAll(/#([0-9a-fA-F]{3,8})(?![0-9a-zA-Z_-])/g)) {
    const digits = match[1].toLowerCase();
    if (digits.length === 3 || digits.length === 4) {
      found.add(`#${[...digits].map((digit) => digit + digit).join("")}`);
    } else if (digits.length === 6 || digits.length === 8) {
      found.add(`#${digits}`);
    }
  }
  return found;
}

export function emitContext(hookEventName, additionalContext) {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } })}\n`);
}

// True when the module was started as the hook, false when a test imports it.
export function isMain(moduleUrl) {
  return Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === moduleUrl;
}
