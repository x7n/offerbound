import { chatRequest } from "../floating/protocol.ts";
import { checkRequest } from "../resume/checks.ts";
import { rewriteRequest } from "../resume/rewrite.ts";
import { homedir } from "node:os";
import { join } from "node:path";
import { monitoring } from "./watches.ts";
import { identity, syncRequest } from "../watches.ts";
import { usageLedger } from "./usage.ts";
// Only this explicitly started loopback server imports the CLI adapters.
import { createServer } from "node:http";
import next from "next";
import { coaching } from "../coaching.ts";
import { request } from "../agents.ts";
import { fitRequest } from "../resume/fit.ts";
import { resumeRequest } from "../resume/protocol.ts";
import { scanRequest } from "../resume/scan.ts";
import { run } from "./runtime.ts";

const hostname = "127.0.0.1";
const port = Number(process.env.PORT ?? 3921);
const host = hostname + ":" + port;
const app = next({ hostname, port, dev: false });
await app.prepare();
const handle = app.getRequestHandler();
const shutdown = new AbortController();
let active: ReturnType<typeof run> | undefined;
let monitor: ReturnType<typeof monitoring> | undefined;
let timer: NodeJS.Timeout | undefined;
let ledger: ReturnType<typeof usageLedger> | undefined;
let usageGeneration = 0;
function recordUsage(...entry: Parameters<ReturnType<typeof usageLedger>["record"]>) {
  try {
    ledger?.record(...entry);
  } catch {
    console.error("Could not record agent usage.");
  }
}
const server = createServer(async (req, res) => {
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
  const chat = req.url === "/local-chat";
  const resume = req.url === "/local-resume";
  const watches = req.url === "/local-watches";
  const usage = req.url === "/local-usage";
  const history = process.env.NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST === "1" &&
    req.url === "/local-migration-history";
  if (!chat && !watches && !resume && !usage && !history && req.url !== "/local-assessment")
    return handle(req, res);
  res.setHeader("Cache-Control", "no-store");
  if (
    (req.method !== "POST" && !(usage && req.method === "DELETE")) ||
    headers.origin !== "http://" + host ||
    headers["sec-fetch-site"] !== "same-origin" ||
    headers["content-type"] !== "application/json"
  ) {
    res.writeHead(403).end();
    return;
  }
  if (usage) {
    try {
      if (!ledger || shutdown.signal.aborted) throw Error();
      if (req.method === "DELETE") {
        ledger.clear();
        usageGeneration++;
      }
      const body = JSON.stringify(ledger.read());
      res.writeHead(200, { "Content-Type": "application/json" }).end(body);
    } catch {
      res.writeHead(503).end();
    }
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
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (history) {
      const token = identity.shape.token.nullable().parse(data);
      if (!monitor || !ledger || shutdown.signal.aborted) return res.writeHead(503).end();
      try {
        // Both reads run in the same turn as the writers that own these databases.
        const snapshot = { status: "available", reports: monitor.history(token), usage: ledger.read() };
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(snapshot));
      } catch {
        res.writeHead(503).end();
      }
      return;
    }
    if (watches) {
      if (!monitor || shutdown.signal.aborted) return res.writeHead(503).end();
      if (data === null) return res.writeHead(204).end();
      const config = syncRequest.parse(data);
      try {
        const reports = monitor.sync(config);
        if (!reports)
          return res
            .writeHead(409, {
              "Watch-Revision": monitor.revision(config.token),
            })
            .end();
        return res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(reports));
      } catch {
        return res.writeHead(503).end();
      }
    }
    input = (
      chat ? chatRequest : resume
        ? resumeRequest.or(checkRequest).or(scanRequest).or(fitRequest).or(rewriteRequest)
        : request.or(coaching)
    ).parse(data);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (shutdown.signal.aborted) return res.writeHead(503).end();
  if (active) return res.writeHead(429).end();
  if (res.destroyed) return;
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  const streaming =
    (resume || ("coach" in input && (input.coach.kind === "design" || input.coach.kind === "process"))) &&
    headers.accept === "application/x-ndjson";
  if (streaming) res.writeHead(200, { "Content-Type": "application/x-ndjson" });
  function emit(event: unknown) {
    if (
      !controller.signal.aborted &&
      !res.write(JSON.stringify(event) + "\n") &&
      res.writableLength > 1048576
    )
      controller.abort();
  }
  const started = Date.now();
  const generation = usageGeneration;
  let counts: Awaited<ReturnType<typeof run>>["usage"] | undefined;
  try {
    active = run(
      input,
      AbortSignal.any([
        shutdown.signal,
        controller.signal,
        AbortSignal.timeout(90000),
      ]),
      streaming ? emit : undefined,
    );
    const result = await active;
    counts = result.usage;
    if (streaming) {
      emit(
        "feedback" in result
          ? { type: "complete", data: result }
          : { type: "failed", usage: result.usage, ...("cause" in result && { cause: result.cause }) },
      );
      res.end();
      return;
    }
    res
      .writeHead("feedback" in result ? 200 : 502, {
        "Content-Type": "application/json",
      })
      .end(JSON.stringify(result));
  } catch {
    if (streaming) res.end();
    else res.writeHead(502).end();
  } finally {
    // Clearing history also discards requests that were still running at the time.
    if (generation === usageGeneration) recordUsage(input, started, counts);
    active = undefined;
  }
}).listen(port, hostname, () => {
  try {
    monitor = monitoring(join(homedir(), ".offerbound", String(port)));
    timer = setInterval(() => {
      monitor
        ?.tick()
        .catch(() => console.error("Could not commit opening check."));
    }, 2000);
  } catch {
    console.error("Local opening watches unavailable.");
  }
  try {
    ledger = usageLedger(join(homedir(), ".offerbound", String(port)));
  } catch {
    console.error("Agent usage log unavailable.");
  }
  console.log("Offerbound local agents at http://" + host);
});

async function stop() {
  if (shutdown.signal.aborted) return;
  server.close();
  clearInterval(timer);
  monitor?.close();
  shutdown.abort();
  server.closeAllConnections();
  // run settles only after the child closes and its temporary directory is removed.
  await active?.catch(() => undefined);
  await app.close();
  ledger?.close();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
