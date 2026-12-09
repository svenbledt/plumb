#!/usr/bin/env node
// Prints the custom properties a stylesheet declares, grouped by the block they are in, to paste into a design.
// Usage: node tokens.mjs <css file> [<css file> ...]
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 16;

// Every `--name: value` in the text, with the chain of blocks that holds it, outermost first, so a value set
// under a condition (a media query, a theme selector) keeps that condition.
export function customProperties(css) {
  const found = [];
  const blocks = [];
  let chunk = "";
  let quote = null;
  let depth = 0;
  const declare = () => {
    const match = /^\s*(--[A-Za-z0-9_-]+)\s*:\s*([\s\S]+?)\s*$/.exec(chunk);
    if (match && blocks.length > 0) found.push({ blocks: [...blocks], name: match[1], value: match[2].replace(/\s+/g, " ") });
    chunk = "";
  };
  for (let at = 0; at < css.length; at += 1) {
    const char = css[at];
    if (quote !== null) {
      chunk += char;
      if (char === "\\" && at + 1 < css.length) chunk += css[(at += 1)];
      else if (char === quote) quote = null;
    } else if (char === "/" && css[at + 1] === "*") {
      const end = css.indexOf("*/", at + 2);
      at = end === -1 ? css.length : end + 1;
    } else if (char === '"' || char === "'") {
      quote = char;
      chunk += char;
    } else if (char === "(" || char === ")") {
      depth = Math.max(0, depth + (char === "(" ? 1 : -1));
      chunk += char;
    } else if (depth > 0) {
      chunk += char;
    } else if (char === "{") {
      blocks.push(chunk.trim().replace(/\s+/g, " ").slice(0, 160));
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

// The properties as CSS that can be pasted, each inside every block that held it.
export function report(properties) {
  const lines = [];
  let open = [];
  const close = (keep) => {
    while (open.length > keep) lines.push(`${"  ".repeat(open.length - 1)}}`), open.pop();
  };
  for (const property of properties) {
    let same = 0;
    while (same < open.length && same < property.blocks.length && open[same] === property.blocks[same]) same += 1;
    close(same);
    for (const block of property.blocks.slice(same)) lines.push(`${"  ".repeat(open.length)}${block} {`), open.push(block);
    lines.push(`${"  ".repeat(open.length)}${property.name}: ${property.value};`);
  }
  close(0);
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
