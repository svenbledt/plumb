// Shares the preview through a Cloudflare Quick Tunnel: finds and runs the program, and ends a share on time.
import { spawn, spawnSync } from "node:child_process";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

const START_TIMEOUT_MS = 30_000;
const FIND_TIMEOUT_MS = 8000;
const DEFAULT_HOURS = 24;
const MAX_HOURS = 168;
const CHECK_MS = 60_000;
const KILL_WAIT_MS = 3000;
const CLOSE_WAIT_MS = 5000;
const OUTPUT_KEPT = 8 * 1024;
// Not api.trycloudflare.com: that is the service itself, which the program names when it cannot reach it.
const ADDRESS = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;
// No space, comma, quote or control character, so an address cannot read as a second one or as an option.
const EMAIL = /^(\*|[^\s\p{C},"'`@*\\]+)@[^\s\p{C},"'`@*\\]+$/u;

export class TunnelError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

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

// The full path of a program in PATH's folders, or null. A bare name would be looked for in the working folder too,
// where a project can put a program of its own.
function onPath(name, env) {
  const windows = process.platform === "win32";
  const variable = (wanted) => env[windows ? (Object.keys(env).find((key) => key.toUpperCase() === wanted) ?? wanted) : wanted] ?? "";
  // Only what can be started without a shell, in PATHEXT's order.
  const extensions = windows ? (variable("PATHEXT") || ".COM;.EXE").split(";").filter((one) => /^\.(com|exe)$/i.test(one)) : [""];
  for (const entry of variable("PATH").split(delimiter)) {
    const folder = windows ? entry.replaceAll('"', "") : entry;
    if (!isAbsolute(folder) || sameFolder(folder, process.cwd())) continue;
    const found = extensions.map((extension) => join(folder, name + extension.toLowerCase())).find(runnable);
    if (found) return found;
  }
  return null;
}

export function findTunnel(env = process.env) {
  if (env.PLUMB_TUNNEL) return env.PLUMB_TUNNEL;
  const program = onPath("cloudflared", env);
  if (program === null) return null;
  const result = spawnSync(program, ["--version"], { env, stdio: "ignore", timeout: FIND_TIMEOUT_MS, windowsHide: true });
  return !result.error && result.status === 0 ? program : null;
}

export function validEmail(text) {
  return typeof text === "string" && text.length <= 254 && !text.startsWith("-") && EMAIL.test(text);
}

export function tunnelArgs(port, allow) {
  const args = ["tunnel", "--url", `http://127.0.0.1:${port}`];
  return allow.length > 0 ? [...args, "--allowed-mail", allow.join(",")] : args;
}

const validAllow = (allow) => Array.isArray(allow) && allow.every(validEmail);

// Returns the child's stop, which is false when the system refuses the signal and the child therefore still runs.
export function stopper(child, closed, later = setTimeout) {
  const ended = () => child.exitCode !== null || child.signalCode !== null;
  let escalation;
  let reported = false;
  closed.then(() => clearTimeout(escalation));

  // Node tells of a refused signal by an error event, sent before kill returns.
  function send(signal) {
    let refusal;
    const note = (error) => (refusal = error);
    child.once("error", note);
    child.kill(signal);
    child.off("error", note);
    if (refusal && !reported) {
      reported = true;
      process.stderr.write(`plumb: the tunnel program refused to stop (${refusal.message}); it may still be sharing\n`);
    }
    return !refusal;
  }

  return function stop() {
    if (ended()) return true;
    if (!send("SIGTERM")) return false;
    // A program may ignore SIGTERM or be slow about it, and the link stays open until it has ended.
    escalation ??= later(() => {
      escalation = undefined;
      if (!ended()) send("SIGKILL");
    }, KILL_WAIT_MS);
    return true;
  };
}

// Resolves once the program has named its public address. `closed` resolves when the program has ended.
export async function startTunnel({ port, allow = [], command = findTunnel(), prefixArgs = [], timeoutMs = START_TIMEOUT_MS, signal }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !validAllow(allow)) {
    throw new TunnelError("invalid", "the port or an email address is not valid");
  }
  if (!command) throw new TunnelError("missing", "no tunnel program found");
  if (signal?.aborted) throw new TunnelError("exited", "the share was ended while it started");

  return new Promise((done, fail) => {
    let child;
    const failure = (error) => new TunnelError(error.code === "ENOENT" ? "missing" : "exited", `the tunnel program did not start: ${error.message}`);
    try {
      child = spawn(command, [...prefixArgs, ...tunnelArgs(port, allow)], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (error) {
      fail(failure(error));
      return;
    }
    // "exit" is missing when the program never started, and "close" can wait on a pipe another process holds.
    const closed = new Promise((ended) => {
      child.once("exit", () => ended());
      child.once("close", () => ended());
    });
    const stop = stopper(child, closed);
    let settled = false;

    // Rejects only once the child has ended, so that whoever closes the preview waits for it too.
    const giveUp = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stop()) closed.then(() => fail(error));
      else fail(error);
    };
    const timer = setTimeout(() => giveUp(new TunnelError("timeout", "the tunnel program gave no address in time")), timeoutMs);
    signal?.addEventListener("abort", () => giveUp(new TunnelError("exited", "the share was ended while it started")), { once: true });
    child.on("error", (error) => giveUp(failure(error)));
    child.once("close", (status) => giveUp(new TunnelError("exited", `the tunnel program ended with status ${status}`)));

    for (const stream of [child.stdout, child.stderr]) {
      let text = "";
      let found = false;
      // Read to the end even after the address: a full pipe would stall the program.
      stream.setEncoding("utf8").on("data", (chunk) => {
        if (found) return;
        text = (text + chunk).slice(-OUTPUT_KEPT);
        const url = ADDRESS.exec(text)?.[0];
        if (!url) return;
        found = true;
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        done({ url, stop, closed });
      });
    }
  });
}

// The one share a server can have. It ends at its time limit, when its program ends, or when told to.
export function createShare({ port, reviewerSecret, now = Date.now, tunnel = startTunnel, onEnd }) {
  let live = null;
  let starting = null;
  let timer;
  let closed = false;
  // Tunnels told to stop or still starting, which close waits for.
  const ending = new Set();

  function track(promise) {
    if (!promise) return;
    const tracked = Promise.resolve(promise)
      .catch(() => {})
      .then(() => ending.delete(tracked));
    ending.add(tracked);
  }

  // A share whose program refuses to stop is still public, so it stays live and is tried again.
  function stop() {
    starting?.abort();
    starting = null;
    if (live) {
      if (live.handle.stop() === false) return;
      track(live.handle.closed);
      live = null;
      onEnd?.();
    }
    clearTimeout(timer);
  }

  // Compared with the clock at each look, since a timer runs late on a machine that slept.
  function current() {
    if (live && now() >= live.endsAt) stop();
    return live && { url: live.url, endsAt: new Date(live.endsAt).toISOString(), allow: live.allow };
  }

  function schedule() {
    const left = live.endsAt - now();
    timer = setTimeout(() => {
      if (current()) schedule();
    }, left > 0 ? Math.min(left, CHECK_MS) : CHECK_MS).unref();
  }

  async function start({ allow = [], hours = DEFAULT_HOURS, tunnel: run = tunnel } = {}) {
    if (!validAllow(allow) || typeof hours !== "number" || !(hours >= 1 && hours <= MAX_HOURS)) {
      throw new TunnelError("invalid", `give email addresses and 1 to ${MAX_HOURS} hours`);
    }
    if (closed) throw new TunnelError("exited", "the preview is closed");
    if (starting || current()) throw new TunnelError("shared", "the preview is already shared");
    const attempt = new AbortController();
    starting = attempt;
    let handle;
    try {
      const running = run({ port, allow: [...allow], signal: attempt.signal });
      track(running);
      handle = await running;
    } finally {
      if (starting === attempt) starting = null;
    }
    if (attempt.signal.aborted) {
      handle.stop();
      track(handle.closed);
      throw new TunnelError("exited", "the share was ended while it started");
    }
    live = { handle, url: `${handle.url}/r/${reviewerSecret}/`, endsAt: now() + hours * 3600e3, allow: [...allow] };
    schedule();
    handle.closed?.then(() => {
      if (live?.handle === handle) stop();
    });
    const { url, endsAt } = current();
    return { url, endsAt };
  }

  // The caller may exit right after, which would leave no one to send SIGKILL.
  async function close() {
    closed = true;
    stop();
    if (ending.size === 0) return;
    let limit;
    await Promise.race([Promise.all(ending), new Promise((done) => (limit = setTimeout(done, CLOSE_WAIT_MS)))]);
    clearTimeout(limit);
  }

  return { start, stop, current, close };
}
