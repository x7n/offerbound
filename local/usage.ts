import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Receipt } from "../agents.ts";
import { chatQuestionType } from "../floating/protocol.ts";
import { estimate } from "../prices.ts";
import type { run } from "./runtime.ts";

type Request = Parameters<typeof run>[0];

// Only named features are recorded. Add a kind here and a label in
// ../usage.ts to report another one.
export function featureOf(input: Request) {
  if ("chat" in input) return "floating";
  const task = "task" in input ? input.task : "coach" in input ? input.coach : undefined;
  switch (task?.kind) {
    case "evaluate":
    case "review":
      return "resume";
    case "criterion":
      return "behavioral";
    case "design":
      return "design";
  }
}

const optional = (value: unknown) => value === null ? undefined : Number(value);

// Keep counts, model, feature and time. Never pass a prompt, answer or name here.
export function usageLedger(directory: string, now = Date.now) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, "usage.sqlite"));
  db.exec(`
    CREATE TABLE IF NOT EXISTS started (id INTEGER PRIMARY KEY CHECK (id = 1), time INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY, time INTEGER NOT NULL, feature TEXT NOT NULL,
      provider TEXT NOT NULL, model TEXT NOT NULL,
      input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER,
      cost REAL, rate TEXT
    );
  `);
  // Upgrade existing ledgers in place before preparing statements.
  db.exec("BEGIN IMMEDIATE");
  try {
    const columns = db.prepare("PRAGMA table_info(requests)").all();
    if (!columns.some(column => column.name === "company_id"))
      db.exec("ALTER TABLE requests ADD COLUMN company_id TEXT");
    if (!columns.some(column => column.name === "question_type"))
      db.exec("ALTER TABLE requests ADD COLUMN question_type TEXT");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  db.prepare("INSERT OR IGNORE INTO started VALUES (1, ?)").run(now());
  const since = Number(db.prepare("SELECT time FROM started").get()!.time);
  const add = db.prepare(`INSERT INTO requests
    (time, feature, provider, model, input, output, cache_read, cache_write, cost, rate, company_id, question_type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const all = db.prepare("SELECT * FROM requests ORDER BY id");
  return {
    record(input: Request, time: number, usage: Receipt["usage"] = {}) {
      const feature = featureOf(input);
      if (!feature) return;
      const { provider, engine } = input;
      const price = estimate(provider, engine, usage, time);
      const context = "chat" in input ? input.chat.context : undefined;
      const questionType = chatQuestionType.safeParse(context?.question?.type).data;
      add.run(time, feature, provider, engine,
        usage.input ?? null, usage.output ?? null, usage.cacheRead ?? null, usage.cacheWrite ?? null,
        price?.cost ?? null, price?.rate ?? null, context?.company?.id ?? null, questionType ?? null);
    },
    read() {
      return {
        since,
        requests: all.all().map(row => ({
          time: row.time, feature: row.feature, provider: row.provider, model: row.model,
          usage: {
            input: optional(row.input), output: optional(row.output),
            cacheRead: optional(row.cache_read), cacheWrite: optional(row.cache_write),
          },
          cost: optional(row.cost), rate: row.rate ?? undefined,
          companyId: row.company_id ?? undefined, questionType: row.question_type ?? undefined,
        })),
      };
    },
    clear() {
      db.exec("DELETE FROM requests");
    },
    close() {
      db.close();
    },
  };
}
