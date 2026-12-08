#!/usr/bin/env node
// After an edit to an interface file, name the colours it added that the design file does not hold.
// Advisory only: it adds a note for the model and never blocks the edit.
import { extname, relative, resolve, sep } from "node:path";
import {
  DESIGN_FILE, FORMAT_MARKER, colourMentions, emitContext, isMain, projectDir, readDesignFile, readHookInput, sameColour,
} from "./lib.mjs";

const INTERFACE_EXTENSIONS = new Set([
  ".css", ".scss", ".sass", ".less", ".styl", ".html", ".htm", ".jsx", ".tsx", ".vue", ".svelte", ".astro",
]);
const MAX_ADDED_CHARACTERS = 1024 * 1024;
const MAX_LISTED = 6;

// The text an edit added: a written file's content, or the replacement strings of an edit.
export function addedText(toolInput) {
  if (toolInput === null || typeof toolInput !== "object") return "";
  const parts = [];
  if (typeof toolInput.content === "string") parts.push(toolInput.content);
  if (typeof toolInput.new_string === "string") parts.push(toolInput.new_string);
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (edit && typeof edit.new_string === "string") parts.push(edit.new_string);
    }
  }
  return parts.join("\n").slice(0, MAX_ADDED_CHARACTERS);
}

// Design drafts live in design/ and are compared by the user, not against the file they will produce.
export function isCheckedFile(filePath, dir) {
  if (typeof filePath !== "string" || filePath === "") return false;
  if (!INTERFACE_EXTENSIONS.has(extname(filePath).toLowerCase())) return false;
  const inProject = relative(resolve(dir), resolve(dir, filePath));
  if (inProject.startsWith("..")) return false;
  const first = inProject.split(sep)[0].toLowerCase();
  return first !== "design" && first !== "node_modules";
}

export function driftNote(designFile, filePath, added) {
  if (designFile === null || !FORMAT_MARKER.test(designFile)) return "";
  const known = colourMentions(designFile);
  if (known.length === 0) return "";
  const knownHex = known.map((colour) => colour.hex).filter(Boolean);
  const designWords = new Set(designFile.toLowerCase().match(/[a-z]+/g) ?? []);
  // A colour is known by value in any notation, or, for a keyword with no value here, by its name in the file.
  const isKnown = (colour) =>
    colour.hex !== null ? knownHex.some((hex) => sameColour(hex, colour.hex)) : designWords.has(colour.name);
  const unknown = colourMentions(added).filter((colour) => !isKnown(colour)).map((colour) => colour.text);
  if (unknown.length === 0) return "";
  const listed = unknown.slice(0, MAX_LISTED).join(", ");
  const more = unknown.length > MAX_LISTED ? ` and ${unknown.length - MAX_LISTED} more` : "";
  return (
    `Plumb: this edit to ${filePath} adds colour values that ${DESIGN_FILE} does not hold: ${listed}${more}. ` +
    `If a token covers the need, use the token. If this is a new design decision, settle it with the user and ` +
    `add it to ${DESIGN_FILE}. If the values are not interface colours (an image, a third-party snippet), ignore this.`
  );
}

if (isMain(import.meta.url)) {
  const input = readHookInput();
  if (input !== null) {
    const dir = projectDir(input);
    const filePath = input.tool_input && input.tool_input.file_path;
    if (isCheckedFile(filePath, dir)) {
      const note = driftNote(readDesignFile(dir), filePath, addedText(input.tool_input));
      if (note) emitContext("PostToolUse", note);
    }
  }
}
