import { checkMessage, checkInstructions, type CheckTask } from "../resume/checks.ts";
import { processInstructions, processInput } from "./processRunbook.ts";
import type { ProcessTask } from "../processDraft.ts";
import { designInstructions, type DesignTask } from "../design.ts";
import { spawn } from "node:child_process";
import { mkdir, symlink } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fitInstructions, type FitTask } from "../resume/fit.ts";
import { scanInstructions, type ScanTask } from "../resume/scan.ts";
import { project, scanOutputLimit, type Send } from "./progress.ts";

export const disabledTools = [
  "shell_tool",
  "unified_exec",
  "view_image",
  "apps",
  "hooks",
  "plugins",
  "multi_agent",
  "image_generation",
  "computer_use",
  "browser_use",
  "in_app_local_automation",
  "code_mode",
].flatMap((feature) => ["--disable", feature]);

// app-server has no exec --ignore-user-config. Give the CLI its normal
// file login without importing user instructions, MCP servers or plugins.
// The parent owns and removes this private temporary directory after close.
export async function codexScan(
  root: string,
  model: string,
  task: CheckTask | ScanTask | FitTask | DesignTask | ProcessTask,
  format: string,
  signal: AbortSignal,
  send: Send,
) {
  const cwd = join(root, "work"),
    home = join(root, "codex");
  await mkdir(cwd);
  await mkdir(home);
  await symlink(
    join(homedir(), ".codex", "auth.json"),
    join(home, "auth.json"),
  );
  signal.throwIfAborted();
  const child = spawn(
    join(homedir(), ".local", "bin", "codex"),
    [
      "app-server",
      "--stdio",
      ...disabledTools,
      "--enable",
      "skip_host_skill_discovery",
      "-c",
      'model_provider="openai"',
      "-c",
      'web_search="disabled"',
      "-c",
      "project_doc_max_bytes=0",
      "-c",
      'approval_policy="never"',
    ],
    {
      cwd,
      detached: true,
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        NODE_ENV: "production",
        CODEX_HOME: home,
        HOME: homedir(),
        USER: userInfo().username,
        PATH: "/usr/bin:/bin",
      },
    },
  );
  function stop() {
    if (child.pid)
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        /* Already closed. */
      }
  }
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => resolve()),
  );
  child.on("error", stop);
  child.stdin.on("error", stop);
  signal.addEventListener("abort", stop, { once: true });
  const write = (method: string, params: unknown, id?: number) =>
    child.stdin.write(JSON.stringify({ method, params, id }) + "\n");
  const present = project(task, send);
  let thread = "",
    turn = "",
    item = "",
    fragment = "",
    answer: string | undefined,
    size = 0,
    expected = 1;
  let counts: Record<string, unknown> | undefined;
  try {
    write(
      "initialize",
      {
        clientInfo: { name: "offerbound", title: "Offerbound", version: "1.0" },
      },
      1,
    );
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > scanOutputLimit) stop();
    });
    for await (const line of createInterface({ input: child.stdout })) {
      signal.throwIfAborted();
      if (size > scanOutputLimit) throw Error();
      const { method, id, result, error, params } = JSON.parse(line);
      if (
        error ||
        method === "error" ||
        method === "model/rerouted" ||
        method === "mcpServer/startupStatus/updated"
      )
        throw Error();
      if (id !== undefined) {
        if (method || id !== expected++) throw Error();
        if (id === 1) {
          write("initialized", {});
          write(
            "thread/start",
            {
              model,
              modelProvider: "openai",
              ephemeral: true,
              approvalPolicy: "never",
              sandbox: "read-only",
              cwd,
              baseInstructions:
                task.kind === "process" ? processInstructions(task) : task.kind === "design"
                  ? designInstructions
                  : task.kind === "fit"
                    ? fitInstructions
                    : task.kind === "evaluate" ? checkInstructions : scanInstructions,
            },
            2,
          );
        } else if (id === 2) {
          if (
            result.model !== model ||
            result.modelProvider !== "openai" ||
            result.sandbox.type !== "readOnly" ||
            result.approvalPolicy !== "never" ||
            !Array.isArray(result.instructionSources) ||
            result.instructionSources.length ||
            result.thread.ephemeral !== true ||
            !result.thread.id
          )
            throw Error();
          thread = result.thread.id;
          write(
            "turn/start",
            {
              threadId: thread,
              model,
              input: [
                {
                  type: "text",
                  text: task.kind === "process" ? processInput(task)
                    : task.kind === "evaluate" ? checkMessage(task)
                    : JSON.stringify(task),
                  text_elements: [],
                },
              ],
              outputSchema: JSON.parse(format),
            },
            3,
          );
        } else if (id === 3 && result.turn.id) {
          turn = result.turn.id;
          send({ type: "started" });
        } else throw Error();
        continue;
      }
      if (!turn || params?.threadId !== thread) continue;
      if (method === "turn/completed") {
        if (
          params.turn.id !== turn ||
          params.turn.status !== "completed" ||
          !answer
        )
          throw Error();
        return { value: JSON.parse(answer) as unknown, counts: counts ?? {} };
      }
      if (params.turnId !== turn) continue;
      if (method === "thread/tokenUsage/updated") {
        const t = params.tokenUsage.total;
        counts = {
          input: t.inputTokens,
          output: t.outputTokens,
          cacheRead: t.cachedInputTokens,
          cacheWrite: t.cacheWriteInputTokens,
        };
      }
      if (method === "item/started" || method === "item/completed") {
        const row = params.item;
        if (row.type === "userMessage" || row.type === "reasoning") continue;
        if (row.type !== "agentMessage") throw Error();
        if (row.phase !== "final_answer") continue;
        if (method === "item/started") {
          if (item || !row.id) throw Error();
          item = row.id;
        } else {
          if (
            !item ||
            row.id !== item ||
            answer !== undefined ||
            typeof row.text !== "string" ||
            (fragment && fragment !== row.text)
          )
            throw Error();
          answer = row.text;
        }
      }
      if (
        method === "item/agentMessage/delta" &&
        item &&
        params.itemId === item &&
        answer === undefined
      ) {
        if (typeof params.delta !== "string") throw Error();
        fragment += params.delta;
        present(fragment);
      }
    }
    throw Error();
  } catch (error) {
    if (task.kind === "scan" || !counts || signal.aborted) throw error;
    return { value: undefined, counts };
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    await closed;
  }
}
