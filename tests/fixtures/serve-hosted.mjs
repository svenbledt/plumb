// Puts the stand-in for a hosted preview (cloudflare.mjs) behind an address on this machine, for a browser or a command.
import { once } from "node:events";
import { createServer } from "node:http";

export async function serveHosted(site) {
  const asked = [];
  const served = { mode: "up", asked };
  const server = createServer(async (req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const mode = served.isUp?.() === false ? "removed" : served.mode;
    if (mode === "offline") return void req.socket.destroy();
    // What Cloudflare answers for a Worker that was deleted.
    if (mode === "removed") return void res.writeHead(404, { "Content-Type": "text/plain" }).end("error code: 1042");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
    const answer = await site.fetch(req.url, { method: req.method, headers: req.headers, body });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  served.url = `http://127.0.0.1:${server.address().port}`;
  served.close = () => new Promise((done) => (server.close(done), server.closeAllConnections()));
  return served;
}
