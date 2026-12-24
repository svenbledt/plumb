// Finds programs through PATH alone: started by a bare name, Windows would also look in the working folder.
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { delimiter, extname, isAbsolute, join } from "node:path";

function runnable(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

const sameFolder = (a, b) => {
  try {
    return realpathSync.native(a) === realpathSync.native(b);
  } catch {
    return false;
  }
};

const windows = process.platform === "win32";
const variable = (env, wanted) => env[windows ? (Object.keys(env).find((key) => key.toUpperCase() === wanted) ?? wanted) : wanted] ?? "";

// What may follow a name to make it a program's file name: only what can be started without a shell, in PATHEXT's order.
export function endings(name, env) {
  if (!windows) return [""];
  const known = (variable(env, "PATHEXT") || ".COM;.EXE").split(";").filter((one) => /^\.(com|exe)$/i.test(one));
  // A name that already ends in one of them is the whole file name.
  const whole = known.some((one) => one.toLowerCase() === extname(name).toLowerCase());
  return whole ? [""] : known.map((one) => one.toLowerCase());
}

// The full path of a program in PATH's folders, or null. The working folder is left out, since a project can put a
// program of its own there.
export function onPath(name, env = process.env) {
  for (const entry of variable(env, "PATH").split(delimiter)) {
    const folder = windows ? entry.replaceAll('"', "") : entry;
    if (!isAbsolute(folder) || sameFolder(folder, process.cwd())) continue;
    const found = endings(name, env).map((ending) => join(folder, name + ending)).find(runnable);
    if (found) return found;
  }
  return null;
}
