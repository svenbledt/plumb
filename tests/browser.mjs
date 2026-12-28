// A headless browser for tests, driven over a pipe, so tests can click and wait instead of guessing at timing.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const WAIT_MS = 15_000;
// On a machine busy with other things the browser has been seen to stall for more than 15 seconds and then go on.
const ANSWER_MS = 60_000;
const KILL_MS = 3000;

export async function startBrowser(path) {
  const profile = mkdtempSync(join(tmpdir(), "plumb-browser-"));
  const args = [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    // Keeps the sandboxed design in the page's process, so one session reaches both.
    "--disable-features=IsolateSandboxedIframes",
    // A machine set to light, whatever this one is set to.
    "--blink-settings=preferredColorScheme=1",
    "--remote-debugging-pipe", `--user-data-dir=${profile}`, "about:blank",
  ];
  const child = spawn(path, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const waiting = new Map();
  const listeners = new Set();
  let lastId = 0;
  let rest = "";
  child.stdio[3].on("error", () => {});
  child.stdio[4].setEncoding("utf8").on("data", (chunk) => {
    const parts = (rest + chunk).split("\0");
    rest = parts.pop();
    for (const message of parts.map((part) => JSON.parse(part))) {
      if (message.id) waiting.get(message.id)(message);
      else for (const listener of listeners) listener(message);
    }
  });

  function send(method, params = {}, sessionId) {
    lastId += 1;
    child.stdio[3].write(`${JSON.stringify({ id: lastId, method, params, sessionId })}\0`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`the browser did not answer ${method}`)), ANSWER_MS);
      waiting.set(lastId, ({ result, error }) => {
        clearTimeout(timer);
        if (error) reject(new Error(`${method}: ${error.message}`));
        else resolve(result);
      });
    });
  }

  // `early` runs in the page before anything of its own does.
  async function open(url, early = "") {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    let contexts = [];
    listeners.add(({ method, params, sessionId: from }) => {
      if (from !== sessionId) return;
      if (method === "Runtime.executionContextCreated") contexts.push(params.context);
      if (method === "Runtime.executionContextDestroyed") contexts = contexts.filter(({ id }) => id !== params.executionContextId);
      if (method === "Runtime.executionContextsCleared") contexts = [];
    });
    const call = (method, params) => send(method, params, sessionId);
    await call("Runtime.enable");
    await call("Page.enable");
    await call("Emulation.setFocusEmulationEnabled", { enabled: true });
    // Tabs of one headless browser are not all the same size by themselves.
    await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    // Nor does it matter whether this machine asks for less motion, as a server without a screen does.
    await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    if (early) await call("Page.addScriptToEvaluateOnNewDocument", { source: early });
    await call("Page.navigate", { url });

    async function run(expression, contextId) {
      const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, contextId, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }
    // In the design: the newest context of a frame that is not the page itself.
    const inDesign = (expression) => run(expression, contexts.findLast(({ auxData }) => auxData.frameId !== targetId)?.id ?? -1);

    async function until(expression, evaluate = run) {
      const end = Date.now() + WAIT_MS;
      let last;
      while (Date.now() < end) {
        // A frame being replaced has no context for a moment, which is a "not yet" like any other.
        last = await evaluate(expression).catch((error) => error);
        if (last && !(last instanceof Error)) return last;
        await sleep(50);
      }
      throw new Error(`never came true: ${expression} (last: ${last})`);
    }

    const mouse = (type, x, y) => call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
    async function click(x, y) {
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await mouse(type, x, y);
    }
    const picture = async (x, y, width, height) => (await call("Page.captureScreenshot", { clip: { x, y, width, height, scale: 1 } })).data;
    return { run, picture, inDesign, until, untilInDesign: (expression) => until(expression, inDesign), mouse, click, close: () => send("Target.closeTarget", { targetId }) };
  }

  // Asked, then killed, then left alone: a browser that does not end must not hold up the whole run.
  async function close() {
    const gone = child.exitCode === null && child.signalCode === null ? once(child, "exit") : Promise.resolve();
    for (const signal of ["SIGTERM", "SIGKILL"]) {
      child.kill(signal);
      const limit = new AbortController();
      await Promise.race([gone, sleep(KILL_MS, null, { signal: limit.signal }).catch(() => {})]);
      limit.abort();
    }
    for (const pipe of [child.stdio[3], child.stdio[4]]) pipe.destroy();
    child.unref();
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Still held by the browser's last processes; a temp folder left behind is no reason to fail a test.
    }
  }

  return { open, close };
}
