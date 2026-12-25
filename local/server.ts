// Only this explicitly started loopback server imports the CLI adapters.
import { createServer } from "node:http";
import next from "next";
import { request } from "../agents.ts";
import { run } from "./runtime.ts";

const hostname = "127.0.0.1";
const port = Number(process.env.PORT ?? 3921);
const host = hostname + ":" + port;
const app = next({ hostname, port, dev: false });
await app.prepare();
const handle = app.getRequestHandler();
let busy = false;
createServer(async (req, res) => {
  const headers = req.headers;
  if (
    headers.host !== host ||
    req.socket.remoteAddress !== hostname ||
    Object.keys(headers).some(
      (k) => k === "forwarded" || k.startsWith("x-forwarded-"),
    )
  ) {
    res.writeHead(403).end();
    return;
  }
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
  if (req.url !== "/local-assessment") return handle(req, res);
  res.setHeader("Cache-Control", "no-store");
  if (
    req.method !== "POST" ||
    headers.origin !== "http://" + host ||
    headers["sec-fetch-site"] !== "same-origin" ||
    headers["content-type"] !== "application/json"
  ) {
    res.writeHead(403).end();
    return;
  }
  let input;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) throw Error();
      chunks.push(chunk);
    }
    input = request.parse(JSON.parse(Buffer.concat(chunks).toString()));
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (busy) return res.writeHead(429).end();
  if (res.destroyed) return;
  busy = true;
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  try {
    const result = await run(
      input,
      AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
    );
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(result));
  } catch {
    res.writeHead(502).end();
  } finally {
    busy = false;
  }
}).listen(port, hostname, () =>
  console.log("Offerbound local agents at http://" + host),
);
