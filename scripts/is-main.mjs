// Tells a script that was started from one that was imported.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// By real path: Node resolves links in a module's own address, but not in the path it was started by.
export function isMain(moduleUrl) {
  try {
    return realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}
