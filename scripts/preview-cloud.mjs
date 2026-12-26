// Runs Cloudflare's program `cf`, which puts a hosted preview on the user's account and takes it off. The program keeps
// the user's sign-in itself; nothing here reads it.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { pathFolders } from "./on-path.mjs";

const RUN_MS = 180_000;
const OUTPUT_LIMIT = 16 * 1024 * 1024;
const PAGE = 50;
export const NODE_NEEDED = [22, 19];
// Another program is called cf too: Cloud Foundry's.
const SOURCE = /^(git\+)?https:\/\/github\.com\/cloudflare\/cf(\.git)?$/;
export const WORKER_NAME = /^plumb-[a-z0-9]{8}$/;
export const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const MODULES = ["hosted-worker.mjs", "comment-rules.mjs", "preview-serving.mjs", "preview-page.mjs", "preview-pointer.mjs"];
const COMPATIBILITY_DATE = "2026-12-01";

export class CloudError extends Error {
  constructor(message, exit = 1) {
    super(message);
    this.name = "CloudError";
    this.exit = exit;
  }
}

// ---------- the program ----------

// npm puts its packages beside its commands on Windows, and leaves a link to them elsewhere.
function packagesNear(folder) {
  const near = [join(folder, "node_modules", "cf"), join(folder, "..", "lib", "node_modules", "cf")];
  try {
    return [dirname(dirname(realpathSync.native(join(folder, "cf")))), ...near];
  } catch {
    return near;
  }
}

function readPackage(folder) {
  try {
    const { name, version, repository } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const entry = join(folder, "bin", "cf");
    const theirs = name === "cf" && SOURCE.test(repository?.url ?? repository) && statSync(entry).isFile();
    return theirs ? { entry, version: String(version) } : null;
  } catch {
    return null;
  }
}

// Its entry file, to be started with this Node: on Windows npm's command is a .cmd file, which needs a shell.
export function findCf(env = process.env, project = undefined) {
  for (const folder of pathFolders(env, project)) {
    const found = packagesNear(folder).map(readPackage).find(Boolean);
    if (found) return found;
  }
  return null;
}

export function nodeIsEnough(version = process.versions.node) {
  const [major, minor] = version.split(".").map(Number);
  return major > NODE_NEEDED[0] || (major === NODE_NEEDED[0] && minor >= NODE_NEEDED[1]);
}

export function needCf(project) {
  const cf = findCf(process.env, project);
  if (cf === null) throw new CloudError("Cloudflare's program cf was not found; run plumb:remote-share to set hosting up", 2);
  if (!nodeIsEnough()) throw new CloudError(`Cloudflare's program cf needs Node ${NODE_NEEDED.join(".")} or newer; this is ${process.versions.node}`, 2);
  return cf;
}

// In an empty folder of its own: started in the project, cf would read the project's .env and settings.
async function run(cf, args, { account = null, prepare = () => {} } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "plumb-cf-"));
  const env = account === null ? process.env : { ...process.env, CLOUDFLARE_ACCOUNT_ID: account };
  try {
    prepare(folder);
    const { error, stdout, stderr } = await new Promise((done) => {
      const options = { cwd: folder, env, timeout: RUN_MS, maxBuffer: OUTPUT_LIMIT, windowsHide: true };
      const child = execFile(process.execPath, [cf.entry, ...args], options, (error, stdout, stderr) => done({ error, stdout, stderr }));
      child.stdin.end();
    });
    if (error) throw failure(`${stdout}\n${stderr}`, error);
    return { stdout, all: `${stdout}\n${stderr}` };
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

// cf ends its output with a line of JSON that says what went wrong.
function failure(output, { killed }) {
  let message;
  for (const line of output.split("\n").filter((one) => one.startsWith('{"error"'))) {
    try {
      message = JSON.parse(line).error.message;
    } catch {
      // Not that line after all.
    }
  }
  if (/no authentication token|not logged in|authentication error/i.test(message ?? output)) {
    return new CloudError("not signed in to Cloudflare; the user signs in with: cf auth login");
  }
  const said = message ?? (killed ? `no answer within ${RUN_MS / 60_000} minutes` : output.trim().split("\n").at(-1));
  return new CloudError(`Cloudflare's program failed: ${String(said).slice(0, 600)}`);
}

function parseList(stdout) {
  try {
    const list = JSON.parse(stdout);
    if (Array.isArray(list)) return list;
  } catch {
    // Told below.
  }
  throw new CloudError("Cloudflare's program gave a list that cannot be read; its version may be too new");
}

// ---------- what Plumb does with it ----------

// The account to use: the one asked for, or the only one there is.
export async function pickAccount(cf, wanted) {
  const { stdout } = await run(cf, ["accounts", "list", "--per-page", String(PAGE)]);
  const accounts = parseList(stdout).filter(({ id }) => ACCOUNT_ID.test(id));
  if (accounts.length === 0) throw new CloudError("this sign-in has no Cloudflare account");
  const names = accounts.map(({ id, name }) => `${id} (${name})`).join(", ");
  if (wanted) {
    if (accounts.some(({ id }) => id === wanted)) return wanted;
    throw new CloudError(`this sign-in has no such account; it has: ${names}`);
  }
  if (accounts.length > 1) throw new CloudError(`this sign-in has several accounts; run it again with --account and the id of one: ${names}`);
  return accounts[0].id;
}

// The Worker's files and a key that changes with them, so that a page set up by an older Plumb is brought up to date.
export function workerCode() {
  const here = dirname(fileURLToPath(import.meta.url));
  const files = MODULES.map((name) => [name, readFileSync(join(here, name), "utf8")]);
  return { files, key: createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 16) };
}

// Written as cf's own build would leave it (Build Output v1), so that nothing has to be built or installed.
function writeBuild(folder, { name, files, keys }) {
  const output = join(folder, ".cloudflare", "output", "v1");
  const bundle = join(output, "workers", "default", "bundle");
  mkdirSync(bundle, { recursive: true });
  for (const [file, code] of files) writeFileSync(join(bundle, file), code);
  const config = {
    name,
    compatibilityDate: COMPATIBILITY_DATE,
    workersDev: true,
    // Otherwise every version would have a public address of its own.
    previewUrls: false,
    exports: { HostedPreview: { type: "durable-object", storage: "sqlite" } },
    env: { KEYS: { type: "secret" } },
    manifest: { type: "complete", mainModule: MODULES[0], modules: Object.fromEntries(MODULES.map((module) => [module, { type: "esm" }])) },
  };
  writeFileSync(join(output, "config.json"), JSON.stringify({ buildContext: { isPreview: false } }));
  writeFileSync(join(output, "workers", "default", "worker.config.json"), JSON.stringify(config));
  writeFileSync(join(folder, "secrets.json"), JSON.stringify({ KEYS: JSON.stringify(keys) }), { mode: 0o600 });
}

// Returns the address the Worker has.
export async function deployWorker(cf, { name, account, keys, files }) {
  const prepare = (folder) => writeBuild(folder, { name, files, keys });
  const { all } = await run(cf, ["deploy", "--prebuilt", "--secrets-file", "secrets.json"], { account, prepare });
  const address = new RegExp(`https://${name}\\.[a-z0-9-]{1,63}\\.workers\\.dev`).exec(all)?.[0];
  if (!address) throw new CloudError("Cloudflare's program gave no address for the page; run host again, or unhost to remove it");
  return address;
}

export async function listWorkers(cf, account) {
  const names = [];
  for (let page = 1; ; page += 1) {
    const { stdout } = await run(cf, ["workers", "list", "--per-page", String(PAGE), "--page", String(page), "--order-by", "name", "--order", "asc"], { account });
    const list = parseList(stdout);
    names.push(...list.map(({ name }) => name).filter((name) => WORKER_NAME.test(name)));
    if (list.length < PAGE) return names;
  }
}

// Deletes the Worker with its storage. One that is not there any more is as good as deleted.
export async function deleteWorker(cf, { name, account }) {
  if (!WORKER_NAME.test(name)) throw new CloudError("that is not the name of a hosted preview");
  try {
    await run(cf, ["workers", "delete", name, "--force"], { account });
  } catch (error) {
    if ((await listWorkers(cf, account)).includes(name)) throw error;
  }
}
