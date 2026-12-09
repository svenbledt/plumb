#!/usr/bin/env node
// Prints the custom properties a stylesheet declares, grouped by the block they are in, to paste into a design.
// Usage: node tokens.mjs <css file> [<css file> ...]
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 16;

// Every `--name: value` in the text, with the selector or at-rule of the innermost block that holds it.
export function customProperties(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found = [];
  const blocks = [];
  let chunk = "";
  const declare = () => {
    const match = /^\s*(--[A-Za-z0-9_-]+)\s*:\s*([\s\S]+?)\s*$/.exec(chunk);
    if (match && blocks.length > 0) found.push({ block: blocks.at(-1), name: match[1], value: match[2].replace(/\s+/g, " ") });
    chunk = "";
  };
  for (const char of text) {
    if (char === "{") {
      blocks.push(chunk.trim().replace(/\s+/g, " ").slice(0, 120));
      chunk = "";
    } else if (char === "}") {
      declare();
      blocks.pop();
    } else if (char === ";") {
      declare();
    } else {
      chunk += char;
    }
  }
  return found;
}

export function report(properties) {
  const lines = [];
  let block = null;
  for (const property of properties) {
    if (property.block !== block) {
      if (block !== null) lines.push("}");
      block = property.block;
      lines.push(`${block} {`);
    }
    lines.push(`  ${property.name}: ${property.value};`);
  }
  if (block !== null) lines.push("}");
  return lines.join("\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const files = process.argv.slice(2);
  if (files.length === 0 || files.length > MAX_FILES) {
    process.stderr.write(`Usage: node tokens.mjs <css file> [<css file> ...] (at most ${MAX_FILES})\n`);
    process.exit(1);
  }
  const properties = [];
  for (const file of files) {
    try {
      if (!statSync(file).isFile() || statSync(file).size > MAX_BYTES) throw new Error("not a file, or over 4 MiB");
      properties.push(...customProperties(readFileSync(file, "utf8")));
    } catch (error) {
      process.stderr.write(`Cannot read ${file}: ${error.message}\n`);
      process.exit(2);
    }
  }
  process.stdout.write(properties.length > 0 ? `${report(properties)}\n` : "No custom properties found.\n");
}
