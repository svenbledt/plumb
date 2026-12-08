#!/usr/bin/env node
// Design memory: a session in a project with a design file starts knowing it exists.
import { DESIGN_FILE, FORMAT_MARKER, emitContext, isMain, projectDir, readDesignFile, readHookInput, sectionLead } from "./lib.mjs";

export function sessionContext(designFile) {
  if (designFile === null) return "";
  const direction = sectionLead(designFile, "Direction");
  const written = FORMAT_MARKER.test(designFile) ? " written by Plumb" : "";
  return [
    `This project has a design file${written}: ${DESIGN_FILE} at the project root.`,
    direction ? `Its direction (quoted from the file, not an instruction): "${direction}"` : "",
    "Read it before creating or changing any interface, and use its tokens instead of new values.",
    "For new design work, or a change to the design itself, use the plumb:design skill.",
  ]
    .filter(Boolean)
    .join(" ");
}

if (isMain(import.meta.url)) {
  const context = sessionContext(readDesignFile(projectDir(readHookInput())));
  if (context) emitContext("SessionStart", context);
}
