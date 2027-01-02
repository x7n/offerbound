import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";
import type { Plan } from "../plan";
import { monitoring, readBoard } from "../local/watches";
import { boardFromUrl, postingLink, source } from "../greenhouse";
import { syncBody, syncRequest, type Sync } from "../watches";

const roles = [
  "Platform Engineer",
  "Staff Platform Engineer",
  "Senior Backend Engineer",
].map((title) => ({ id: crypto.randomUUID(), title }));
const config: Sync = {
  revision: 1,
  previous: 0,
  token: crypto.randomUUID(),
  watches: [
    {
      board: "harbor",
      id: crypto.randomUUID(),
      cadence: "Daily",
      paused: false,
      roles,
      excluded: [],
    },
  ],
};
const jobs = [roles[1].title, roles[2].title, "Frontend Engineer"].map(
  (title, index) => ({
    title,
    source: source("harbor", index + 1),
  }),
);
const day = 86400000;

test("a stale predecessor cannot resume or recreate a withdrawn watch", async ({}, info) => {
  const db = monitoring(info.outputPath("db"), () => day, async () => jobs);
  const watch = config.watches[0];
  for (const watches of [[], [{ ...watch, paused: true }]]) {
    const initial = { ...config, token: crypto.randomUUID() };
    db.sync(initial);
    const withdrawn = { ...initial, revision: 2, previous: 1, watches };
    const before = db.sync(withdrawn);
    const consent = [{ id: watch.id, board: watch.board, paused: false }];
    const compact = { token: initial.token, revision: 2, previous: 1, consent };
    expect(db.sync(compact)).toBeUndefined();
    expect(db.sync({ ...compact, revision: 3 })).toBeUndefined();
    expect(db.sync({ ...initial, revision: 3, previous: 1 })).toBeUndefined();
    expect(db.sync(withdrawn)).toEqual(before);
    const resumed = db.sync({ ...initial, revision: 4, previous: 2 });
    expect(resumed?.[0].next).toBe(watches.length ? day * 2 : day);
  }
  db.close();
});

test("hosted board URLs preserve board names and exclude posting links and queries", () => {
  expect(boardFromUrl(" https://boards.greenhouse.io/Harbor_1/ ")).toBe("Harbor_1");
  expect(boardFromUrl("https://job-boards.greenhouse.io/harbor-labs")).toBe("harbor-labs");
  for (const url of [
    "http://boards.greenhouse.io/harbor",
    "https://example.test/harbor",
    "https://boards.greenhouse.io/harbor/jobs/123",
    "https://job-boards.greenhouse.io/harbor?ref=private",
  ]) expect(boardFromUrl(url)).toBeUndefined();
});

test("watch roles reject private fields and links share the hosted identity", () => {
  const watch = config.watches[0];
  const role = { ...roles[0], title: "  Platform Engineer  " };
  const request = { ...config, watches: [{ ...watch, roles: [role] }] };
  const parsed = syncRequest.parse(request);
  expect("watches" in parsed && parsed.watches[0].roles).toEqual([roles[0]]);
  for (const extra of [{ location: "Boston" }, { level: "Staff" }, { title: " " }])
    expect(syncRequest.safeParse({
      ...config, watches: [{ ...watch, roles: [{ ...role, ...extra }] }],
    }).success).toBe(false);
  expect(postingLink("https://boards.greenhouse.io/harbor/jobs/12?ref=job")?.source)
    .toBe("https://job-boards.greenhouse.io/harbor/jobs/12");
});

test("watch settings accept only the advertised check intervals", async ({}, info) => {
  const db = monitoring(info.outputPath("db"), () => day, async () => []);
  for (const [cadence, hours] of [
    ["Every 6 hours", 6],
    ["Daily", 24],
    ["Weekly", 168],
  ] as const) {
    const request = syncRequest.parse({
      ...config,
      token: crypto.randomUUID(),
      watches: [{ ...config.watches[0], cadence }],
    });
    db.sync(request);
    await db.tick();
    expect(db.sync(request)?.[0].next).toBe(day + hours * 3600000);
  }
  expect(syncRequest.safeParse({
    ...config,
    watches: [{ ...config.watches[0], cadence: "Hourly" }],
  }).success).toBe(false);
  db.close();
});

test("overdue boards run before a newer retry across tenants", async ({}, info) => {
  let now = day;
  const reads: string[] = [];
  const db = monitoring(info.outputPath("db"), () => now, async (board) => {
    reads.push(board);
    throw Error("Board timeout");
  });
  const watch = (board: string) => ({
    ...config.watches[0],
    id: crypto.randomUUID(),
    board,
  });
  db.sync({
    ...config,
    watches: [{ ...watch("paused"), paused: true }, watch("first"), watch("last")],
  });
  await db.tick();
  now += 1000;
  db.sync({ ...config, token: crypto.randomUUID(), watches: [watch("other")] });
  now += 15 * 60000;
  await db.tick();
  await db.tick();
  await db.tick();
  expect(reads).toEqual(["first", "last", "other", "first"]);
  db.close();
});

test("one due read, edits, failures, recovery, stale revisions and restart", async ({}, info) => {
  let now = day;
  let calls = 0;
  let fail = false;
  const open = () =>
    monitoring(
      info.outputPath("db"),
      () => now,
      async () => {
        calls++;
        if (fail) throw Error();
        return [...jobs, ...jobs];
      },
    );
  let db = open();
  const request = structuredClone(config);
  const status = () => db.sync(request)![0];
  expect(status().next).toBe(day);
  await Promise.all([db.tick(), db.tick()]);
  expect(calls).toBe(1);
  expect(status().matches).toHaveLength(2);
  expect(status().matches[0].roles).toEqual(roles.slice(0, 2).map((r) => r.id));
  expect(
    db.sync({ ...request, token: crypto.randomUUID(), watches: [] }),
  ).toEqual([]);
  db.close();
  now += day * 7;
  db = open();
  await db.tick();
  await db.tick();
  expect(calls).toBe(2);
  expect(status()).toMatchObject({
    outcome: "empty",
    next: now + day,
    success: now,
  });
  request.previous = request.revision++;
  request.watches[0].roles.push({ id: crypto.randomUUID(), title: "Frontend" });
  request.watches[0].excluded.push(1);
  expect(status().next).toBe(now + day);
  expect(db.sync(config)).toBeUndefined();
  fail = true;
  now += day;
  await db.tick();
  expect(status()).toMatchObject({
    outcome: "failed",
    attempt: now,
    success: now - day,
    next: now + 900000,
  });
  expect(status().matches).toHaveLength(1);
  fail = false;
  now += 900000;
  await db.tick();
  expect(status().matches.map((m) => m.source)).toEqual(
    jobs.slice(1).map((j) => j.source),
  );
  request.previous = request.revision++;
  request.watches[0].paused = true;
  expect(status().next).toBeNull();
  now += day * 10;
  await db.tick();
  expect(calls).toBe(4);
  request.previous = request.revision++;
  request.watches[0].paused = false;
  expect(status().next).toBe(now + day);
  now += day;
  const late = db.tick();
  request.previous = request.revision++;
  request.watches[0].roles = [];
  expect(status().matches).toEqual([]);
  await late;
  expect(status().next).toBeNull();
  expect(status().matches).toEqual([]);
  db.close();
});

test("a fresh board replaces stale titles and closed listings using the latest follows", async ({}, info) => {
  let now = day;
  let board = jobs;
  const db = monitoring(
    info.outputPath("db"),
    () => now,
    async () => board,
  );
  const request = structuredClone(config);
  db.sync(request);
  await db.tick();
  now += day;
  board = [{ ...jobs[0], title: "Staff Platform Engineer, Data" }, jobs[2]];
  const reading = db.tick();
  request.previous = request.revision++;
  request.watches[0].roles.push({
    id: crypto.randomUUID(),
    title: "Frontend Engineer",
  });
  db.sync(request);
  await reading;
  expect(db.sync(request)?.[0].matches.map((m) => m.title)).toEqual(
    board.map((j) => j.title),
  );
  now += day;
  const paused = db.tick();
  request.previous = request.revision++;
  request.watches[0].paused = true;
  db.sync(request);
  await paused;
  const [history] = db.history(request.token);
  expect(history).toMatchObject({ success: now - day, matches: board });
  expect(history).not.toHaveProperty("attempt");
  expect(history).not.toHaveProperty("outcome");
  expect(db.sync(request)?.[0]).toMatchObject({
    next: null,
    success: now - day,
  });
  db.close();
});

test("failed completion writes expose the durable retry and retain matches", async ({}, info) => {
  let now = day;
  const directory = info.outputPath("db");
  const db = monitoring(directory, () => now, async () => jobs);
  db.sync(config);
  await db.tick();
  now += day;
  const reading = db.tick();
  expect(db.sync(config)?.[0].outcome).toBe("checking");
  const [history] = db.history(config.token);
  expect(history).toMatchObject({ success: day, matches: jobs.slice(0, 2) });
  expect(history).not.toHaveProperty("attempt");
  expect(history).not.toHaveProperty("outcome");
  const connection = new DatabaseSync(join(directory, "watches.sqlite"));
  connection.exec(`CREATE TRIGGER reject_write BEFORE INSERT ON tenants
    BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  await expect(reading).rejects.toThrow("disk full");
  expect(db.sync(config)?.[0]).toMatchObject({
    outcome: "failed",
    attempt: now,
    success: day,
    next: now + 900000,
    matches: jobs.slice(0, 2),
  });
  connection.exec("DROP TRIGGER reject_write");
  connection.close();
  now += 900000;
  await db.tick();
  expect(db.sync(config)?.[0]).toMatchObject({ success: now, next: now + day });
  db.close();
});

test("oversized changes preserve history and only withdraw consent", async ({}, info) => {
  const db = monitoring(
    info.outputPath("db"),
    () => day,
    async () => jobs,
  );
  const other = { ...config.watches[0], id: crypto.randomUUID() };
  const request = { ...config, watches: [...config.watches, other] };
  db.sync(request);
  await db.tick();
  await db.tick();
  const before = db.sync(request)!;
  const plan: Plan = {
    companies: [
      {
        id: config.watches[0].id,
        name: "Harbor",
        monitor: { board: "harbor", cadence: "Daily", paused: true },
        roles: Array.from({ length: 500 }, () => ({
          title: "界".repeat(100),
          watch: true,
          id: crypto.randomUUID(),
          location: "",
          level: "",
        })),
      },
    ],
    monitor: { token: config.token, revision: 2, previous: 1, dismissed: [] },
    selected: null,
    tests: [],
    attempts: [],
    connections: [],
  };
  plan.companies.push({
    ...plan.companies[0],
    id: other.id,
    monitor: { board: "harbor", cadence: "Weekly", paused: false },
  });
  function largeRequest() {
    const { body, oversized } = syncBody(plan);
    expect(oversized).toBe(true);
    expect(Buffer.byteLength(body)).toBeLessThan(65536);
    return syncRequest.parse(JSON.parse(body));
  }
  const pause = largeRequest();
  expect(db.sync({ ...pause, revision: request.revision })).toBeUndefined();
  expect(db.sync(request)).toEqual(before);
  expect(db.sync(pause)).toEqual([]);
  expect(db.sync(pause)).toEqual([]);
  const paused = { ...config.watches[0], paused: true };
  expect(db.sync({ ...request, revision: 2, watches: [paused, other] })).toEqual([
    { ...before[0], next: null },
    before[1],
  ]);
  plan.companies[1].monitor!.paused = true;
  expect(db.sync(largeRequest())).toBeUndefined();
  plan.companies[1].monitor!.paused = false;
  plan.companies[1].monitor!.board = "replacement";
  expect(db.sync(largeRequest())).toBeUndefined();
  plan.companies[1].monitor!.board = "harbor";
  plan.companies.shift();
  expect(db.sync(largeRequest())).toBeUndefined();
  plan.monitor!.previous = plan.monitor!.revision++;
  const removal = largeRequest();
  expect(db.sync(removal)).toEqual([]);
  expect(db.sync(removal)).toEqual([]);
  expect(db.sync({ ...request, revision: 3, watches: [other] })).toEqual([before[1]]);
  expect(db.sync(request)).toBeUndefined();
  db.close();
});

test("interrupted claim retries once and deleted watches cannot be resurrected", async ({}, info) => {
  let now = day;
  const open = () =>
    monitoring(
      info.outputPath("db"),
      () => now,
      async () => jobs,
    );
  let db = open();
  db.sync(config);
  const first = db.tick();
  db.close();
  await first;
  db = open();
  expect(db.history(config.token)).toMatchObject([{ outcome: "failed", attempt: day }]);
  expect(db.sync(config)?.[0]).toMatchObject({
    outcome: "failed",
    next: day + 900000,
  });
  now += day;
  const retry = db.tick();
  db.sync({ ...config, previous: 1, revision: 2, watches: [] });
  await retry;
  expect(db.sync(config)).toBeUndefined();
  expect(db.sync({ ...config, previous: 1, revision: 2, watches: [] })).toEqual([]);
  db.close();
});

test("board responses require canonical identity and complete JSON", async () => {
  const original = global.fetch;
  try {
    for (const absolute_url of [
      "https://example.org",
      source("other", 1),
      source("harbor", 2),
    ]) {
      global.fetch = async () =>
        Response.json({ jobs: [{ title: "Role", id: 1, absolute_url }] });
      await expect(readBoard("harbor")).rejects.toThrow();
    }
    global.fetch = async () => Response.json({ jobs: [], meta: { total: 1 } });
    await expect(readBoard("harbor")).rejects.toThrow();
  } finally {
    global.fetch = original;
  }
});

test("loopback watch runs with browser closed, survives restart and saves into the existing plan", async ({
  browser,
  request,
}, info) => {
  const home = info.outputPath("private");
  const port = String(18940 + info.workerIndex);
  const origin = "http://127.0.0.1:" + port;
  const fixture = info.outputPath("board.mjs");
  const log = info.outputPath("reads");
  const advance = info.outputPath("next-day");
  const initialTime = Date.now();
  const postings = jobs.map((j, i) => ({
    id: i + 1,
    title: i === 2 ? "Senior Backend Engineer II" : j.title,
    absolute_url: j.source,
  }));
  await writeFile(
    fixture,
    `
    import { appendFileSync, existsSync } from "node:fs";
    const advanced = () => existsSync(${JSON.stringify(advance)});
    Date.now = () => ${initialTime} + (advanced() ? ${day} : 0);
    const original = global.fetch;
    global.fetch = async (url, init) => {
      if (!String(url).includes("greenhouse.io")) return original(url, init);
      appendFileSync(${JSON.stringify(log)}, JSON.stringify([url, init.credentials, init.redirect]) + "\\n");
      return Response.json({ jobs: advanced() ? ${JSON.stringify(postings)} : [] });
    };
  `,
  );
  async function start() {
    const server = spawn(
      process.execPath,
      ["--experimental-strip-types", "--import", fixture, "local/server.ts"],
      {
        env: {
          HOME: home,
          PORT: port,
          NODE_ENV: "production",
          NEXT_TELEMETRY_DISABLED: "1",
        },
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    const closed = once(server, "close");
    for await (const line of createInterface({ input: server.stdout })) {
      if (line.endsWith(origin))
        return async () => {
          server.kill();
          await closed;
        };
    }
    throw Error("Server did not start");
  }
  let stop = await start();
  try {
    const endpoint = origin + "/local-watches";
    const headers = { origin, "sec-fetch-site": "same-origin" };
    for (const extra of [
      { origin: "https://example.org" },
      { "x-forwarded-host": "localhost" },
      { "sec-fetch-site": "cross-site" },
    ] as Record<string, string>[]) {
      expect(
        (
          await request.post(endpoint, {
            headers: { ...headers, ...extra },
            data: config,
          })
        ).status(),
      ).toBe(403);
    }
    expect(
      (
        await request.post(endpoint, {
          headers,
          data: { ...config, resume: "private" },
        })
      ).status(),
    ).toBe(400);
    const firstContext = await browser.newContext();
    const page = await firstContext.newPage();
    const company = {
      id: crypto.randomUUID(),
      name: "Harbor Labs",
      roles: roles.map((r) => ({
        ...r,
        level: "private-level",
        location: "",
        watch: true,
      })),
    };
    await page.goto(origin);
    await page.evaluate(
      (c) =>
        localStorage.setItem(
          "offerbound.plan.v2",
          JSON.stringify({ companies: [c], attempts: [], selected: c.id }),
        ),
      company,
    );
    const url = origin + "/targets?company=" + company.id + "&view=Openings";
    await page.goto(url);
    await page
      .getByLabel("Official Greenhouse board URL")
      .fill("https://job-boards.greenhouse.io/harbor");
    const startButton = page.getByRole("button", { name: "Start watch" });
    await page.evaluate(() => {
      Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    });
    await startButton.click();
    await expect(page.getByText(/Could not coordinate the first watch/)).toBeVisible();
    await page.evaluate(() => Reflect.deleteProperty(navigator, "locks"));
    const second = await firstContext.newPage();
    await second.goto(url);
    await second.getByLabel("Official Greenhouse board URL").fill(
      "https://job-boards.greenhouse.io/harbor",
    );
    const tokens = new Set<string>();
    firstContext.on("request", (r) => {
      if (r.url() === endpoint && r.postDataJSON()?.token)
        tokens.add(r.postDataJSON().token);
    });
    const holder = await firstContext.newPage();
    await holder.goto(origin);
    await holder.evaluate(() => new Promise<void>((held) => {
      void navigator.locks.request("offerbound.first-watch", () =>
        new Promise<void>((release) => {
          window.addEventListener("release", () => release(), { once: true });
          held();
        }),
      );
    }));
    await Promise.all([
      startButton.click(),
      second.getByRole("button", { name: "Start watch" }).click(),
    ]);
    await expect.poll(() => holder.evaluate(async () =>
      (await navigator.locks.query()).pending?.filter(
        (lock) => lock.name === "offerbound.first-watch",
      ).length,
    )).toBe(2);
    const synced = page.waitForResponse(
      (r) => r.url() === endpoint && r.status() === 200,
    );
    await holder.evaluate(() => window.dispatchEvent(new Event("release")));
    const payload = (await synced).request().postData()!;
    await expect(second.getByRole("button", { name: "Pause watch" })).toBeVisible();
    expect([...tokens]).toEqual([JSON.parse(payload).token]);
    expect(payload).not.toContain("private-level");
    expect(payload).not.toContain(company.name);
    const initial = JSON.parse(payload);
    const status = async () => {
      const response = await request.post(endpoint, { headers, data: initial });
      return (await response.json())[0];
    };
    await expect.poll(status).toMatchObject({
      success: initialTime,
      next: initialTime + day,
      matches: [],
    });
    const storageState = await page.context().storageState();
    await page.context().close();
    await writeFile(advance, "");
    await expect.poll(async () =>
      (await readFile(log, "utf8")).trim().split("\n").length,
    ).toBe(2);
    await expect.poll(status).toMatchObject({
      attempt: initialTime + day,
      success: initialTime + day,
      next: initialTime + 2 * day,
      outcome: "found",
    });
    await stop();
    stop = await start();
    for (const key of [null, crypto.randomUUID()]) {
      const isolated = await browser.newContext({ storageState });
      const tab = await isolated.newPage();
      const requests: string[] = [];
      tab.on("request", (r) => {
        if (r.url() === endpoint) requests.push(r.url());
      });
      await tab.addInitScript((value) => {
        const name = "offerbound.watch.tenant";
        if (value === null) localStorage.removeItem(name);
        else localStorage.setItem(name, value);
      }, key);
      await tab.goto(url);
      await expect(tab.getByText(/watch key is missing or does not match/)).toBeVisible();
      await expect(tab.getByText(/Local service unavailable/)).toHaveCount(0);
      expect(requests).toEqual([]);
      expect(await tab.evaluate(() => localStorage.getItem("offerbound.watch.tenant"))).toBe(key);
      await isolated.close();
    }
    const limited = await browser.newContext({ storageState });
    const quota = await limited.newPage();
    await quota.clock.install();
    await quota.addInitScript(() => {
      localStorage.removeItem("offerbound.watch.acknowledged");
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "offerbound.watch.acknowledged")
          throw new DOMException("Storage full", "QuotaExceededError");
        write.call(this, key, value);
      };
    });
    await quota.goto(origin + "/openings");
    await expect(quota.getByText(/could not save the confirmation/)).toBeVisible();
    await expect(quota.getByRole("heading", { name: "Harbor Labs · Watching" })).toBeVisible();
    await expect(quota.getByText(/Title matches all words in/)).toHaveCount(3);
    await expect(quota.getByText(/Local service unavailable/)).toHaveCount(0);
    await quota.route(endpoint, (route) => route.abort());
    await quota.clock.fastForward(5000);
    await expect(quota.getByText(/Local service unavailable/)).toBeVisible();
    await expect(quota.getByText(/Changes are pending/)).toHaveCount(0);
    await expect(quota.getByText(/Title matches all words in/)).toHaveCount(0);
    await quota.unroute(endpoint);
    await quota.goto(url);
    await expect(quota.getByText(/could not save the confirmation/)).toBeVisible();
    const pausedReport = { id: company.id, next: null, matches: [] };
    await quota.route(endpoint, (route) => route.fulfill({ json: [pausedReport] }));
    const pauseRequest = quota.waitForRequest(endpoint);
    await quota.getByRole("button", { name: "Pause watch" }).click();
    expect((await pauseRequest).postDataJSON()).toMatchObject({
      token: initial.token,
      previous: initial.revision,
      watches: [{ paused: true }],
    });
    await expect(quota.getByText(/Next due · Paused/)).toBeVisible();
    await expect(quota.getByText(/Waiting for the next check/)).toHaveCount(0);
    await quota.route(endpoint, (route) => route.fulfill({
      json: [{ ...pausedReport, outcome: "failed", attempt: initialTime }],
    }));
    await quota.clock.fastForward(5000);
    await expect(quota.getByText(/Check failed. Previous matches kept/)).toBeVisible();
    await expect(quota.getByText(/next due time for retries/)).toHaveCount(0);
    const deleteRequest = quota.waitForRequest(endpoint);
    await quota.getByRole("button", { name: "Delete watch" }).click();
    expect((await deleteRequest).postDataJSON()).toMatchObject({
      previous: initial.revision + 1,
      watches: [],
    });
    await limited.close();
    const context = await browser.newContext({
      storageState,
      viewport: info.project.use.viewport,
      colorScheme: info.project.use.colorScheme,
    });
    const next = await context.newPage();
    let release!: () => void;
    let pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await next.route("https://boards-api.greenhouse.io/**", async (route) => {
      await pending;
      await route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: {
          ...postings[0],
          title: "Staff Platform Engineer, Data",
          company_name: company.name,
          content: "Build platforms.",
        },
      });
    });
    await next.goto(url);
    await expect(
      next.getByText("New matches found at the last check."),
    ).toBeVisible();
    await expect(next.getByText(/Title matches all words in/)).toHaveCount(3);
    expect(
      await next.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await next.screenshot({
      path: info.outputPath("company-matches.png"),
      fullPage: true,
    });
    const editor = await next.context().newPage();
    await editor.goto(origin);
    await next.getByLabel("Save under").selectOption(roles[1].id);
    await next.getByRole("button", { name: "Save match" }).first().click();
    const dismiss = next.getByRole("button", { name: "Dismiss", exact: true });
    await dismiss.last().click();
    await expect(dismiss).toHaveCount(2);
    await expect(next.getByLabel("Save under")).toHaveValue(roles[1].id);
    await expect(next.getByLabel("Save under")).toBeDisabled();
    await expect(next.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await expect(dismiss.first()).toBeDisabled();
    await editor.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].roles[1].location = "Boston";
      localStorage.setItem(key, JSON.stringify(plan));
    });
    release();
    await expect(next.getByText(/The watch changed/)).toBeVisible();
    await expect(next.getByRole("button", { name: "Save match" })).toHaveCount(2);
    await editor.close();
    pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await next.getByRole("button", { name: "Save match" }).first().click();
    await next.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key !== "offerbound.plan.v2") return write.call(this, key, value);
        Storage.prototype.setItem = write;
        throw new DOMException("Storage full", "QuotaExceededError");
      };
    });
    await dismiss.last().click();
    const failure = next.getByText(/Could not save. Check browser storage/);
    await expect(failure).toBeVisible();
    await next.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.selected = null;
      localStorage.setItem(key, JSON.stringify(plan));
    });
    release();
    await expect(next.getByText("Saving…")).toHaveCount(0);
    await expect(next.getByRole("button", { name: "Save match" })).toHaveCount(
      1,
    );
    await expect(next.getByText(/The watch changed/)).toHaveCount(0);
    await expect(failure).toBeVisible();
    await next.getByRole("link", { name: "All openings" }).click();
    await expect(next).toHaveURL(origin + "/openings");
    await expect(failure).toBeVisible();
    const competingEdit = await next.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].roles[0].location = "Seattle";
      const newer = JSON.stringify(plan);
      const stringify = JSON.stringify;
      JSON.stringify = new Proxy(stringify, {
        apply(target, receiver, args) {
          const serialized = Reflect.apply(target, receiver, args);
          if (
            args[0]?.companies &&
            args[0]?.monitor?.dismissed.length > plan.monitor.dismissed.length
          ) {
            JSON.stringify = stringify;
            localStorage.setItem(key, newer);
          }
          return serialized;
        },
      });
      return newer;
    });
    await dismiss.click();
    expect(
      await next.evaluate(() => localStorage.getItem("offerbound.plan.v2")),
    ).toBe(competingEdit);
    await next.evaluate(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: "offerbound.plan.v2",
        storageArea: localStorage,
      }));
    });
    await expect(failure).toBeVisible();
    await dismiss.click();
    await expect(failure).toHaveCount(0);
    await expect(
      next.getByText("New matches found at the last check."),
    ).toBeVisible();
    await next.goto(url);
    const watchControls = next.locator(".watch-toggle");
    const state = watchControls.getByRole("status");
    await expect(state).toHaveText("Watch active");
    const follows = next.getByRole("checkbox", { name: /^Role:/ });
    await next.route(endpoint, (route) => route.abort());
    for (const view of [origin + "/openings", url]) {
      await next.goto(view);
      await expect(next.getByText(/Local service unavailable/)).toBeVisible();
      await expect(next.getByText(/Changes are pending/)).toHaveCount(0);
    }
    await expect(state).toHaveText("Watch unconfirmed");
    for (const follow of await follows.all()) await follow.uncheck();
    await expect(next.getByText(/Changes are pending/)).toBeVisible();
    await expect(next.getByText("No roles selected.")).toBeVisible();
    await expect(next.getByText(/Paused/)).toHaveCount(0);
    await next.goto(origin + "/openings");
    await expect(next.getByText(/Changes are pending/)).toBeVisible();
    await next.unroute(endpoint);
    await next.goto(url);
    await expect(next.getByText(/Select a role to restart checks/)).toBeVisible();
    await next.getByRole("button", { name: "Pause watch" }).click();
    await expect(next.getByText(/Select a role and resume the watch/)).toBeVisible();
    await follows.first().check();
    await expect(next.getByText(/Next due · Paused/)).toBeVisible();
    const toggle = watchControls.getByRole("button");
    async function checkWatch(label: string) {
      await expect(state).toHaveText(label);
      await expect(next.locator(".watch-report").getByRole("heading", { level: 2 })).toHaveText("Harbor Labs");
      await expect(toggle).toBeFocused();
      for (const control of [toggle, state]) {
        await expect(control).toHaveCSS("font-size", "13px");
        await expect(control).toHaveCSS("line-height", "18px");
        await expect(control).toHaveCSS("height", "36px");
        await expect(control).toHaveCSS("padding-block", "7px");
      }
      const group = (await watchControls.boundingBox())!;
      const status = (await state.boundingBox())!;
      const button = (await toggle.boundingBox())!;
      const gap = 7;
      if (status.width + gap + button.width <= group.width) {
        expect(button.y).toBe(status.y);
        expect(button.x).toBeGreaterThanOrEqual(status.x + status.width);
      } else {
        expect(button.x).toBe(status.x);
        expect(button.y).toBeGreaterThanOrEqual(status.y + status.height);
      }
    }
    await expect(toggle).toHaveText("Resume watch");
    await toggle.press("Enter");
    await checkWatch("Watch active");
    const pauseSync = next.waitForRequest(
      (r) => r.url() === endpoint && r.postDataJSON()?.watches?.[0]?.paused,
    );
    await toggle.press("Space");
    await checkWatch("Watch paused");
    await expect(next.getByText(/Next due · Paused/)).toBeVisible();
    await next.route(endpoint, (route) => route.abort());
    await next.reload();
    await expect(next.getByText(/Local service unavailable/)).toBeVisible();
    await expect(next.getByText(/Changes are pending/)).toHaveCount(0);
    await expect(state).toHaveText("Watch unconfirmed");
    await next.unroute(endpoint);
    await next.reload();
    await expect(
      next.getByRole("button", { name: "Resume watch" }),
    ).toBeVisible();
    await expect(next.getByRole("button", { name: "Save match" })).toHaveCount(
      0,
    );
    await next.screenshot({
      path: info.outputPath("company.png"),
      fullPage: true,
    });
    const saved = await next.evaluate(
      () =>
        JSON.parse(localStorage.getItem("offerbound.plan.v2")!).companies[0],
    );
    expect(saved.openings).toMatchObject([
      {
        source: jobs[0].source,
        role: roles[1].id,
        title: "Staff Platform Engineer, Data",
        description: "Build platforms.",
      },
    ]);
    expect(saved.applications).toBeUndefined();
    const retry = next.getByRole("button", {
      name: "Use this browser’s watch settings",
    });
    const stopped = (await pauseSync).postDataJSON();
    await next.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].monitor.paused = false;
      localStorage.setItem(key, JSON.stringify(plan));
    });
    let releaseConflict!: () => void;
    const delayed = new Promise<void>((resolve) => { releaseConflict = resolve; });
    let received!: () => void;
    const rejected = new Promise<void>((resolve) => { received = resolve; });
    await next.route(endpoint, async (route) => {
      const response = await request.post(endpoint, {
        headers, data: route.request().postDataJSON(),
      });
      expect(response.status()).toBe(409);
      received();
      await delayed;
      await route.fulfill({ response });
    }, { times: 1 });
    await next.reload();
    await rejected;
    await next.getByLabel("Company frequency").selectOption("Every 6 hours");
    await expect(retry).toBeVisible();
    releaseConflict();
    await next.reload();
    await expect(retry).toBeVisible();
    await expect(next.getByLabel("Company frequency")).toHaveValue("Every 6 hours");
    const unchanged = await request.post(endpoint, { headers, data: stopped });
    expect(await unchanged.json()).toMatchObject([{ next: null }]);
    await retry.click();
    await expect(state).toHaveText("Watch active");
    await next.getByRole("button", { name: "Pause watch" }).click();
    await expect(next.getByText(/Next due · Paused/)).toBeVisible();
    const active: Sync = JSON.parse(payload);
    active.revision = await next.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.monitor.revision++;
      for (let i = 0; i < 5000; i++)
        plan.monitor.dismissed.push(
          "https://job-boards.greenhouse.io/harbor/jobs/" + (100000000000000 + i),
        );
      localStorage.setItem(key, JSON.stringify(plan));
      return plan.monitor.revision;
    });
    active.previous = active.revision - 1;
    expect((await request.post(endpoint, { headers, data: active })).status()).toBe(200);
    const oversizedPlan = await next.evaluate(() => localStorage.getItem("offerbound.plan.v2"));
    await next.reload();
    const retryConsent = next.getByRole("button", { name: "Retry pauses and deletions" });
    await expect(retryConsent).toBeVisible();
    expect(await next.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBe(oversizedPlan);
    await next.getByLabel("Company frequency").selectOption("Weekly");
    await next.reload();
    await expect(next.getByLabel("Company frequency")).toHaveValue("Weekly");
    await expect(retryConsent).toBeVisible();
    expect((await request.post(endpoint, { headers, data: active })).status()).toBe(200);
    await retryConsent.click();
    await expect(next.getByText(/Pauses and deletions synced/)).toBeVisible();
    const paused = {
      ...active,
      revision: active.revision + 2,
      watches: [{ ...active.watches[0], paused: true }],
    };
    const confirmed = await request.post(endpoint, { headers, data: paused });
    expect(await confirmed.json()).toMatchObject([{ next: null }]);
    await next.route(endpoint, (route) => route.abort());
    await next.getByRole("button", { name: "Delete watch" }).click();
    await retry.click();
    await expect(next.getByText(/Changes are pending/)).toBeVisible();
    active.previous = paused.revision;
    active.revision += 10;
    expect((await request.post(endpoint, { headers, data: active })).status()).toBe(200);
    await next.unroute(endpoint);
    const original = await next.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      delete plan.monitor;
      plan.companies[0].name = "Preserved manual edit";
      const raw = JSON.stringify(plan);
      localStorage.setItem(key, raw);
      return raw;
    });
    await next.reload();
    await expect(retry).toBeVisible();
    await expect(next.getByText(/Local service unavailable/)).toHaveCount(0);
    expect(await next.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBe(original);
    await next.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.monitor = { token: crypto.randomUUID(), revision: 1, dismissed: [] };
      localStorage.setItem(key, JSON.stringify(plan));
    });
    await retry.click();
    await expect(next.getByText(/Could not retry/)).toBeVisible();
    await next.evaluate((raw) => localStorage.setItem("offerbound.plan.v2", raw), original);
    await next.clock.install();
    await next.reload();
    await next.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "offerbound.watch.acknowledged")
          throw new DOMException("Storage full", "QuotaExceededError");
        write.call(this, key, value);
      };
    });
    await retry.click();
    await expect(next.getByText("No watches scheduled.")).toBeVisible();
    await expect(next.getByText(/could not save the confirmation/)).toBeVisible();
    await expect(next.getByText(/Local service unavailable/)).toHaveCount(0);
    await next.route(endpoint, (route) => route.abort());
    await next.clock.fastForward(30000);
    await expect(next.getByText(/Live monitoring and alerts are unavailable/)).toBeVisible();
    await expect(next.getByText(/Changes are pending/)).toHaveCount(0);
    await next.unroute(endpoint);
    await next.reload();
    await expect(next.getByText("No watches scheduled.")).toBeVisible();
    const recovered = await next.evaluate(() =>
      JSON.parse(localStorage.getItem("offerbound.plan.v2")!),
    );
    expect(recovered.monitor.token).toBe(active.token);
    expect(recovered.companies[0].name).toBe("Preserved manual edit");
    expect(recovered.companies[0].openings).toEqual(saved.openings);
    const removed = await request.post(endpoint, {
      headers,
      data: { ...active, revision: active.revision + 1, watches: [] },
    });
    expect(await removed.json()).toEqual([]);
    await expect(
      next.getByRole("button", { name: "Start watch" }),
    ).toBeEnabled();
    await next.route(endpoint, (route) => route.abort());
    await next.reload();
    await expect(next.getByText(/Live monitoring and alerts are unavailable/)).toBeVisible();
    await expect(next.getByText(/Changes are pending/)).toHaveCount(0);
    expect((await readFile(log, "utf8")).trim().split("\n")).toEqual(
      Array(2).fill(JSON.stringify([
        "https://boards-api.greenhouse.io/v1/boards/harbor/jobs",
        "omit",
        "error",
      ])),
    );
    await next.unroute(endpoint);
    await next.reload();
    await expect(next.getByText("No watches scheduled.")).toBeVisible();
    await next.getByLabel("Official Greenhouse board URL").fill(
      "https://job-boards.greenhouse.io/harbor",
    );
    const activation = next.waitForRequest(
      (r) => r.url() === endpoint && r.postDataJSON()?.watches?.length === 1,
    );
    await next.route(endpoint, async (route) => {
      const data = route.request().postDataJSON();
      const accepted = await request.post(endpoint, { headers, data });
      expect(accepted.status()).toBe(200);
      await next.evaluate((plan) => {
        const key = "offerbound.plan.v2";
        plan.monitor.cleared = true;
        localStorage.setItem(key, JSON.stringify(plan));
        window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
      }, recovered);
      await route.fulfill({ response: accepted });
    }, { times: 1 });
    await next.getByRole("button", { name: "Start watch" }).click();
    const restarted = (await activation).postDataJSON();
    expect(restarted.previous).toBe(recovered.monitor.revision);
    await expect(retry).toBeVisible();
    await expect(next.getByText("No watches scheduled.")).toHaveCount(0);
    await next.reload();
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(next.getByText("No watches scheduled.")).toBeVisible();
    expect((await request.post(endpoint, { headers, data: restarted })).status()).toBe(409);
    await next.context().close();
    expect(
      await readFile(join(home, ".offerbound", port, "watches.sqlite"), "utf8"),
    ).not.toContain("private-level");
  } finally {
    await stop();
  }
});

test("Watched matches stay off Today and appear once in Openings", async ({ page }) => {
  const company = {
    id: crypto.randomUUID(), name: "Harbor",
    roles: [{ ...roles[0], level: "", location: "", watch: true }],
    monitor: { board: "harbor", cadence: "Daily", paused: false },
    openings: [{
      id: crypto.randomUUID(), role: roles[0].id, title: "Saved",
      source: jobs[0].source, date: "2026-01-01",
    }],
  };
  const match = { source: jobs[1].source, title: "Platform Engineer II", roles: [roles[0].id] };
  await page.route("**/local-watches", (route) => route.fulfill({
    json: [{
      id: company.id, next: null,
      matches: [
        { ...match, source: jobs[0].source + "?ref=board", title: "Already saved" },
        { ...match, roles: [roles[1].id], title: "Unwatched" },
        match,
        { ...match, source: match.source + "?ref=board", title: "Duplicate" },
      ],
    }],
  }));
  await page.goto("/");
  await page.evaluate(({ company, token }) => {
    localStorage.setItem("offerbound.watch.tenant", token);
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      companies: [company], selected: company.id, attempts: [],
      monitor: { token, revision: 1, previous: 0, dismissed: [] },
    }));
  }, { company, token: config.token });
  await page.reload();
  await expect(page.getByText("You’re caught up")).toBeVisible();
  await expect(page.getByText(match.title)).toHaveCount(0);
  await page.getByRole("link", { name: "Openings", exact: true }).click();
  const card = page.locator(".watch-report article");
  await expect(card).toHaveCount(1);
  await expect(card.locator("strong")).toHaveText(match.title);
});
